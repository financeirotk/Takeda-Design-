import { createClient } from "@/lib/supabase/server";
import { Funil, type Deal, type Etapa, type FunilPd } from "./Funil";

// Lê a cópia do Pipedrive no Supabase (tabelas pd_*). Nada aqui escreve no Pipedrive.
export const dynamic = "force-dynamic";

type Sb = Awaited<ReturnType<typeof createClient>>;

// O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas.
async function todas<T>(sb: Sb, tabela: string, colunas: string, filtro?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from(tabela).select(colunas).order("id").range(de, de + 999);
    if (filtro) q = filtro(q);
    const { data, error } = await q;
    if (error) throw new Error(`${tabela}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default async function ComercialPage() {
  const sb = await createClient();
  const [funis, etapas, deals, orgs, pend] = await Promise.all([
    todas<FunilPd>(sb, "pd_pipelines", "id,name,order_nr", (q) => q.eq("is_deleted", false)),
    todas<Etapa>(sb, "pd_stages", "id,pipeline_id,name,order_nr", (q) => q.eq("is_deleted", false)),
    todas<Omit<Deal, "org" | "prox_atividade">>(sb, "pd_deals",
      "id,title,value,status,pipeline_id,stage_id,org_id,add_time,update_time,stage_change_time,won_time,lost_time,regiao,tipo_projeto,synced_at",
      (q) => q.eq("is_deleted", false)),
    todas<{ id: number; name: string }>(sb, "pd_organizations", "id,name"),
    todas<{ id: number; deal_id: number; due_date: string | null }>(sb, "pd_activities", "id,deal_id,due_date",
      (q) => q.eq("done", false).eq("is_deleted", false).not("deal_id", "is", null)),
  ]);

  const nomeOrg = new Map(orgs.map((o) => [o.id, o.name]));
  const prox = new Map<number, string>();
  for (const a of pend) {
    if (!a.due_date) continue;
    const atual = prox.get(a.deal_id);
    if (!atual || a.due_date < atual) prox.set(a.deal_id, a.due_date);
  }
  const lista: Deal[] = deals.map((d) => ({
    ...d,
    value: d.value == null ? null : Number(d.value),
    org: d.org_id ? nomeOrg.get(d.org_id) ?? null : null,
    prox_atividade: prox.get(d.id) ?? null,
  }));
  const atualizado = deals.reduce<string | null>((m, d) => (!m || (d.synced_at && d.synced_at > m) ? d.synced_at : m), null);

  return (
    <>
      <div className="topbar">
        <div>
          <p className="page-kicker">Comercial</p>
          <h1 className="page-title">Funil de Vendas</h1>
        </div>
      </div>
      <Funil funis={funis} etapas={etapas} deals={lista} atualizado={atualizado} agora={Date.now()} />
    </>
  );
}
