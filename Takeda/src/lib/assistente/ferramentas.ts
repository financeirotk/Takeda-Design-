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
