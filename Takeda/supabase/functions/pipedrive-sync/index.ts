// pipedrive-sync — cópia Pipedrive -> Supabase (somente leitura no Pipedrive).
// Chamada pelo pg_cron com o cabeçalho x-sync-secret (mesmo segredo do doit-sync, guardado no vault).
// Modos (body.mode):
//   "check" -> confere se o token existe e se o Pipedrive responde (não grava nada)
//   "full"  -> sincronização completa (padrão)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { ENTITIES, OptMap, mapActivity, mapDeal, mapOrg, mapPerson, mapPipeline, mapStage,
         pdAllV1, pdAllV2, pdGet, s, token, upsert } from "./pd.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (body: unknown, status = 200) => Response.json(body, { status });

async function markMissing(sb: SupabaseClient, table: string, runStart: string) {
  const { error, count } = await sb.from(table)
    .update({ is_deleted: true }, { count: "exact" })
    .lt("synced_at", runStart).eq("is_deleted", false);
  if (error) throw new Error(`${table} marcar excluídos: ${error.message}`);
  return count ?? 0;
}

async function fullSync(sb: SupabaseClient) {
  const runStart = new Date().toISOString();
  const counts: Record<string, number> = {};

  // Definições de campos -> opções (rótulos)
  const opts: OptMap = new Map();
  const optionRows: any[] = [];
  for (const [entity, path] of [["deal", "dealFields"], ["person", "personFields"],
                                 ["organization", "organizationFields"], ["activity", "activityFields"]] as const) {
    const fields = await pdAllV2(`/api/v2/${path}`);
    for (const f of fields) {
      if (!Array.isArray(f.options) || !f.options.length) continue;
      const m = new Map<number, string>();
      for (const o of f.options) {
        // algumas opções (ex.: tipos de atividade) têm id texto — fora desta tabela
        if (o?.id == null || o?.label == null || !Number.isFinite(Number(o.id))) continue;
        m.set(Number(o.id), String(o.label));
        optionRows.push({ entity, field_code: f.field_code, option_id: Number(o.id), label: String(o.label),
                          color: o.color ?? null, synced_at: new Date().toISOString() });
      }
      opts.set(f.field_code, m);
    }
  }
  await upsert(sb, "pd_field_options", optionRows, "entity,field_code,option_id");
  counts.field_options = optionRows.length;

  const users = await pdAllV1("/v1/users");
  await upsert(sb, "pd_users", users.map((u) => ({
    id: u.id, name: s(u.name) ?? `Usuário ${u.id}`, email: s(u.email),
    active: !!u.active_flag, is_admin: !!u.is_admin, synced_at: new Date().toISOString(),
  })));
  counts.users = users.length;

  const plan: [string, (x: any) => any][] = [
    ["pipeline", mapPipeline], ["stage", mapStage], ["organization", (x) => mapOrg(x, opts)],
    ["person", mapPerson], ["deal", (x) => mapDeal(x, opts)], ["activity", mapActivity],
  ];
  for (const [entity, map] of plan) {
    const e = ENTITIES[entity];
    const rows = await pdAllV2(e.path);
    await upsert(sb, e.table, rows.map(map));
    counts[e.table.replace("pd_", "")] = rows.length;
  }

  // O que não veio nesta rodada foi excluído no Pipedrive
  const missing: Record<string, number> = {};
  for (const [, e] of Object.entries(ENTITIES)) missing[e.table] = await markMissing(sb, e.table, runStart);
  return { counts, marcados_excluidos: missing };
}

Deno.serve(async (req) => {
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const secret = req.headers.get("x-sync-secret");
  if (!secret) return json({ error: "unauthorized" }, 401);
  const { data: expected } = await admin.rpc("get_sync_secret");
  if (!expected || secret !== expected) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const mode = body.mode ?? "full";

  if (!token()) return json({ ok: false, token_configurado: false, erro: "Secret PIPEDRIVE_API_TOKEN não encontrado" }, 500);

  if (mode === "check") {
    try {
      const me = await pdGet("/v1/users/me");
      return json({ ok: true, token_configurado: true, pipedrive_ok: !!me.success,
                    empresa: me.data?.company_name, usuario: me.data?.name, admin: !!me.data?.is_admin });
    } catch (e) {
      return json({ ok: false, token_configurado: true, pipedrive_ok: false, erro: String(e).slice(0, 300) }, 502);
    }
  }

  const { data: run } = await admin.from("pd_sync_runs").insert({ kind: "full" }).select("id").single();
  try {
    const result = await fullSync(admin);
    await admin.from("pd_sync_runs").update({ finished_at: new Date().toISOString(), counts: result }).eq("id", run?.id);
    return json({ ok: true, mode: "full", ...result });
  } catch (e) {
    await admin.from("pd_sync_runs").update({ finished_at: new Date().toISOString(), error: String(e).slice(0, 1000) }).eq("id", run?.id);
    return json({ ok: false, mode: "full", erro: String(e).slice(0, 500) }, 500);
  }
});
