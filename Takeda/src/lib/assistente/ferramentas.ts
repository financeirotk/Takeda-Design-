// Ferramentas que o assistente (Claude) pode usar. Todas são SOMENTE LEITURA e rodam
// com o login de quem perguntou: as regras de acesso do banco continuam valendo.
import type { SupabaseClient } from "@supabase/supabase-js";

export type Grafico = {
  tipo: "barras" | "barras_h" | "barras_empilhadas" | "linhas" | "rosca" | "tabela";
  titulo: string;
  unidade?: string;
  categorias: string[];
  series: { nome: string; valores: number[] }[];
  fonte: string;
};

const data = { type: "string", description: "Data no formato AAAA-MM-DD" };

export const FERRAMENTAS = [
  {
    name: "buscar_projetos",
    description: "Lista projetos do DOit (nome, status, cliente, coordenador, categoria, datas, % concluído, horas contratadas e gastas). Use para achar o id de um projeto pelo número (ex.: '2125') ou nome, ou para listar projetos por status/coordenador.",
    input_schema: {
      type: "object",
      properties: {
        termo: { type: "string", description: "Parte do nome ou número do projeto, ou do cliente" },
        status: { type: "string", description: "Ex.: 'Em Andamento', 'On hold', 'Concluído'" },
        coordenador: { type: "string", description: "Parte do nome do coordenador" },
        limite: { type: "integer", description: "Máximo de linhas (padrão 30, máx. 100)" },
      },
    },
  },
  {
    name: "horas",
    description: "Soma das horas apontadas no DOit (e custo), agrupadas. Serve para horas por mês, por pessoa, por etapa, por projeto, por coordenador ou por função, com filtros opcionais.",
    input_schema: {
      type: "object",
      properties: {
        agrupar: { type: "string", enum: ["mes", "semana", "pessoa", "etapa", "projeto", "coordenador", "funcao", "total"] },
        projeto_id: { type: "integer", description: "Id do projeto (use buscar_projetos antes)" },
        pessoa: { type: "string", description: "Parte do nome de quem apontou" },
        coordenador: { type: "string", description: "Parte do nome do coordenador do projeto" },
        desde: data, ate: data,
      },
      required: ["agrupar"],
    },
  },
  {
    name: "carteira",
    description: "Contagem de projetos da carteira agrupada por status, coordenador, categoria (tipologia), ano de início ou cliente, com horas gastas.",
    input_schema: {
      type: "object",
      properties: {
        agrupar: { type: "string", enum: ["status", "coordenador", "categoria", "ano_inicio", "cliente", "total"] },
        somente_ativos: { type: "boolean", description: "Só Em Andamento e On hold" },
      },
      required: ["agrupar"],
    },
  },
  {
    name: "financeiro",
    description: "Lançamentos financeiros do DOit LIGADOS A PROJETOS (o DOit não entrega despesas gerais da empresa). 'recebido' = já entrou na conta do banco; 'a_receber' = parcelas ainda em aberto. Valores em R$ (crédito menos débito).",
    input_schema: {
      type: "object",
      properties: {
        agrupar: { type: "string", enum: ["mes", "projeto", "cliente", "categoria", "departamento", "total"] },
        situacao: { type: "string", enum: ["recebido", "a_receber", "todos"] },
        projeto_id: { type: "integer" },
        desde: data, ate: data,
      },
      required: ["agrupar", "situacao"],
    },
  },
  {
    name: "cobrancas",
    description: "Cartões do Quadro de Cobrança (em teste): coluna (sugestao, liberado, confirmado, solicitado, emitido, pago, descartado), projeto, valor, vencimento, nota fiscal e há quanto tempo estão na coluna.",
    input_schema: {
      type: "object",
      properties: {
        coluna: { type: "string", description: "Filtra por coluna" },
        projeto: { type: "string", description: "Parte do nome ou número do projeto" },
      },
    },
  },
  {
    name: "funil_vendas",
    description: "Soma negócios do Pipedrive (cópia atualizada em tempo real): quantidade e valor, agrupados por funil, etapa, região, tipo de projeto, organização, mês de criação, mês de ganho, mês de perda, status ou total. Serve para pipeline aberto, ganhos/perdidos por período, conversão e negócios parados.",
    input_schema: {
      type: "object",
      properties: {
        agrupar: { type: "string", enum: ["funil", "etapa", "regiao", "tipo_projeto", "organizacao", "mes_criacao", "mes_ganho", "mes_perda", "status", "total"] },
        status: { type: "string", enum: ["aberto", "ganho", "perdido", "todos"], description: "Padrão: aberto" },
        funil: { type: "string", description: "Parte do nome do funil (ex.: 'SUL', 'NORDESTE')" },
        regiao: { type: "string" },
        tipo_projeto: { type: "string", description: "Parte do nome do tipo (ex.: 'Paisagismo', 'Masterplan')" },
        desde: { ...data, description: "Filtra pela data de criação (abertos) ou de fechamento (ganhos/perdidos)" },
        ate: data,
        parado_dias: { type: "integer", description: "Só abertos sem atualização há mais de N dias" },
      },
      required: ["agrupar"],
    },
  },
  {
    name: "buscar_negocios",
    description: "Lista negócios do Pipedrive com funil, etapa, organização, valor, status, região, tipo de projeto, datas, dias sem atualização e próxima atividade pendente. Use para achar um negócio pelo nome/número/cliente ou listar os de uma etapa, os parados ou os com atividade atrasada.",
    input_schema: {
      type: "object",
      properties: {
        termo: { type: "string", description: "Parte do título do negócio (ex.: '512/26') ou do nome da organização" },
        status: { type: "string", enum: ["aberto", "ganho", "perdido", "todos"], description: "Padrão: aberto" },
        funil: { type: "string" },
        etapa: { type: "string" },
        parado_dias: { type: "integer" },
        atividade_atrasada: { type: "boolean" },
        ordenar: { type: "string", enum: ["valor", "atualizacao", "criacao"], description: "Padrão: valor" },
        limite: { type: "integer", description: "Padrão 30, máx. 100" },
      },
    },
  },
  {
    name: "fluxo_caixa",
    description: "Fluxo de caixa da empresa, lido da planilha do Financeiro no Drive (a mesma do painel Fluxo do Mês). Traz TODAS as entradas e saídas da empresa, não só as de projetos. 'resumo' = caixa inicial, totais previstos do mês e saldo dia a dia; 'despesas' = saídas lançadas (descrição e valor); 'notas' = notas fiscais de entrada (cliente, valor, líquido, se já entrou na conta).",
    input_schema: {
      type: "object",
      properties: {
        mes: { type: "integer", description: "Mês (1 a 12). Padrão: mês atual" },
        ano: { type: "integer", description: "Ano. Padrão: ano atual" },
        detalhe: { type: "string", enum: ["resumo", "despesas", "notas"] },
        dia_de: { type: "integer", description: "Filtra a partir deste dia do mês" },
        dia_ate: { type: "integer", description: "Filtra até este dia do mês" },
        busca: { type: "string", description: "Parte da descrição da despesa ou do nome do cliente" },
      },
      required: ["detalhe"],
    },
  },
  {
    name: "desenhar_grafico",
    description: "Mostra um gráfico na tela para a pessoa. Use SOMENTE números que vieram das outras ferramentas nesta conversa. Cada série precisa ter um valor por categoria, na mesma ordem.",
    input_schema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["barras", "barras_h", "barras_empilhadas", "linhas", "rosca", "tabela"] },
        titulo: { type: "string" },
        unidade: { type: "string", description: "Ex.: 'h', 'R$', 'projetos'" },
        categorias: { type: "array", items: { type: "string" } },
        series: { type: "array", items: { type: "object", properties: { nome: { type: "string" }, valores: { type: "array", items: { type: "number" } } }, required: ["nome", "valores"] } },
        fonte: { type: "string", description: "De onde vieram os números e o período. Ex.: 'Horas apontadas no DOit, 01/08 a 24/11/2026'" },
      },
      required: ["tipo", "titulo", "categorias", "series", "fonte"],
    },
  },
] as const;

type Args = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const d = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Executa uma ferramenta. Devolve o texto para o Claude e, se for o caso, o gráfico para a tela. */
export async function executar(sb: SupabaseClient, nome: string, a: Args): Promise<{ resultado: unknown; grafico?: Grafico }> {
  switch (nome) {
    case "buscar_projetos": {
      const { data: r, error } = await sb.rpc("assistente_projetos", { p_termo: s(a.termo), p_status: s(a.status), p_coordenador: s(a.coordenador), p_limite: n(a.limite) ?? 30 });
      if (error) throw new Error(error.message);
      return { resultado: r };
    }
    case "horas": {
      const { data: r, error } = await sb.rpc("assistente_horas", {
        p_agrupar: s(a.agrupar) ?? "total", p_projeto: n(a.projeto_id), p_pessoa: s(a.pessoa), p_coordenador: s(a.coordenador), p_desde: d(a.desde), p_ate: d(a.ate),
      });
      if (error) throw new Error(error.message);
      return { resultado: r };
    }
    case "carteira": {
      const { data: r, error } = await sb.rpc("assistente_carteira", { p_agrupar: s(a.agrupar) ?? "status", p_somente_ativos: a.somente_ativos === true });
      if (error) throw new Error(error.message);
      return { resultado: r };
    }
    case "financeiro": {
      const { data: r, error } = await sb.rpc("assistente_financeiro", {
        p_agrupar: s(a.agrupar) ?? "mes", p_situacao: s(a.situacao) ?? "recebido", p_projeto: n(a.projeto_id), p_desde: d(a.desde), p_ate: d(a.ate),
      });
      if (error) throw new Error(error.message);
      return { resultado: r };
    }
    case "cobrancas": {
      let q = sb.from("cobranca_cartoes").select("coluna,origem,projeto_nome,titulo,valor,valor_doit,vencimento,nf_numero,nf_data,coordenador,movido_em").limit(200);
      const col = s(a.coluna); if (col) q = q.eq("coluna", col);
      const p = s(a.projeto); if (p) q = q.ilike("projeto_nome", `%${p}%`);
      const { data: r, error } = await q;
      if (error) throw new Error(error.message);
      return { resultado: r?.length ? r : "Nenhum cartão encontrado (ou sem acesso ao Quadro de Cobrança)." };
    }
    case "funil_vendas": return { resultado: await funilVendas(sb, a) };
    case "buscar_negocios": return { resultado: await buscarNegocios(sb, a) };
    case "fluxo_caixa": return { resultado: await fluxoCaixa(a) };
    case "desenhar_grafico": {
      const g = validarGrafico(a);
      return { resultado: "Gráfico exibido para a pessoa.", grafico: g };
    }
    default:
      throw new Error(`Ferramenta desconhecida: ${nome}`);
  }
}

function validarGrafico(a: Args): Grafico {
  const tipos = ["barras", "barras_h", "barras_empilhadas", "linhas", "rosca", "tabela"] as const;
  const tipo = tipos.includes(a.tipo as (typeof tipos)[number]) ? (a.tipo as Grafico["tipo"]) : "barras";
  const categorias = Array.isArray(a.categorias) ? a.categorias.map(String).slice(0, 60) : [];
  const series = (Array.isArray(a.series) ? a.series : []).slice(0, 8).map((x) => {
    const o = (x ?? {}) as { nome?: unknown; valores?: unknown };
    const valores = (Array.isArray(o.valores) ? o.valores : []).slice(0, categorias.length).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
    while (valores.length < categorias.length) valores.push(0);
    return { nome: String(o.nome ?? "Série"), valores };
  });
  if (!categorias.length || !series.length) throw new Error("Gráfico sem categorias ou séries.");
  return { tipo, titulo: String(a.titulo ?? "Gráfico").slice(0, 120), unidade: s(a.unidade) ?? undefined, categorias, series, fonte: String(a.fonte ?? "").slice(0, 200) };
}

// ---------- Comercial (cópia do Pipedrive: tabelas pd_*) ----------
type Negocio = {
  id: number; title: string; value: number | null; status: string; pipeline_id: number | null; stage_id: number | null;
  org_id: number | null; add_time: string | null; update_time: string | null; won_time: string | null; lost_time: string | null;
  lost_reason: string | null; regiao: string | null; tipo_projeto: string[] | null; expected_close_date: string | null;
};
const STATUS_PD: Record<string, string> = { aberto: "open", ganho: "won", perdido: "lost" };
const DIA_MS = 86_400_000;

async function paginas<T>(sb: SupabaseClient, tabela: string, colunas: string, filtro?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from(tabela).select(colunas).order("id").range(de, de + 999);
    if (filtro) q = filtro(q);
    const { data: r, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...((r ?? []) as T[]));
    if (!r || r.length < 1000) break;
  }
  return out;
}

async function baseComercial(sb: SupabaseClient, a: Args) {
  const [negocios, funis, etapas] = await Promise.all([
    paginas<Negocio>(sb, "pd_deals", "id,title,value,status,pipeline_id,stage_id,org_id,add_time,update_time,won_time,lost_time,lost_reason,regiao,tipo_projeto,expected_close_date", (q) => q.eq("is_deleted", false)),
    paginas<{ id: number; name: string }>(sb, "pd_pipelines", "id,name"),
    paginas<{ id: number; name: string; order_nr: number | null }>(sb, "pd_stages", "id,name,order_nr"),
  ]);
  if (!negocios.length) throw new Error("Sem acesso aos dados do Pipedrive (ou cópia vazia).");
  const nomeFunil = new Map(funis.map((f) => [f.id, f.name]));
  const etapa = new Map(etapas.map((e) => [e.id, e]));
  const st = s(a.status) ?? "aberto";
  const funil = s(a.funil)?.toLowerCase();
  const regiao = s(a.regiao)?.toLowerCase();
  const tipo = s(a.tipo_projeto)?.toLowerCase();
  const desde = d(a.desde), ate = d(a.ate);
  const parado = n(a.parado_dias);
  const agora = Date.now();
  const dataRef = (x: Negocio) => (x.status === "won" ? x.won_time : x.status === "lost" ? x.lost_time : x.add_time)?.slice(0, 10) ?? null;
  const filtrados = negocios.filter((x) =>
    (st === "todos" || x.status === STATUS_PD[st]) &&
    (!funil || (nomeFunil.get(x.pipeline_id ?? -1) ?? "").toLowerCase().includes(funil)) &&
    (!regiao || (x.regiao ?? "").toLowerCase().includes(regiao)) &&
    (!tipo || (x.tipo_projeto ?? []).some((t) => t.toLowerCase().includes(tipo))) &&
    (!desde || (dataRef(x) ?? "") >= desde) && (!ate || (dataRef(x) ?? "9999") <= ate) &&
    (parado == null || (x.status === "open" && !!x.update_time && agora - new Date(x.update_time).getTime() > parado * DIA_MS)));
  return { filtrados, nomeFunil, etapa };
}

async function nomesOrg(sb: SupabaseClient, ids: number[]) {
  const m = new Map<number, string>();
  const unicos = [...new Set(ids)];
  for (let i = 0; i < unicos.length; i += 300) {
    const { data: r, error } = await sb.from("pd_organizations").select("id,name").in("id", unicos.slice(i, i + 300));
    if (error) throw new Error(error.message);
    for (const o of r ?? []) m.set(o.id, o.name);
  }
  return m;
}

async function funilVendas(sb: SupabaseClient, a: Args) {
  const { filtrados, nomeFunil, etapa } = await baseComercial(sb, a);
  const ag = s(a.agrupar) ?? "total";
  const orgs = ag === "organizacao" ? await nomesOrg(sb, filtrados.map((x) => x.org_id).filter((v): v is number => v != null)) : new Map<number, string>();
  const STATUS_TXT: Record<string, string> = { open: "aberto", won: "ganho", lost: "perdido" };
  const chaves = (x: Negocio): string[] => {
    switch (ag) {
      case "funil": return [nomeFunil.get(x.pipeline_id ?? -1) ?? "(sem funil)"];
      case "etapa": { const e = etapa.get(x.stage_id ?? -1); return [e ? `${String(e.order_nr ?? 0).padStart(2, "0")}. ${e.name}` : "(sem etapa)"]; }
      case "regiao": return [x.regiao ?? "(sem região)"];
      case "tipo_projeto": return x.tipo_projeto?.length ? x.tipo_projeto : ["(sem tipo)"];
      case "organizacao": return [orgs.get(x.org_id ?? -1) ?? "(sem organização)"];
      case "mes_criacao": return [x.add_time?.slice(0, 7) ?? "(sem data)"];
      case "mes_ganho": return [x.won_time?.slice(0, 7) ?? "(não ganho)"];
      case "mes_perda": return [x.lost_time?.slice(0, 7) ?? "(não perdido)"];
      case "status": return [STATUS_TXT[x.status] ?? x.status];
      default: return ["total"];
    }
  };
  const grupos = new Map<string, { negocios: number; valor: number; sem_valor: number }>();
  for (const x of filtrados) for (const k of chaves(x)) {
    const g = grupos.get(k) ?? { negocios: 0, valor: 0, sem_valor: 0 };
    g.negocios++; g.valor += x.value ?? 0; if (!x.value) g.sem_valor++;
    grupos.set(k, g);
  }
  const linhas = [...grupos.entries()].map(([grupo, g]) => ({ grupo, ...g, valor: Math.round(g.valor * 100) / 100 }));
  linhas.sort(ag.startsWith("mes_") || ag === "etapa" ? (x, y) => x.grupo.localeCompare(y.grupo) : (x, y) => y.valor - x.valor || y.negocios - x.negocios);
  return {
    fonte: "Pipedrive (cópia na intranet, atualizada em tempo real)",
    filtros: { status: s(a.status) ?? "aberto", funil: s(a.funil), regiao: s(a.regiao), tipo_projeto: s(a.tipo_projeto), desde: d(a.desde), ate: d(a.ate), parado_dias: n(a.parado_dias) },
    observacao: ag === "tipo_projeto" ? "Um negócio pode ter mais de um tipo; a soma dos grupos pode passar do total." : undefined,
    total: { negocios: filtrados.length, valor: Math.round(filtrados.reduce((t, x) => t + (x.value ?? 0), 0) * 100) / 100 },
    grupos: linhas.slice(0, 80),
  };
}

async function buscarNegocios(sb: SupabaseClient, a: Args) {
  const { filtrados, nomeFunil, etapa } = await baseComercial(sb, a);
  const orgs = await nomesOrg(sb, filtrados.map((x) => x.org_id).filter((v): v is number => v != null));
  const termo = s(a.termo)?.toLowerCase();
  const et = s(a.etapa)?.toLowerCase();
  let lista = filtrados.filter((x) =>
    (!termo || x.title.toLowerCase().includes(termo) || (orgs.get(x.org_id ?? -1) ?? "").toLowerCase().includes(termo)) &&
    (!et || (etapa.get(x.stage_id ?? -1)?.name ?? "").toLowerCase().includes(et)));

  // próxima atividade pendente de cada negócio
  const prox = new Map<number, string>();
  const ids = lista.map((x) => x.id);
  for (let i = 0; i < ids.length; i += 300) {
    const { data: r, error } = await sb.from("pd_activities").select("deal_id,due_date").eq("done", false).eq("is_deleted", false).in("deal_id", ids.slice(i, i + 300));
    if (error) throw new Error(error.message);
    for (const x of r ?? []) if (x.due_date && (!prox.get(x.deal_id) || x.due_date < prox.get(x.deal_id)!)) prox.set(x.deal_id, x.due_date);
  }
  const hoje = new Date().toISOString().slice(0, 10);
  if (a.atividade_atrasada === true) lista = lista.filter((x) => x.status === "open" && (prox.get(x.id) ?? "9999") < hoje);

  const ord = s(a.ordenar) ?? "valor";
  lista.sort(ord === "atualizacao" ? (x, y) => (y.update_time ?? "").localeCompare(x.update_time ?? "")
    : ord === "criacao" ? (x, y) => (y.add_time ?? "").localeCompare(x.add_time ?? "")
    : (x, y) => (y.value ?? 0) - (x.value ?? 0));
  const limite = Math.min(Math.max(n(a.limite) ?? 30, 1), 100);
  const agora = Date.now();
  return {
    fonte: "Pipedrive (cópia na intranet, atualizada em tempo real)",
    encontrados: lista.length,
    mostrando: Math.min(lista.length, limite),
    negocios: lista.slice(0, limite).map((x) => ({
      negocio: x.title, organizacao: orgs.get(x.org_id ?? -1) ?? null, funil: nomeFunil.get(x.pipeline_id ?? -1) ?? null,
      etapa: etapa.get(x.stage_id ?? -1)?.name ?? null, status: { open: "aberto", won: "ganho", lost: "perdido" }[x.status] ?? x.status,
      valor: x.value, regiao: x.regiao, tipo_projeto: x.tipo_projeto,
      criado_em: x.add_time?.slice(0, 10) ?? null, ganho_em: x.won_time?.slice(0, 10) ?? null, perdido_em: x.lost_time?.slice(0, 10) ?? null,
      motivo_perda: x.lost_reason, previsao_fechamento: x.expected_close_date,
      dias_sem_atualizacao: x.update_time ? Math.floor((agora - new Date(x.update_time).getTime()) / DIA_MS) : null,
      proxima_atividade: prox.get(x.id) ?? null,
    })),
  };
}


// ---------------------------------------------------------------------------------------------
// Fluxo de caixa: o mesmo painel do Financeiro (projeto fluxodecaixa), com a senha guardada no servidor.
// Quem chama já passou pela checagem de papel na rota (só admin e direção recebem esta ferramenta).
type DiaFluxo = { dia: number; entradas: number; saidas: number; saldoFinal: number };
type Fluxo = {
  mes: number; ano: number; mesNome?: string; caixaInicial: number; lidoEm?: string; avisos?: unknown;
  arquivo?: { nome?: string; modificadoEm?: string };
  totais: { entradas: number; saidas: number; saldoFinal: number };
  dias: DiaFluxo[];
  despesas?: { dia: number; desc: string; valor: number }[];
  notas?: { dia: number | null; cliente: string; valor: number; liquido: number; bruto?: number; recebido: boolean; competencia?: string }[];
};

async function fluxoCaixa(a: Args) {
  const origem = (process.env.FLUXO_URL || "https://fluxodecaixa-phi.vercel.app").replace(/\/$/, "");
  const senha = process.env.FLUXO_APP_PASSWORD;
  if (!senha) throw new Error("A senha do painel de fluxo de caixa não está configurada nesta versão do site.");
  const agora = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const mes = Math.min(12, Math.max(1, n(a.mes) ?? agora.getMonth() + 1));
  const ano = n(a.ano) ?? agora.getFullYear();
  const r = await fetch(`${origem}/api/fluxo?mes=${mes}&ano=${ano}`, { headers: { "x-app-password": senha }, cache: "no-store", signal: AbortSignal.timeout(25_000) });
  const j = (await r.json().catch(() => null)) as (Fluxo & { erro?: string }) | null;
  if (!r.ok || !j || j.erro) throw new Error(j?.erro ? `Planilha: ${j.erro}` : `O painel de fluxo de caixa respondeu ${r.status}.`);

  const de = n(a.dia_de) ?? 1, ate = n(a.dia_ate) ?? 31;
  const busca = s(a.busca)?.toLowerCase() ?? null;
  const fonte = { planilha: j.arquivo?.nome ?? null, planilha_alterada_em: j.arquivo?.modificadoEm ?? null, lido_em: j.lidoEm ?? null, mes: j.mesNome ?? mes, ano: j.ano };
  const r2 = (v: number) => Math.round(v * 100) / 100;

  if (a.detalhe === "despesas") {
    const lista = (j.despesas ?? []).filter((x) => x.dia >= de && x.dia <= ate && (!busca || String(x.desc ?? "").toLowerCase().includes(busca)));
    const total = lista.reduce((t, x) => t + x.valor, 0);
    return { ...fonte, filtro: { dia_de: de, dia_ate: ate, busca }, qtd: lista.length, total: r2(total),
      despesas: lista.slice().sort((x, y) => y.valor - x.valor).slice(0, 250).map((x) => ({ dia: x.dia, descricao: x.desc, valor: r2(x.valor) })),
      obs: lista.length > 250 ? "Mostrando as 250 maiores; o total considera todas." : undefined };
  }
  if (a.detalhe === "notas") {
    const lista = (j.notas ?? []).filter((x) => (x.dia == null || (x.dia >= de && x.dia <= ate)) && (!busca || String(x.cliente ?? "").toLowerCase().includes(busca)));
    return { ...fonte, filtro: { dia_de: de, dia_ate: ate, busca }, qtd: lista.length,
      total_valor: r2(lista.reduce((t, x) => t + (x.valor || 0), 0)),
      total_ja_entrou: r2(lista.filter((x) => x.recebido).reduce((t, x) => t + (x.valor || 0), 0)),
      notas: lista.slice(0, 250).map((x) => ({ dia: x.dia, cliente: x.cliente, valor: r2(x.valor), liquido: r2(x.liquido), ja_entrou: x.recebido, competencia: x.competencia ?? null })) };
  }
  return { ...fonte, avisos: j.avisos ?? null, caixa_inicial: r2(j.caixaInicial),
    previsao_mes: { entradas: r2(j.totais.entradas), saidas: r2(j.totais.saidas), saldo_final: r2(j.totais.saldoFinal) },
    dias: j.dias.filter((x) => x.dia >= de && x.dia <= ate).map((x) => ({ dia: x.dia, entradas: r2(x.entradas), saidas: r2(x.saidas), saldo_final: r2(x.saldoFinal) })),
    obs: "Valores da planilha: dias passados são o que foi lançado; dias futuros são previsão (o que está programado)." };
}
