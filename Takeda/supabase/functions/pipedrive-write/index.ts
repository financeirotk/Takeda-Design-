// pipedrive-write — único caminho de escrita da intranet no Pipedrive.
// 1) confere o login (JWT) e se a pessoa tem acesso ao comercial;
// 2) grava no Pipedrive (fonte oficial);
// 3) só se o Pipedrive aceitar, atualiza a cópia (pd_*) e registra em pd_edit_log.
// Token: secret PIPEDRIVE_API_TOKEN. Nunca no código.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { DEAL_CF, loadOpts, pdGet, pdRequest, refreshOne, token } from "./pd.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

// campos personalizados que a ficha pode editar
const EDITAVEIS: Record<string, "text" | "single" | "multi"> = {
  regiao: "single", tipo_projeto: "multi", origem: "multi", desenvolvimento: "multi",
  padrao_empreendimento: "multi", tipo_produto: "multi",
  mes: "text", cidade_estado: "text", area: "text", valor_hora: "text", observacao: "text",
};

const DEAL_COLS = "id,title,value,status,pipeline_id,stage_id,lost_reason,expected_close_date,regiao,tipo_projeto,origem,desenvolvimento,padrao_empreendimento,tipo_produto,mes,cidade_estado,area,valor_hora,observacao";

class Recusa extends Error {}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "método inválido" }, 405);
  if (!token()) return json({ erro: "PIPEDRIVE_API_TOKEN ausente" }, 500);

  // ----- quem está pedindo -----
  const authz = req.headers.get("Authorization") ?? "";
  if (!authz.startsWith("Bearer ")) return json({ erro: "Faça login novamente." }, 401);
  const userSb = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authz } }, auth: { persistSession: false } });
  const { data: u } = await userSb.auth.getUser();
  if (!u?.user) return json({ erro: "Faça login novamente." }, 401);
  const [{ data: podeCom }, { data: ehDirecao }, { data: perfil }] = await Promise.all([
    userSb.rpc("pode", { p_modulo: "comercial" }),
    userSb.rpc("tem_papel", { papeis: ["admin", "direcao"] }),
    userSb.from("profiles").select("nome").eq("id", u.user.id).single(),
  ]);
  if (!podeCom && !ehDirecao) return json({ erro: "Seu acesso não permite editar o comercial." }, 403);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const acao = String(body.acao ?? "");
  const origem = body.origem === "assistente" ? "assistente" : "ficha";

  const log = async (entidade: string, id: number | null, antes: unknown, depois: unknown, ok: boolean, erro?: string) => {
    await admin.from("pd_edit_log").insert({
      user_id: u.user!.id, user_nome: perfil?.nome ?? u.user!.email, origem, acao, entidade, entidade_id: id,
      pedido: body, antes, depois, ok, erro: erro ?? null,
    });
  };

  try {
    // ---------- tipos de atividade (para o formulário) ----------
    if (acao === "tipos_atividade") {
      const d = await pdGet("/v1/activityTypes");
      return json({ tipos: (d.data ?? []).filter((t: any) => t.active_flag).map((t: any) => ({ key: t.key_string, nome: t.name })) });
    }

    // ---------- editar negócio ----------
    if (acao === "negocio") {
      const id = Number(body.deal_id);
      if (!Number.isInteger(id)) throw new Recusa("Negócio inválido.");
      const { data: antes } = await admin.from("pd_deals").select(DEAL_COLS).eq("id", id).single();
      if (!antes) throw new Recusa("Negócio não encontrado na cópia.");
      const m = (body.mudancas ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      const cf: Record<string, unknown> = {};

      if ("stage_id" in m) {
        const { data: et } = await admin.from("pd_stages").select("id,pipeline_id").eq("id", Number(m.stage_id)).single();
        if (!et) throw new Recusa("Etapa inválida.");
        patch.stage_id = et.id; patch.pipeline_id = et.pipeline_id;
      }
      if ("status" in m) {
        const st = String(m.status);
        if (!["open", "won", "lost"].includes(st)) throw new Recusa("Status inválido.");
        patch.status = st;
        if (st === "lost") {
          const motivo = String(m.lost_reason ?? "").trim();
          if (!motivo) throw new Recusa("Informe o motivo da perda.");
          patch.lost_reason = motivo.slice(0, 250);
        }
      }
      if ("value" in m) {
        const v = m.value === null || m.value === "" ? 0 : Number(m.value);
        if (!Number.isFinite(v) || v < 0) throw new Recusa("Valor inválido.");
        patch.value = v;
      }
      if ("expected_close_date" in m) {
        const dt = m.expected_close_date;
        if (dt !== null && !(typeof dt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dt))) throw new Recusa("Data inválida.");
        patch.expected_close_date = dt;
      }
      if ("title" in m) {
        const t = String(m.title ?? "").trim();
        if (!t) throw new Recusa("O título não pode ficar vazio.");
        patch.title = t.slice(0, 250);
      }

      // campos personalizados: rótulo -> id da opção
      const precisaOpts = Object.keys(m).some((k) => EDITAVEIS[k] && EDITAVEIS[k] !== "text");
      const opts = precisaOpts ? await loadOpts(admin) : new Map();
      for (const [col, tipo] of Object.entries(EDITAVEIS)) {
        if (!(col in m)) continue;
        const code = DEAL_CF[col][0];
        const v = m[col];
        if (tipo === "text") { cf[code] = v == null || String(v).trim() === "" ? null : String(v).trim().slice(0, 1000); continue; }
        const porRotulo = new Map([...(opts.get(code) ?? new Map()).entries()].map(([oid, lab]) => [lab, oid]));
        const ids = (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map((lab) => {
          const oid = porRotulo.get(String(lab));
          if (oid == null) throw new Recusa(`Opção desconhecida em ${col}: ${lab}`);
          return oid;
        });
        cf[code] = tipo === "single" ? (ids[0] ?? null) : (ids.length ? ids : null);
      }
      if (Object.keys(cf).length) patch.custom_fields = cf;
      if (!Object.keys(patch).length) throw new Recusa("Nada para mudar.");

      try {
        await pdRequest("PATCH", `/api/v2/deals/${id}`, {}, patch);
      } catch (e) {
        await log("deal", id, antes, null, false, String(e).slice(0, 500));
        return json({ erro: "O Pipedrive recusou a mudança. Nada foi alterado.", detalhe: String(e).slice(0, 300) }, 502);
      }
      await refreshOne(admin, "deal", id, await loadOpts(admin));
      const { data: depois } = await admin.from("pd_deals").select(DEAL_COLS).eq("id", id).single();
      await log("deal", id, antes, depois, true);
      return json({ ok: true, negocio: depois });
    }

    // ---------- criar negócio ----------
    if (acao === "novo_negocio") {
      const titulo = String(body.titulo ?? "").trim();
      if (!titulo) throw new Recusa("Informe o título.");
      const { data: et } = await admin.from("pd_stages").select("id,pipeline_id").eq("id", Number(body.stage_id)).single();
      if (!et) throw new Recusa("Escolha a etapa.");
      const novo: Record<string, unknown> = { title: titulo.slice(0, 250), pipeline_id: et.pipeline_id, stage_id: et.id };
      if (body.valor != null && body.valor !== "") {
        const v = Number(body.valor);
        if (!Number.isFinite(v) || v < 0) throw new Recusa("Valor inválido.");
        novo.value = v; novo.currency = "BRL";
      }
      if (Number.isInteger(Number(body.org_id)) && Number(body.org_id) > 0) novo.org_id = Number(body.org_id);
      let criado: any;
      try {
        criado = await pdRequest("POST", "/api/v2/deals", {}, novo);
      } catch (e) {
        await log("deal", null, null, null, false, String(e).slice(0, 500));
        return json({ erro: "O Pipedrive recusou o negócio. Nada foi criado.", detalhe: String(e).slice(0, 300) }, 502);
      }
      const did = Number(criado?.data?.id);
      if (Number.isInteger(did)) await refreshOne(admin, "deal", did, await loadOpts(admin));
      await log("deal", did || null, null, criado?.data ?? null, true);
      return json({ ok: true, deal_id: did });
    }

    // ---------- criar atividade ----------
    if (acao === "nova_atividade") {
      const dealId = Number(body.deal_id);
      const subject = String(body.assunto ?? "").trim();
      const due = String(body.data ?? "");
      if (!Number.isInteger(dealId)) throw new Recusa("Negócio inválido.");
      if (!subject) throw new Recusa("Informe o assunto.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Recusa("Informe a data.");
      const { data: deal } = await admin.from("pd_deals").select("id,person_id,org_id").eq("id", dealId).single();
      if (!deal) throw new Recusa("Negócio não encontrado.");
      const novo: Record<string, unknown> = { subject: subject.slice(0, 250), type: String(body.tipo ?? "task"), due_date: due, deal_id: dealId };
      if (typeof body.hora === "string" && /^\d{2}:\d{2}$/.test(body.hora)) novo.due_time = body.hora;
      if (deal.org_id) novo.org_id = deal.org_id;
      if (typeof body.nota === "string" && body.nota.trim()) novo.note = body.nota.trim().slice(0, 2000);
      let criado: any;
      try {
        criado = await pdRequest("POST", "/api/v2/activities", {}, novo);
      } catch (e) {
        await log("activity", null, null, null, false, String(e).slice(0, 500));
        return json({ erro: "O Pipedrive recusou a atividade. Nada foi criado.", detalhe: String(e).slice(0, 300) }, 502);
      }
      const aid = Number(criado?.data?.id);
      if (Number.isInteger(aid)) await refreshOne(admin, "activity", aid, new Map());
      await log("activity", aid || null, null, criado?.data ?? null, true);
      return json({ ok: true, atividade_id: aid });
    }

    // ---------- concluir / reabrir atividade ----------
    if (acao === "concluir_atividade") {
      const aid = Number(body.activity_id);
      if (!Number.isInteger(aid)) throw new Recusa("Atividade inválida.");
      const feito = body.feito !== false;
      const { data: antes } = await admin.from("pd_activities").select("id,subject,done,deal_id").eq("id", aid).single();
      if (!antes) throw new Recusa("Atividade não encontrada.");
      try {
        await pdRequest("PATCH", `/api/v2/activities/${aid}`, {}, { done: feito });
      } catch (e) {
        await log("activity", aid, antes, null, false, String(e).slice(0, 500));
        return json({ erro: "O Pipedrive recusou. Nada foi alterado.", detalhe: String(e).slice(0, 300) }, 502);
      }
      await refreshOne(admin, "activity", aid, new Map());
      if (antes.deal_id) await refreshOne(admin, "deal", antes.deal_id, await loadOpts(admin));
      await log("activity", aid, antes, { done: feito }, true);
      return json({ ok: true });
    }

    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    if (e instanceof Recusa) return json({ erro: e.message }, 400);
    console.error("pipedrive-write", e);
    return json({ erro: "Erro inesperado. Nada foi confirmado; tente de novo." }, 500);
  }
});
