// Código compartilhado entre pipedrive-sync e pipedrive-webhook.
// Token: secret PIPEDRIVE_API_TOKEN das Edge Functions. Nunca no código.
import { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const PD_BASE = "https://api.pipedrive.com";
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Campos personalizados em uso (códigos do Pipedrive) ----------
type Kind = "text" | "single" | "multi";
export const DEAL_CF: Record<string, [string, Kind]> = {
  tipo_projeto:          ["ddf4cd461176543ff295f1734be04176b457a176", "multi"],
  area:                  ["c653659814add057acd199687e8b726d7d927093", "text"],
  mes:                   ["c8ab5532cd14c74135766ebe5a5425ab360a22e5", "text"],
  cidade_estado:         ["5158f9aeffcd87d60a498765b5399e8163b26d57", "text"],
  regiao:                ["b1f6c904563fcfd1d60ffc90ba30553de94172ed", "single"],
  origem:                ["2797b66c12b8f94986ccf8d09e4c5f61dcdd5991", "multi"],
  desenvolvimento:       ["841f2a0f69175027c6dc113b59bb6ad9b06be3f1", "multi"],
  padrao_empreendimento: ["a2da2a6a9f554f54118c107f05b03a1bcaf5a894", "multi"],
  tipo_produto:          ["aa81d455e9e5e1c012e3bd78a146566e1d0addfe", "multi"],
  valor_hora:            ["f83bf28cb2d69d0c1fa73a4590650315675b6e97", "text"],
  descricao_horas:       ["b6ab0082e50dee8712e9c8f07ecf98b65ccb4aea", "text"],
  observacao:            ["05d299f1746b1cdd4d1165520121a9a1d4e02fc7", "text"],
};
export const ORG_CF: Record<string, [string, Kind]> = {
  tipo_cliente: ["02332b3b239c5f1e4d4d811aac9813597c40d354", "single"],
};

// ---------- Pipedrive ----------
export function token(): string | null {
  const t = Deno.env.get("PIPEDRIVE_API_TOKEN");
  return t && t.trim() ? t.trim() : null;
}

export class PdNotFound extends Error {}

export async function pdRequest(method: string, path: string, params: Record<string, string | number> = {}, body?: unknown): Promise<any> {
  const url = new URL(PD_BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let last = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(url, {
      method,
      headers: { "x-api-token": token()!, Accept: "application/json",
                 ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (r.status === 429) { await sleep(2000 * (attempt + 1)); continue; }
    const text = await r.text();
    if (r.ok) return text ? JSON.parse(text) : {};
    if (r.status === 404 || r.status === 410) throw new PdNotFound(`${path} não encontrado`);
    last = `HTTP ${r.status}: ${text.slice(0, 300)}`;
    if (r.status >= 400 && r.status < 500) break;       // erro do pedido: não adianta repetir
    if (method !== "GET") break;                         // nunca repetir escrita às cegas
    await sleep(1500 * (attempt + 1));
  }
  throw new Error(`Pipedrive ${method} ${path} -> ${last}`);
}
export const pdGet = (path: string, params: Record<string, string | number> = {}) => pdRequest("GET", path, params);

export async function pdAllV2(path: string, extra: Record<string, string> = {}): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | null = null;
  do {
    const p: Record<string, string | number> = { limit: 500, ...extra };
    if (cursor) p.cursor = cursor;
    const d = await pdGet(path, p);
    out.push(...(d.data ?? []));
    cursor = d.additional_data?.next_cursor ?? null;
  } while (cursor);
  return out;
}

export async function pdAllV1(path: string): Promise<any[]> {
  const out: any[] = [];
  let start = 0;
  for (;;) {
    const d = await pdGet(path, { limit: 500, start });
    out.push(...(d.data ?? []));
    const pag = d.additional_data?.pagination;
    if (!pag?.more_items_in_collection) break;
    start = pag.next_start;
  }
  return out;
}

// ---------- Conversões ----------
export const s = (v: unknown) => {
  if (v == null) return null;
  if (typeof v === "object" && "value" in (v as any)) v = (v as any).value;
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).trim();
  return t === "" ? null : t;
};
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const int = (v: unknown) => (v == null || v === "" ? null : Math.trunc(Number(v)));
const ts = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const time = (v: unknown) => (typeof v === "string" && /^\d{1,2}:\d{2}/.test(v) ? v : null);
const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : []);
const primary = (list: unknown) => {
  if (!Array.isArray(list) || !list.length) return null;
  const p = list.find((x: any) => x?.primary) ?? list[0];
  return s(p?.value ?? p);
};

export type OptMap = Map<string, Map<number, string>>; // field_code -> option_id -> label

function cf(row: any, map: Record<string, [string, Kind]>, opts: OptMap) {
  const out: Record<string, unknown> = {};
  const c = row.custom_fields ?? {};
  for (const [col, [code, kind]] of Object.entries(map)) {
    let v = c[code];
    if (v && typeof v === "object" && !Array.isArray(v) && "value" in v) v = v.value;
    const labels = opts.get(code);
    const lab = (x: unknown) => (labels?.get(Number(x)) ?? s(x));
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) out[col] = null;
    else if (kind === "multi") {
      const arr = Array.isArray(v) ? v : String(v).split(",");
      out[col] = arr.map(lab).filter((x) => x != null);
    } else if (kind === "single") out[col] = lab(Array.isArray(v) ? v[0] : v);
    else out[col] = s(v);
  }
  return out;
}

const now = () => new Date().toISOString();

export const mapPipeline = (p: any) => ({
  id: p.id, name: s(p.name) ?? `Funil ${p.id}`, order_nr: int(p.order_nr), is_deleted: !!p.is_deleted,
  add_time: ts(p.add_time), update_time: ts(p.update_time), synced_at: now(),
});
export const mapStage = (x: any) => ({
  id: x.id, pipeline_id: x.pipeline_id, name: s(x.name) ?? `Etapa ${x.id}`, order_nr: int(x.order_nr),
  deal_probability: int(x.deal_probability), is_deleted: !!x.is_deleted,
  add_time: ts(x.add_time), update_time: ts(x.update_time), synced_at: now(),
});
export const mapOrg = (o: any, opts: OptMap) => ({
  id: o.id, name: s(o.name) ?? `Organização ${o.id}`, owner_id: o.owner_id ?? null,
  address: s(o.address), label_ids: ids(o.label_ids), ...cf(o, ORG_CF, opts),
  add_time: ts(o.add_time), update_time: ts(o.update_time), is_deleted: !!o.is_deleted, synced_at: now(),
});
export const mapPerson = (p: any) => ({
  id: p.id, name: s(p.name) ?? `Pessoa ${p.id}`, org_id: p.org_id ?? null, owner_id: p.owner_id ?? null,
  email: primary(p.emails), phone: primary(p.phones), label_ids: ids(p.label_ids),
  add_time: ts(p.add_time), update_time: ts(p.update_time), is_deleted: !!p.is_deleted, synced_at: now(),
});
export const mapDeal = (d: any, opts: OptMap) => ({
  id: d.id, title: s(d.title) ?? `Negócio ${d.id}`, value: num(d.value), currency: s(d.currency),
  status: d.status, pipeline_id: d.pipeline_id ?? null, stage_id: d.stage_id ?? null,
  org_id: d.org_id ?? null, person_id: d.person_id ?? null, owner_id: d.owner_id ?? null,
  label_ids: ids(d.label_ids), probability: int(d.probability), expected_close_date: date(d.expected_close_date),
  lost_reason: s(d.lost_reason), add_time: ts(d.add_time), update_time: ts(d.update_time),
  stage_change_time: ts(d.stage_change_time), won_time: ts(d.won_time), lost_time: ts(d.lost_time),
  close_time: ts(d.close_time), ...cf(d, DEAL_CF, opts), is_deleted: !!d.is_deleted, synced_at: now(),
});
export const mapActivity = (a: any) => ({
  id: a.id, subject: s(a.subject) ?? "(sem assunto)", type: s(a.type) ?? "task", done: !!a.done,
  due_date: date(a.due_date), due_time: time(a.due_time), duration: time(a.duration),
  deal_id: a.deal_id ?? null, lead_id: s(a.lead_id), person_id: a.person_id ?? null, org_id: a.org_id ?? null,
  owner_id: a.owner_id ?? null, priority: int(a.priority), location: s(a.location),
  marked_as_done_time: ts(a.marked_as_done_time), add_time: ts(a.add_time), update_time: ts(a.update_time),
  is_deleted: !!a.is_deleted, synced_at: now(),
});

// Entidades: tabela, endpoint v2 e conversão
export const ENTITIES: Record<string, { table: string; path: string; map: (x: any, o: OptMap) => any }> = {
  deal:         { table: "pd_deals",         path: "/api/v2/deals",         map: mapDeal },
  person:       { table: "pd_persons",       path: "/api/v2/persons",       map: (x) => mapPerson(x) },
  organization: { table: "pd_organizations", path: "/api/v2/organizations", map: mapOrg },
  activity:     { table: "pd_activities",    path: "/api/v2/activities",    map: (x) => mapActivity(x) },
  pipeline:     { table: "pd_pipelines",     path: "/api/v2/pipelines",     map: (x) => mapPipeline(x) },
  stage:        { table: "pd_stages",        path: "/api/v2/stages",        map: (x) => mapStage(x) },
};

// ---------- Banco ----------
export async function upsert(sb: SupabaseClient, table: string, rows: any[], onConflict = "id") {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export async function loadOpts(sb: SupabaseClient): Promise<OptMap> {
  const { data, error } = await sb.from("pd_field_options").select("field_code, option_id, label");
  if (error) throw new Error(`pd_field_options: ${error.message}`);
  const m: OptMap = new Map();
  for (const r of data ?? []) {
    if (!m.has(r.field_code)) m.set(r.field_code, new Map());
    m.get(r.field_code)!.set(Number(r.option_id), r.label);
  }
  return m;
}

// Busca o registro atual no Pipedrive e grava a cópia (ou marca como excluído)
export async function refreshOne(sb: SupabaseClient, entity: string, id: number, opts: OptMap) {
  const e = ENTITIES[entity];
  if (!e) return "ignorado";
  try {
    const d = await pdGet(`${e.path}/${id}`);
    if (!d?.data) throw new PdNotFound("vazio");
    await upsert(sb, e.table, [e.map(d.data, opts)]);
    return d.data.is_deleted ? "excluido" : "atualizado";
  } catch (err) {
    if (!(err instanceof PdNotFound)) throw err;
    const { error } = await sb.from(e.table).update({ is_deleted: true, synced_at: now() }).eq("id", id);
    if (error) throw new Error(`${e.table}: ${error.message}`);
    return "excluido";
  }
}
