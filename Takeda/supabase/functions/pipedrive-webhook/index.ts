// pipedrive-webhook — recebe avisos do Pipedrive e atualiza a cópia no Supabase.
// Eventos: POST do Pipedrive com HTTP Basic (usuário "pipedrive", senha = vault pd_webhook_secret).
//   Não confiamos no conteúdo do aviso: buscamos o registro atual na API e gravamos.
// Administração: POST com x-sync-secret e body.mode = "list" | "register".
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { ENTITIES, loadOpts, pdGet, pdRequest, refreshOne, token } from "./pd.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SELF_URL = `${SUPABASE_URL}/functions/v1/pipedrive-webhook`;
const HOOK_USER = "pipedrive";
const OBJECTS = ["deal", "person", "organization", "activity", "pipeline", "stage"];

const json = (body: unknown, status = 200) => Response.json(body, { status });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const semSenha = (w: any) => ({
  id: w.id, event_object: w.event_object, event_action: w.event_action, version: w.version,
  subscription_url: w.subscription_url, is_active: w.is_active, last_delivery_time: w.last_delivery_time,
  last_http_status: w.last_http_status,
});

async function listHooks() {
  const d = await pdGet("/v1/webhooks");
  return (d.data ?? []) as any[];
}

async function register(admin: SupabaseClient) {
  const { data: pass } = await admin.rpc("get_pd_webhook_secret");
  if (!pass) throw new Error("pd_webhook_secret não encontrado no vault");
  const existing = (await listHooks()).filter((w) => w.subscription_url === SELF_URL);
  const created: any[] = [];
  for (const obj of OBJECTS) {
    if (existing.some((w) => w.event_object === obj && (w.event_action === "*"))) continue;
    const r = await pdRequest("POST", "/v1/webhooks", {}, {
      subscription_url: SELF_URL, event_action: "*", event_object: obj, version: "2.0",
      http_auth_user: HOOK_USER, http_auth_password: pass,
    });
    created.push(semSenha(r.data ?? {}));
  }
  return { criados: created, ja_existiam: existing.map(semSenha) };
}

Deno.serve(async (req) => {
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  if (!token()) return json({ error: "PIPEDRIVE_API_TOKEN ausente" }, 500);

  // ----- Administração (cron / Claude, via banco) -----
  const syncSecret = req.headers.get("x-sync-secret");
  if (syncSecret) {
    const { data: expected } = await admin.rpc("get_sync_secret");
    if (!expected || !safeEqual(syncSecret, expected)) return json({ error: "unauthorized" }, 401);
    const body = await req.json().catch(() => ({}));
    try {
      if (body.mode === "register") return json({ ok: true, ...(await register(admin)) });
      if (body.mode === "list") return json({ ok: true, webhooks: (await listHooks()).map(semSenha) });
      return json({ error: "mode inválido" }, 400);
    } catch (e) {
      return json({ ok: false, erro: String(e).slice(0, 500) }, 500);
    }
  }

  // ----- Evento do Pipedrive -----
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Basic ")) return json({ error: "unauthorized" }, 401);
  let user = "", pass = "";
  try {
    const dec = atob(auth.slice(6));
    const i = dec.indexOf(":");
    user = dec.slice(0, i); pass = dec.slice(i + 1);
  } catch { return json({ error: "unauthorized" }, 401); }
  const { data: expected } = await admin.rpc("get_pd_webhook_secret");
  if (!expected || user !== HOOK_USER || !safeEqual(pass, expected)) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const meta = body.meta ?? {};
  const entity = String(meta.entity ?? meta.object ?? "");
  const action = String(meta.action ?? "");
  const id = Number(meta.entity_id ?? meta.id ?? body.data?.id ?? body.current?.id ?? body.previous?.id);

  const log = { action, entity, entity_id: Number.isFinite(id) ? id : null } as any;
  if (!ENTITIES[entity] || !Number.isFinite(id)) {
    await admin.from("pd_webhook_log").insert({ ...log, applied: false, error: "evento ignorado" });
    return json({ ok: true, ignorado: true });
  }

  try {
    const opts = entity === "deal" || entity === "organization" ? await loadOpts(admin) : new Map();
    const res = await refreshOne(admin, entity, id, opts);
    await admin.from("pd_webhook_log").insert({ ...log, applied: true, error: null });
    return json({ ok: true, resultado: res });
  } catch (e) {
    // Respondemos 200 mesmo assim: a cópia diária corrige, e o Pipedrive não desativa o webhook.
    await admin.from("pd_webhook_log").insert({ ...log, applied: false, error: String(e).slice(0, 500) });
    return json({ ok: false });
  }
});
