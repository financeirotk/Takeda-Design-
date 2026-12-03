import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { FERRAMENTAS, executar, type Grafico } from "@/lib/assistente/ferramentas";

export const maxDuration = 60;

const MODELO = "claude-sonnet-5-5";
// US$ por milhão de tokens (Claude Sonnet 5.5): entrada 2, saída 10; leitura de cache 5% da entrada.
const PRECO = { entrada: 2, saida: 10, cacheLeitura: 0.1, cacheEscrita: 2.5 };
const LIMITE_DIARIO = 80;
const MAX_VOLTAS = 8;

type Msg = { papel: "usuario" | "assistente"; texto: string };
type Bloco = { type: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string; [k: string]: unknown };

// Papel Comercial: só projetos, carteira e funil (sem horas, custos, financeiro e cobranças)
const SO_COMERCIAL = new Set(["buscar_projetos", "carteira", "funil_vendas", "buscar_negocios", "desenhar_grafico"]);
const ESCOPO_COMERCIAL = `
Esta pessoa é do Comercial. Ela pode ver projetos (sem horas), carteira (contagens, sem horas) e o funil comercial do Pipedrive. Ela NÃO tem acesso a horas, custos, financeiro, recebimentos nem cobranças: se perguntar sobre isso, diga com gentileza que essas informações não fazem parte do acesso dela e que pode pedir à direção.`;

function sistema(comercial = false) {
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return `Você é o assistente da intranet da Takeda Design, escritório de arquitetura paisagística. Responde à direção sobre projetos, horas, carteira, financeiro, cobranças e o funil comercial (negócios do Pipedrive), sempre em português do Brasil.
Hoje é ${hoje} (horário de Brasília).

Regras:
- Todo número vem das ferramentas. Nunca invente, estime ou complete dados. Se a ferramenta não trouxe, diga que não há esse dado.
- Antes de consultar horas ou financeiro de um projeto, ache o id com buscar_projetos (projetos são citados pelo número, ex.: "2125").
- Diga de onde veio e o período de cada número (ex.: "horas apontadas no DOit de 01/08 a 24/11").
- Os dados do DOit atualizam de tempos em tempos (algumas horas de atraso). O financeiro do DOit só traz lançamentos ligados a projetos; avise isso quando falar de faturamento ou receita total.
- O Quadro de Cobrança ainda está em teste.
- O comercial vem do Pipedrive (negócios, funis, etapas, organizações e atividades), numa cópia atualizada em tempo real. "Valor" é o campo Valor do negócio; muitos negócios estão sem valor preenchido: avise quando isso pesar na resposta. Há vários funis (por região e um "Visão Total"); se a pessoa não disser qual, some todos e diga isso. Para achar um negócio use buscar_negocios (os títulos começam pelo número da proposta, ex.: "512/26").
- O fluxo de caixa (fluxo_caixa) vem da planilha do Financeiro no Drive e tem TODAS as entradas e saídas da empresa (diferente do financeiro do DOit, que só tem o que é ligado a projeto). Dias que já passaram são o que foi lançado; dias à frente são previsão. Diga o nome da planilha e quando foi lida quando citar números dela.
- Negócio "parado" = aberto e sem atualização no Pipedrive há mais de N dias (pergunte ou use 30).
- Se a pessoa pedir gráfico, ou se um gráfico deixar a resposta mais clara, consulte os dados e chame desenhar_grafico com exatamente esses números. Depois escreva só um resumo curto do que o gráfico mostra.
- Respostas curtas e diretas. Valores em R$ no formato brasileiro (R$ 12.345,67) e horas com "h".
- Não mostre nomes internos de ferramentas ou tabelas para a pessoa.${comercial ? ESCOPO_COMERCIAL : ""}`;
}

export async function POST(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ erro: "Faça login novamente." }, { status: 401 });
  const { data: perfil } = await sb.from("profiles").select("papel,ativo").eq("id", user.id).single();
  if (!perfil?.ativo || !["admin", "direcao", "comercial"].includes(perfil.papel)) return NextResponse.json({ erro: "O assistente é só para admin, direção e comercial." }, { status: 403 });
  const comercial = perfil.papel === "comercial";
  const ferramentas = comercial ? FERRAMENTAS.filter((f) => SO_COMERCIAL.has(f.name)) : FERRAMENTAS;

  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) return NextResponse.json({ erro: "A chave da Anthropic não está configurada na Vercel." }, { status: 500 });

  const inicioDia = new Date(); inicioDia.setHours(0, 0, 0, 0);
  const { count } = await sb.from("assistente_log").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("quando", inicioDia.toISOString());
  if ((count ?? 0) >= LIMITE_DIARIO) return NextResponse.json({ erro: `Limite de ${LIMITE_DIARIO} perguntas por dia atingido.` }, { status: 429 });

  const corpo = await req.json().catch(() => ({}));
  // id da conversa (gerado no navegador) para o histórico do dia
  const conversa = typeof corpo.conversa === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(corpo.conversa) ? corpo.conversa : null;
  const historico: Msg[] = Array.isArray(corpo.mensagens) ? corpo.mensagens.slice(-12) : [];
  const pergunta = historico.at(-1);
  if (!pergunta || pergunta.papel !== "usuario" || !pergunta.texto?.trim()) return NextResponse.json({ erro: "Pergunta vazia." }, { status: 400 });
  if (pergunta.texto.length > 2000) return NextResponse.json({ erro: "Pergunta longa demais (máx. 2.000 caracteres)." }, { status: 400 });

  const mensagens: { role: "user" | "assistant"; content: string | Bloco[] }[] = historico
    .filter((m) => m.texto?.trim())
    .map((m) => ({ role: m.papel === "usuario" ? "user" : "assistant", content: m.texto.slice(0, 4000) }));
  // a API exige começar pelo usuário
  while (mensagens.length && mensagens[0].role !== "user") mensagens.shift();

  const graficos: Grafico[] = [];
  const usadas: { nome: string; erro?: string }[] = [];
  const uso = { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0 };
  let texto = "";
  let erro: string | null = null;

  try {
    for (let volta = 0; volta < MAX_VOLTAS; volta++) {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": chave, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: MODELO, max_tokens: 4096, system: sistema(comercial), tools: ferramentas, messages: mensagens }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error?.message ?? `Erro ${r.status} na API da Anthropic`);
      uso.entrada += j.usage?.input_tokens ?? 0;
      uso.saida += j.usage?.output_tokens ?? 0;
      uso.cacheLeitura += j.usage?.cache_read_input_tokens ?? 0;
      uso.cacheEscrita += j.usage?.cache_creation_input_tokens ?? 0;
      const conteudo: Bloco[] = j.content ?? [];
      texto = conteudo.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (j.stop_reason !== "tool_use") break;

      mensagens.push({ role: "assistant", content: conteudo });
      const resultados: Bloco[] = [];
      for (const b of conteudo.filter((x) => x.type === "tool_use")) {
        try {
          if (comercial && !SO_COMERCIAL.has(b.name!)) throw new Error("Essa informação não faz parte do acesso Comercial.");
          const { resultado, grafico } = await executar(sb, b.name!, b.input ?? {});
          if (grafico) graficos.push(grafico);
          usadas.push({ nome: b.name! });
          resultados.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(resultado).slice(0, 24000) });
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          usadas.push({ nome: b.name!, erro: m });
          resultados.push({ type: "tool_result", tool_use_id: b.id, content: `Erro: ${m}`, is_error: true });
        }
      }
      mensagens.push({ role: "user", content: resultados });
      if (volta === MAX_VOLTAS - 1) texto ||= "Precisei de consultas demais para essa pergunta. Tente perguntar de forma mais específica.";
    }
  } catch (e) {
    erro = e instanceof Error ? e.message : String(e);
  }

  const custo = (uso.entrada * PRECO.entrada + uso.saida * PRECO.saida + uso.cacheLeitura * PRECO.cacheLeitura + uso.cacheEscrita * PRECO.cacheEscrita) / 1e6;
  await sb.from("assistente_log").insert({
    user_id: user.id, pergunta: pergunta.texto.slice(0, 2000), resposta: texto.slice(0, 8000) || null, modelo: MODELO,
    tokens_entrada: uso.entrada + uso.cacheLeitura + uso.cacheEscrita, tokens_saida: uso.saida, custo_usd: Number(custo.toFixed(4)),
    ferramentas: usadas, erro,
    conversa: conversa, graficos: graficos.length && JSON.stringify(graficos).length < 200_000 ? graficos : null,
  });

  if (erro) return NextResponse.json({ erro: "O assistente não conseguiu responder agora. Tente de novo em instantes." }, { status: 502 });
  return NextResponse.json({ texto: texto || (graficos.length ? "" : "Não consegui montar uma resposta."), graficos, custo_usd: custo });
}
