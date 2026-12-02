"use client";

// Ficha do negócio: lê a cópia (pd_*) e grava SEMPRE pelo Pipedrive (função pipedrive-write).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtR } from "@/components/charts";
import type { Etapa, FunilPd } from "./Funil";

const PD_URL = "https://takedadesign2.pipedrive.com/deal/";
// códigos dos campos personalizados com opções (Pipedrive)
const CAMPOS_OPCOES = {
  regiao: "b1f6c904563fcfd1d60ffc90ba30553de94172ed",
  tipo_projeto: "ddf4cd461176543ff295f1734be04176b457a176",
  origem: "2797b66c12b8f94986ccf8d09e4c5f61dcdd5991",
  desenvolvimento: "841f2a0f69175027c6dc113b59bb6ad9b06be3f1",
} as const;

type Negocio = {
  id: number; title: string; value: number | null; status: string; pipeline_id: number | null; stage_id: number | null;
  org_id: number | null; person_id: number | null; lost_reason: string | null; expected_close_date: string | null;
  add_time: string | null; update_time: string | null; won_time: string | null; lost_time: string | null;
  regiao: string | null; tipo_projeto: string[] | null; origem: string[] | null; desenvolvimento: string[] | null;
  mes: string | null; cidade_estado: string | null; area: string | null; observacao: string | null;
};
type Atividade = { id: number; subject: string; type: string; done: boolean; due_date: string | null; due_time: string | null; marked_as_done_time: string | null };
type Edicao = { em: string; user_nome: string | null; origem: string; acao: string; ok: boolean; erro: string | null; pedido: any };

const COLS = "id,title,value,status,pipeline_id,stage_id,org_id,person_id,lost_reason,expected_close_date,add_time,update_time,won_time,lost_time,regiao,tipo_projeto,origem,desenvolvimento,mes,cidade_estado,area,observacao";
const dataBR = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const hojeISO = () => new Date().toISOString().slice(0, 10);
const STATUS_TXT: Record<string, string> = { open: "Aberto", won: "Ganho", lost: "Perdido" };

export function Ficha({ dealId, etapas, onClose }: { dealId: number; etapas: Etapa[]; onClose: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const router = useRouter();
  const [neg, setNeg] = useState<Negocio | null>(null);
  const [org, setOrg] = useState<string | null>(null);
  const [pessoa, setPessoa] = useState<{ name: string; email: string | null; phone: string | null } | null>(null);
  const [ativs, setAtivs] = useState<Atividade[]>([]);
  const [hist, setHist] = useState<Edicao[]>([]);
  const [opcoes, setOpcoes] = useState<Record<string, string[]>>({});
  const [tipos, setTipos] = useState<{ key: string; nome: string }[]>([]);
  const [form, setForm] = useState<Partial<Negocio>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [perdendo, setPerdendo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [nova, setNova] = useState({ assunto: "", tipo: "call", data: hojeISO(), hora: "" });
  const [verFeitas, setVerFeitas] = useState(false);

  const carregar = useCallback(async () => {
    const { data: d } = await sb.from("pd_deals").select(COLS).eq("id", dealId).single();
    if (!d) return;
    setNeg(d as Negocio);
    setForm({});
    const [o, p, a, h] = await Promise.all([
      d.org_id ? sb.from("pd_organizations").select("name").eq("id", d.org_id).single() : Promise.resolve({ data: null }),
      d.person_id ? sb.from("pd_persons").select("name,email,phone").eq("id", d.person_id).single() : Promise.resolve({ data: null }),
      sb.from("pd_activities").select("id,subject,type,done,due_date,due_time,marked_as_done_time").eq("deal_id", dealId).eq("is_deleted", false).order("due_date", { ascending: true }),
      sb.from("pd_edit_log").select("em,user_nome,origem,acao,ok,erro,pedido").eq("entidade", "deal").eq("entidade_id", dealId).order("em", { ascending: false }).limit(8),
    ]);
    setOrg((o.data as any)?.name ?? null);
    setPessoa((p.data as any) ?? null);
    setAtivs((a.data ?? []) as Atividade[]);
    setHist((h.data ?? []) as Edicao[]);
  }, [sb, dealId]);

  useEffect(() => { setMsg(null); setPerdendo(false); carregar(); }, [carregar]);

  // opções dos campos e tipos de atividade (uma vez)
  useEffect(() => {
    sb.from("pd_field_options").select("field_code,label").eq("entity", "deal").in("field_code", Object.values(CAMPOS_OPCOES)).order("option_id")
      .then(({ data }) => {
        const m: Record<string, string[]> = {};
        for (const [col, code] of Object.entries(CAMPOS_OPCOES)) m[col] = (data ?? []).filter((r) => r.field_code === code).map((r) => r.label);
        setOpcoes(m);
      });
    sb.functions.invoke("pipedrive-write", { body: { acao: "tipos_atividade" } }).then(({ data }) => { if (data?.tipos) setTipos(data.tipos); });
  }, [sb]);

  async function enviar(body: Record<string, unknown>, rotulo: string, sucesso: string) {
    setOcupado(rotulo); setMsg(null);
    const { data, error } = await sb.functions.invoke("pipedrive-write", { body });
    let erro: string | null = null;
    if (error) {
      try { const j = await (error as any).context?.json?.(); erro = j?.erro ?? null; } catch { /* sem corpo */ }
      erro ||= "Não consegui falar com o Pipedrive. Nada foi alterado.";
    } else if (data?.erro) erro = data.erro;
    setOcupado(null);
    if (erro) { setMsg({ ok: false, texto: erro }); return false; }
    setMsg({ ok: true, texto: sucesso });
    await carregar();
    router.refresh();
    return true;
  }

  if (!neg) return (
    <aside className="ficha"><div className="ficha-topo"><b>Carregando…</b><button className="btn-ghost" onClick={onClose}>✕</button></div></aside>
  );

  const etapasFunil = etapas.filter((e) => e.pipeline_id === neg.pipeline_id).sort((a, b) => (a.order_nr ?? 0) - (b.order_nr ?? 0));
  const v = <K extends keyof Negocio>(k: K): Negocio[K] => (k in form ? (form[k] as Negocio[K]) : neg[k]);
  const muda = <K extends keyof Negocio>(k: K, val: Negocio[K]) => setForm((f) => ({ ...f, [k]: val }));
  const alterados = Object.keys(form).filter((k) => JSON.stringify(form[k as keyof Negocio] ?? null) !== JSON.stringify(neg[k as keyof Negocio] ?? null));
  const toggle = (k: "tipo_projeto" | "origem" | "desenvolvimento", op: string) => {
    const atual = v(k) ?? [];
    muda(k, atual.includes(op) ? atual.filter((x) => x !== op) : [...atual, op]);
  };
  const pendentes = ativs.filter((a) => !a.done);
  const feitas = ativs.filter((a) => a.done).reverse();
  const nomeTipo = (k: string) => tipos.find((t) => t.key === k)?.nome ?? k;

  return (
    <aside className="ficha" aria-label="Ficha do negócio">
      <div className="ficha-topo">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ficha-titulo">{neg.title}</div>
          <div className="ficha-sub">{org ?? "sem organização"}{pessoa ? ` · ${pessoa.name}` : ""}</div>
        </div>
        <a className="btn-ghost" href={`${PD_URL}${neg.id}`} target="_blank" rel="noreferrer" title="Abrir no Pipedrive">Pipedrive ↗</a>
        <button className="btn-ghost" onClick={onClose} aria-label="Fechar">✕</button>
      </div>

      <div className="ficha-corpo">
        {msg && <div className={`ficha-msg${msg.ok ? " ok" : " erro"}`}>{msg.texto}</div>}

        {/* ----- situação ----- */}
        <section className="ficha-sec">
          <div className="ficha-linha">
            <span className={`ficha-status st-${neg.status}`}>{STATUS_TXT[neg.status] ?? neg.status}</span>
            <b className="ficha-valor">{neg.value ? fmtR(neg.value) : "sem valor"}</b>
          </div>
          {neg.status === "open" ? (
            <>
              <label className="ficha-rot">Etapa</label>
              <div className="ficha-linha">
                <select value={v("stage_id") ?? ""} onChange={(e) => muda("stage_id", Number(e.target.value))}>
                  {etapasFunil.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
                <button className="btn-acao" disabled={!!ocupado || v("stage_id") === neg.stage_id}
                  onClick={async () => { if (await enviar({ acao: "negocio", deal_id: neg.id, mudancas: { stage_id: v("stage_id") } }, "etapa", "Etapa alterada no Pipedrive.")) setForm({}); }}>
                  {ocupado === "etapa" ? "Movendo…" : "Mover"}
                </button>
              </div>
              {!perdendo ? (
                <div className="ficha-linha">
                  <button className="btn-acao ganho" disabled={!!ocupado}
                    onClick={() => enviar({ acao: "negocio", deal_id: neg.id, mudancas: { status: "won" } }, "ganho", "Negócio marcado como ganho no Pipedrive.")}>
                    {ocupado === "ganho" ? "Salvando…" : "✓ Ganho"}
                  </button>
                  <button className="btn-acao perdido" disabled={!!ocupado} onClick={() => setPerdendo(true)}>✕ Perdido</button>
                </div>
              ) : (
                <div className="ficha-perda">
                  <label className="ficha-rot">Motivo da perda</label>
                  <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: preço, cliente desistiu, escolheu outro escritório…" autoFocus />
                  <div className="ficha-linha">
                    <button className="btn-acao perdido" disabled={!!ocupado || !motivo.trim()}
                      onClick={async () => { if (await enviar({ acao: "negocio", deal_id: neg.id, mudancas: { status: "lost", lost_reason: motivo } }, "perda", "Negócio marcado como perdido no Pipedrive.")) { setPerdendo(false); setMotivo(""); } }}>
                      {ocupado === "perda" ? "Salvando…" : "Confirmar perda"}
                    </button>
                    <button className="btn-ghost" onClick={() => setPerdendo(false)}>cancelar</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="ficha-linha">
              <span className="ficha-sub">
                {neg.status === "won" ? `Ganho em ${dataBR(neg.won_time)}` : `Perdido em ${dataBR(neg.lost_time)}${neg.lost_reason ? ` · ${neg.lost_reason}` : ""}`}
              </span>
              <button className="btn-ghost" disabled={!!ocupado}
                onClick={() => enviar({ acao: "negocio", deal_id: neg.id, mudancas: { status: "open" } }, "reabrir", "Negócio reaberto no Pipedrive.")}>
                {ocupado === "reabrir" ? "Reabrindo…" : "Reabrir"}
              </button>
            </div>
          )}
        </section>

        {/* ----- próximas atividades ----- */}
        <section className="ficha-sec">
          <h3>Atividades</h3>
          {pendentes.length === 0 && <p className="ficha-sub">Nenhuma atividade pendente.</p>}
          {pendentes.map((a) => (
            <div key={a.id} className={`ficha-ativ${a.due_date && a.due_date < hojeISO() ? " atrasada" : ""}`}>
              <button className="ficha-check" title="Marcar como feita" disabled={!!ocupado}
                onClick={() => enviar({ acao: "concluir_atividade", activity_id: a.id }, `a${a.id}`, "Atividade concluída no Pipedrive.")}>
                {ocupado === `a${a.id}` ? "…" : ""}
              </button>
              <div style={{ flex: 1 }}>
                <div>{a.subject}</div>
                <div className="ficha-sub">{nomeTipo(a.type)} · {dataBR(a.due_date)}{a.due_time ? ` ${a.due_time.slice(0, 5)}` : ""}{a.due_date && a.due_date < hojeISO() ? " · atrasada" : ""}</div>
              </div>
            </div>
          ))}
          <div className="ficha-nova">
            <input placeholder="Próximo passo (ex.: Follow-up da proposta)" value={nova.assunto} onChange={(e) => setNova({ ...nova, assunto: e.target.value })} />
            <div className="ficha-linha">
              <select value={nova.tipo} onChange={(e) => setNova({ ...nova, tipo: e.target.value })}>
                {(tipos.length ? tipos : [{ key: "call", nome: "Ligação" }, { key: "meeting", nome: "Reunião" }, { key: "task", nome: "Tarefa" }, { key: "email", nome: "E-mail" }])
                  .map((t) => <option key={t.key} value={t.key}>{t.nome}</option>)}
              </select>
              <input type="date" value={nova.data} onChange={(e) => setNova({ ...nova, data: e.target.value })} />
              <input type="time" value={nova.hora} onChange={(e) => setNova({ ...nova, hora: e.target.value })} />
              <button className="btn-acao" disabled={!!ocupado || !nova.assunto.trim() || !nova.data}
                onClick={async () => { if (await enviar({ acao: "nova_atividade", deal_id: neg.id, assunto: nova.assunto, tipo: nova.tipo, data: nova.data, hora: nova.hora || undefined }, "nova", "Atividade criada no Pipedrive.")) setNova({ assunto: "", tipo: nova.tipo, data: hojeISO(), hora: "" }); }}>
                {ocupado === "nova" ? "Criando…" : "Agendar"}
              </button>
            </div>
          </div>
          {feitas.length > 0 && (
            <button className="btn-link" onClick={() => setVerFeitas((x) => !x)}>{verFeitas ? "esconder" : "ver"} {feitas.length} feitas</button>
          )}
          {verFeitas && feitas.map((a) => (
            <div key={a.id} className="ficha-ativ feita">
              <span className="ficha-check on">✓</span>
              <div style={{ flex: 1 }}><div>{a.subject}</div><div className="ficha-sub">{nomeTipo(a.type)} · {dataBR(a.due_date)}</div></div>
            </div>
          ))}
        </section>

        {/* ----- dados ----- */}
        <section className="ficha-sec">
          <h3>Dados</h3>
          <div className="ficha-grade">
            <div><label className="ficha-rot">Valor (R$)</label>
              <input type="number" min={0} step={1000} value={v("value") ?? ""} onChange={(e) => muda("value", e.target.value === "" ? null : Number(e.target.value))} /></div>
            <div><label className="ficha-rot">Previsão de fechamento</label>
              <input type="date" value={v("expected_close_date") ?? ""} onChange={(e) => muda("expected_close_date", e.target.value || null)} /></div>
            <div><label className="ficha-rot">Região</label>
              <select value={v("regiao") ?? ""} onChange={(e) => muda("regiao", e.target.value || null)}>
                <option value="">(sem região)</option>
                {(opcoes.regiao ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select></div>
            <div><label className="ficha-rot">Cidade/Estado</label>
              <input value={v("cidade_estado") ?? ""} onChange={(e) => muda("cidade_estado", e.target.value)} /></div>
            <div><label className="ficha-rot">Área</label>
              <input value={v("area") ?? ""} onChange={(e) => muda("area", e.target.value)} /></div>
            <div><label className="ficha-rot">Mês</label>
              <input value={v("mes") ?? ""} onChange={(e) => muda("mes", e.target.value)} placeholder="ex.: 12 - Dezembro 2026" /></div>
          </div>
          {(["tipo_projeto", "origem", "desenvolvimento"] as const).map((k) => (
            <div key={k}>
              <label className="ficha-rot">{{ tipo_projeto: "Tipo de projeto", origem: "Origem", desenvolvimento: "Desenvolvimento" }[k]}</label>
              <div className="ficha-chips">
                {(opcoes[k] ?? []).map((o) => (
                  <button key={o} type="button" className={`chip-op${(v(k) ?? []).includes(o) ? " on" : ""}`} onClick={() => toggle(k, o)}>{o}</button>
                ))}
              </div>
            </div>
          ))}
          <label className="ficha-rot">Observação</label>
          <textarea rows={3} value={v("observacao") ?? ""} onChange={(e) => muda("observacao", e.target.value)} />
          <div className="ficha-linha" style={{ justifyContent: "flex-end" }}>
            {alterados.length > 0 && <button className="btn-ghost" onClick={() => setForm({})}>descartar</button>}
            <button className="btn-acao" disabled={!!ocupado || alterados.filter((k) => k !== "stage_id").length === 0}
              onClick={async () => {
                const mudancas = Object.fromEntries(alterados.filter((k) => k !== "stage_id").map((k) => [k, form[k as keyof Negocio]]));
                if (await enviar({ acao: "negocio", deal_id: neg.id, mudancas }, "dados", "Dados salvos no Pipedrive.")) setForm({});
              }}>
              {ocupado === "dados" ? "Salvando…" : `Salvar no Pipedrive${alterados.filter((k) => k !== "stage_id").length ? ` (${alterados.filter((k) => k !== "stage_id").length})` : ""}`}
            </button>
          </div>
        </section>

        {/* ----- histórico pela intranet ----- */}
        {hist.length > 0 && (
          <section className="ficha-sec">
            <h3>Alterações feitas pela intranet</h3>
            {hist.map((h, i) => (
              <div key={i} className="ficha-hist">
                <span>{new Date(h.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
                <span>{h.user_nome ?? "—"}{h.origem === "assistente" ? " (via assistente)" : ""}</span>
                <span className={h.ok ? "" : "erro"}>{h.ok ? Object.keys(h.pedido?.mudancas ?? {}).join(", ") || h.acao : `falhou: ${h.erro?.slice(0, 80)}`}</span>
              </div>
            ))}
          </section>
        )}
        <p className="ficha-rodape">Criado em {dataBR(neg.add_time)} · Tudo que você salva aqui vai primeiro para o Pipedrive.</p>
      </div>
    </aside>
  );
}

// Criar negócio novo (vai direto para o Pipedrive; depois abre a ficha)
export function NovoNegocio({ funis, etapas, funilInicial, onClose, onCriado }: {
  funis: FunilPd[]; etapas: Etapa[]; funilInicial: number | null; onClose: () => void; onCriado: (id: number) => void;
}) {
  const sb = useMemo(() => createClient(), []);
  const router = useRouter();
  const ordenados = [...funis].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const [funil, setFunil] = useState<number | null>(funilInicial);
  const etapasF = etapas.filter((e) => e.pipeline_id === funil).sort((a, b) => (a.order_nr ?? 0) - (b.order_nr ?? 0));
  const [etapa, setEtapa] = useState<number | null>(null);
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { setEtapa(etapasF[0]?.id ?? null); }, [funil]); // eslint-disable-line react-hooks/exhaustive-deps

  async function criar() {
    setBusy(true); setErro(null);
    const { data, error } = await sb.functions.invoke("pipedrive-write", { body: { acao: "novo_negocio", titulo, stage_id: etapa, valor: valor || null } });
    let e: string | null = null;
    if (error) { try { e = (await (error as any).context?.json?.())?.erro ?? null; } catch { /* */ } e ||= "Não consegui falar com o Pipedrive. Nada foi criado."; }
    else if (data?.erro) e = data.erro;
    setBusy(false);
    if (e || !data?.deal_id) { setErro(e ?? "Não foi possível criar."); return; }
    router.refresh();
    onCriado(data.deal_id);
  }

  return (
    <aside className="ficha" aria-label="Novo negócio">
      <div className="ficha-topo"><div style={{ flex: 1 }}><div className="ficha-titulo">Novo negócio</div><div className="ficha-sub">é criado direto no Pipedrive</div></div>
        <button className="btn-ghost" onClick={onClose} aria-label="Fechar">✕</button></div>
      <div className="ficha-corpo">
        {erro && <div className="ficha-msg erro">{erro}</div>}
        <section className="ficha-sec">
          <label className="ficha-rot">Título</label>
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: 612/26 - Nome do empreendimento" autoFocus />
          <label className="ficha-rot">Funil</label>
          <select value={funil ?? ""} onChange={(e) => setFunil(Number(e.target.value) || null)}>
            <option value="">(escolha)</option>
            {ordenados.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <label className="ficha-rot">Etapa</label>
          <select value={etapa ?? ""} onChange={(e) => setEtapa(Number(e.target.value) || null)} disabled={!funil}>
            {etapasF.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <label className="ficha-rot">Valor (R$, opcional)</label>
          <input type="number" min={0} step={1000} value={valor} onChange={(e) => setValor(e.target.value)} />
          <div className="ficha-linha" style={{ justifyContent: "flex-end" }}>
            <button className="btn-acao" disabled={busy || !titulo.trim() || !etapa} onClick={criar}>{busy ? "Criando…" : "Criar no Pipedrive"}</button>
          </div>
        </section>
        <p className="ficha-rodape">Depois de criado, a ficha abre para você completar região, tipo de projeto, origem e atividades.</p>
      </div>
    </aside>
  );
}
