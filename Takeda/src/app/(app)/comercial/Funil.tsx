"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Info } from "@/components/Info";
import { Kpi, fmtN, fmtR } from "@/components/charts";
import { Chat } from "../assistente/Chat";
import { Ficha, NovoNegocio } from "./Ficha";
import "../assistente/assistente.css";
import "./funil.css";

export type FunilPd = { id: number; name: string; order_nr: number | null };
export type Etapa = { id: number; pipeline_id: number; name: string; order_nr: number | null };
export type Deal = {
  id: number; title: string; value: number | null; status: "open" | "won" | "lost" | "deleted";
  pipeline_id: number | null; stage_id: number | null; org_id: number | null; org: string | null;
  add_time: string | null; update_time: string | null; stage_change_time: string | null;
  won_time: string | null; lost_time: string | null; regiao: string | null; tipo_projeto: string[] | null;
  synced_at: string | null; prox_atividade: string | null;
};

const PD_URL = "https://takedadesign2.pipedrive.com/deal/";
const DIA = 86_400_000;
const TODOS = "todos";
const STATUS_LABEL: Record<string, string> = { open: "Aberto", won: "Ganho", lost: "Perdido" };

const dias = (iso: string | null, agora: number) => (iso ? Math.floor((agora - new Date(iso).getTime()) / DIA) : null);
const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
function ago(iso: string | null, agora: number) {
  if (!iso) return "nunca";
  const min = Math.round((agora - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
}

const SUGESTOES_FUNIL = [
  "Quanto temos em aberto por funil?",
  "Quais negócios abertos estão parados há mais de 30 dias?",
  "Quanto ganhamos por mês em 2026?",
  "Quais são os 10 maiores negócios em aberto e a próxima atividade de cada um?",
];

type FiltroKpi = null | "parados" | "atrasadas" | "sem_atividade";
type Status = "open" | "won" | "lost" | "todos";
type Linha = Deal & { etapa: string; etapa_ordem: number; funil: string; na_etapa: number | null; sem_att: number | null; fechado: string | null };
type Col = "title" | "funil" | "etapa_ordem" | "value" | "regiao" | "na_etapa" | "sem_att" | "prox_atividade" | "fechado";

export function Funil({ funis, etapas, deals, atualizado, agora }: {
  funis: FunilPd[]; etapas: Etapa[]; deals: Deal[]; atualizado: string | null; agora: number;
}) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const hoje = new Date(agora).toISOString().slice(0, 10);

  const etapaPorId = useMemo(() => new Map(etapas.map((e) => [e.id, e])), [etapas]);
  const funilPorId = useMemo(() => new Map(funis.map((f) => [f.id, f])), [funis]);

  // funis que têm algum negócio, com a contagem de abertos
  const abertosPorFunil = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of deals) if (d.status === "open" && d.pipeline_id) m.set(d.pipeline_id, (m.get(d.pipeline_id) ?? 0) + 1);
    return m;
  }, [deals]);
  const funisUsados = useMemo(() => {
    const usados = new Set(deals.map((d) => d.pipeline_id));
    return funis.filter((f) => usados.has(f.id)).sort((a, b) => (a.order_nr ?? 0) - (b.order_nr ?? 0));
  }, [funis, deals]);
  const padrao = useMemo(() => {
    let melhor: number | null = null, n = -1;
    for (const [id, c] of abertosPorFunil) if (c > n) { melhor = id; n = c; }
    return melhor;
  }, [abertosPorFunil]);

  const funilParam = sp.get("funil");
  const funilSel: number | typeof TODOS = funilParam === TODOS ? TODOS : Number(funilParam) || padrao || TODOS;
  const visao = sp.get("ver") === "quadro" ? "quadro" : "lista";
  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(sp.toString());
    q.set(k, v);
    router.replace(`${path}?${q.toString()}`, { scroll: false });
  };
  const escolherFunil = (v: string) => { setParam("funil", v); setKpiF(null); setEtapaSel(null); };

  const [status, setStatus] = useState<Status>("open");
  const [regiao, setRegiao] = useState("");
  const [tipo, setTipo] = useState("");
  const [limite, setLimite] = useState(30);
  const [busca, setBusca] = useState("");
  const [kpiF, setKpiF] = useState<FiltroKpi>(null);
  const [etapaSel, setEtapaSel] = useState<number | null>(null);
  const [chat, setChat] = useState(false);
  const [ficha, setFicha] = useState<number | null>(null);
  const abrirFicha = (id: number) => { setChat(false); setCriando(false); setFicha(id); };
  const [criando, setCriando] = useState(false);
  const [ord, setOrd] = useState<{ k: Col; dir: 1 | -1 }>({ k: "etapa_ordem", dir: 1 });

  const regioes = useMemo(() => [...new Set(deals.map((d) => d.regiao).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR")), [deals]);
  const tipos = useMemo(() => [...new Set(deals.flatMap((d) => d.tipo_projeto ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR")), [deals]);

  // negócios do funil escolhido + filtros (todos os status)
  const base = useMemo(() => deals.filter((d) =>
    (funilSel === TODOS || d.pipeline_id === funilSel) &&
    (!regiao || (d.regiao ?? "(sem região)") === regiao) &&
    (!tipo || (d.tipo_projeto ?? []).includes(tipo)) &&
    (!busca || d.title.toLowerCase().includes(busca.toLowerCase()) || (d.org ?? "").toLowerCase().includes(busca.toLowerCase()))
  ), [deals, funilSel, regiao, tipo, busca]);

  const parado = (d: Deal) => d.status === "open" && (dias(d.update_time, agora) ?? 0) > limite;
  const atrasada = (d: Deal) => d.status === "open" && !!d.prox_atividade && d.prox_atividade < hoje;
  const abertos = useMemo(() => base.filter((d) => d.status === "open"), [base]);
  const passaKpi = (d: Deal) =>
    (kpiF !== "parados" || parado(d)) &&
    (kpiF !== "atrasadas" || atrasada(d)) &&
    (kpiF !== "sem_atividade" || (d.status === "open" && !d.prox_atividade));

  const kpis = useMemo(() => {
    const desde = agora - 365 * DIA;
    const ganhos = base.filter((d) => d.status === "won" && d.won_time && new Date(d.won_time).getTime() >= desde);
    const perdidos = base.filter((d) => d.status === "lost" && d.lost_time && new Date(d.lost_time).getTime() >= desde);
    return {
      n: abertos.length,
      valor: abertos.reduce((s, d) => s + (d.value ?? 0), 0),
      semValor: abertos.filter((d) => !d.value).length,
      parados: abertos.filter(parado).length,
      atrasadas: abertos.filter(atrasada).length,
      semAtividade: abertos.filter((d) => !d.prox_atividade).length,
      ganhos: ganhos.length,
      valorGanho: ganhos.reduce((s, d) => s + (d.value ?? 0), 0),
      conversao: ganhos.length + perdidos.length ? ganhos.length / (ganhos.length + perdidos.length) : null,
      perdidos: perdidos.length,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, abertos, limite, agora]);

  // linhas da lista (status escolhido + cartões), com campos calculados para ordenar
  const linhas: Linha[] = useMemo(() => base
    .filter((d) => (status === "todos" ? d.status !== "deleted" : d.status === status) && passaKpi(d))
    .map((d) => {
      const e = d.stage_id ? etapaPorId.get(d.stage_id) : undefined;
      return {
        ...d,
        etapa: e?.name ?? "—",
        etapa_ordem: e?.order_nr ?? 999,
        funil: (d.pipeline_id && funilPorId.get(d.pipeline_id)?.name) || "—",
        na_etapa: d.status === "open" ? dias(d.stage_change_time ?? d.add_time, agora) : null,
        sem_att: dias(d.update_time, agora),
        fechado: d.status === "won" ? d.won_time : d.status === "lost" ? d.lost_time : null,
      };
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [base, status, kpiF, limite, agora, etapaPorId, funilPorId]);

  // faixa de etapas (só com um funil escolhido)
  const faixa = useMemo(() => {
    if (funilSel === TODOS) return [];
    return etapas.filter((e) => e.pipeline_id === funilSel).sort((a, b) => (a.order_nr ?? 0) - (b.order_nr ?? 0)).map((e) => {
      const itens = linhas.filter((d) => d.stage_id === e.id);
      return { etapa: e, n: itens.length, valor: itens.reduce((s, d) => s + (d.value ?? 0), 0) };
    });
  }, [etapas, funilSel, linhas]);

  const tabela = useMemo(() => {
    const rows = etapaSel ? linhas.filter((d) => d.stage_id === etapaSel) : linhas;
    const { k, dir } = ord;
    return [...rows].sort((a, b) => {
      const va = a[k], vb = b[k];
      if (va == null && vb == null) return 0;
      if (va == null) return 1; if (vb == null) return -1;
      const c = typeof va === "string" ? va.localeCompare(String(vb), "pt-BR") : Number(va) - Number(vb);
      // desempate: dentro da mesma etapa, mais recente primeiro
      return c * dir || (b.update_time ?? "").localeCompare(a.update_time ?? "");
    });
  }, [linhas, etapaSel, ord]);

  const resumo = useMemo(() => {
    if (funilSel !== TODOS) return [];
    const desde = agora - 365 * DIA;
    return funisUsados.map((f) => {
      const ds = base.filter((d) => d.pipeline_id === f.id);
      const ab = ds.filter((d) => d.status === "open");
      const g = ds.filter((d) => d.status === "won" && d.won_time && new Date(d.won_time).getTime() >= desde).length;
      const p = ds.filter((d) => d.status === "lost" && d.lost_time && new Date(d.lost_time).getTime() >= desde).length;
      return { f, abertos: ab.length, valor: ab.reduce((s, d) => s + (d.value ?? 0), 0), parados: ab.filter(parado).length,
               atrasadas: ab.filter(atrasada).length, ganhos: g, perdidos: p, conv: g + p ? g / (g + p) : null };
    }).filter((r) => r.abertos + r.ganhos + r.perdidos > 0).sort((a, b) => b.abertos - a.abertos);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funilSel, funisUsados, base, limite, agora]);

  const nFiltros = [regiao, tipo, busca].filter(Boolean).length + (kpiF ? 1 : 0) + (etapaSel ? 1 : 0) + (status !== "open" ? 1 : 0);
  const limpar = () => { setRegiao(""); setTipo(""); setBusca(""); setKpiF(null); setEtapaSel(null); setStatus("open"); };
  const kpiLabel = { parados: `Sem atualização há ${limite}+ dias`, atrasadas: "Com atividade atrasada", sem_atividade: "Sem próxima atividade" };
  const clicarKpi = (f: Exclude<FiltroKpi, null>) => { setKpiF((v) => (v === f ? null : f)); setStatus("open"); };

  const th = (k: Col, label: string, right = false) => (
    <th className="sortable" style={right ? { textAlign: "right" } : undefined}
      onClick={() => setOrd((o) => ({ k, dir: o.k === k ? (o.dir === 1 ? -1 : 1) : (k === "title" || k === "etapa_ordem" || k === "funil" || k === "regiao" || k === "prox_atividade" ? 1 : -1) }))}>
      {label}{ord.k === k ? (ord.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );

  const ativ = (d: Deal) => {
    if (d.status !== "open") return <span className="muted">—</span>;
    if (!d.prox_atividade) return <span className="ativ nenhuma">sem atividade</span>;
    return <span className={`ativ${atrasada(d) ? " atrasada" : ""}`}>{atrasada(d) ? "atrasada · " : ""}{dataBR(d.prox_atividade)}</span>;
  };

  return (
    <>
      <div className="funil-topo">
        <div className="sync pd-sync" title="A cópia é atualizada em tempo real pelos avisos do Pipedrive e conferida toda madrugada.">
          <i className="dot" /> Pipedrive atualizado {ago(atualizado, agora)} · tempo real
        </div>
        <div className="funil-acoes">
          <button className="btn-novo" onClick={() => { setChat(false); setFicha(null); setCriando(true); }}>+ Novo negócio</button>
          <button className={`btn-assist${chat ? " on" : ""}`} onClick={() => { setFicha(null); setChat((v) => !v); }}>✦ Perguntar ao assistente</button>
          <div className="pills">
            <button className={`pill${visao === "lista" ? " active" : ""}`} onClick={() => setParam("ver", "lista")}>Lista</button>
            <button className={`pill${visao === "quadro" ? " active" : ""}`} onClick={() => setParam("ver", "quadro")}>Quadro</button>
          </div>
        </div>
      </div>

      <div className="filters filtros-extra">
        <div className="field"><label>Funil</label>
          <select value={String(funilSel)} onChange={(e) => escolherFunil(e.target.value)} className="funil-sel">
            <option value={TODOS}>Todos os funis</option>
            {funisUsados.map((f) => <option key={f.id} value={f.id}>{f.name} — {abertosPorFunil.get(f.id) ?? 0} abertos</option>)}
          </select></div>
        <div className="field"><label>Status</label>
          <select value={status} className={status !== "open" ? "on" : ""} onChange={(e) => { setStatus(e.target.value as Status); setKpiF(null); }}>
            <option value="open">Abertos</option>
            <option value="won">Ganhos</option>
            <option value="lost">Perdidos</option>
            <option value="todos">Todos</option>
          </select></div>
        <div className="field"><label>Região</label>
          <select value={regiao} className={regiao ? "on" : ""} onChange={(e) => setRegiao(e.target.value)}>
            <option value="">(Todas)</option>
            {regioes.map((r) => <option key={r} value={r}>{r}</option>)}
            <option value="(sem região)">(sem região)</option>
          </select></div>
        <div className="field"><label>Tipo de projeto</label>
          <select value={tipo} className={tipo ? "on" : ""} onChange={(e) => setTipo(e.target.value)}>
            <option value="">(Todos)</option>
            {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
          </select></div>
        <div className="field"><label>Parado = sem atualização há</label>
          <select value={limite} onChange={(e) => setLimite(Number(e.target.value))}>
            {[15, 30, 60, 90].map((d) => <option key={d} value={d}>{d} dias</option>)}
          </select></div>
        <div className="field"><label>Buscar</label>
          <input className="search" placeholder="Negócio ou organização…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        {nFiltros > 0 && <button className="btn-ghost" onClick={limpar}>Limpar filtros</button>}
      </div>

      <div className="kpi-grid">
        <Kpi valor={fmtN(kpis.n)} rotulo="Negócios abertos" sub={kpis.semValor ? `${kpis.semValor} sem valor preenchido` : undefined} />
        <Kpi valor={fmtR(kpis.valor)} rotulo="Valor em aberto"
          info={<Info texto="Soma do campo Valor dos negócios abertos no Pipedrive, no funil e filtros escolhidos." />} />
        <Kpi valor={kpis.parados} rotulo={`Sem atualização há ${limite}+ dias`} sub="clique para filtrar" destaque="#b8203a"
          info={<Info texto="Negócios abertos que ninguém editou no Pipedrive (etapa, valor, campos) no período escolhido." />}
          onClick={() => clicarKpi("parados")} />
        <Kpi valor={kpis.atrasadas} rotulo="Com atividade atrasada" sub={`${kpis.semAtividade} sem próxima atividade`} destaque="#e8823a"
          info={<Info texto="Negócios abertos cuja próxima atividade pendente no Pipedrive já venceu." />}
          onClick={() => clicarKpi("atrasadas")} />
        <Kpi valor={kpis.conversao == null ? "—" : `${fmtN(kpis.conversao * 100, 0)}%`} rotulo="Conversão (12 meses)"
          sub={`${kpis.ganhos} ganhos (${fmtR(kpis.valorGanho)}) · ${kpis.perdidos} perdidos`}
          info={<Info texto="Ganhos ÷ (ganhos + perdidos) entre os negócios fechados nos últimos 12 meses, no funil e filtros escolhidos." />} />
      </div>
      {kpiF && <div className="filtro-ativo">Filtrado pelo cartão: <b>{kpiLabel[kpiF]}</b>
        {kpiF === "atrasadas" && <button className="btn-ghost" onClick={() => setKpiF("sem_atividade")}>ver sem atividade</button>}
        <button className="btn-ghost" onClick={() => setKpiF(null)}>limpar</button></div>}

      {funilSel === TODOS && (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="hm-head"><h2 className="hm-title">Funis · <span className="per">clique para abrir</span></h2></div>
          <div className="hm-wrap" style={{ maxHeight: 320 }}>
            <table className="acessos tabela-proj">
              <thead><tr>
                <th>Funil</th><th style={{ textAlign: "right" }}>Abertos</th><th style={{ textAlign: "right" }}>Valor em aberto</th>
                <th style={{ textAlign: "right" }}>Parados</th><th style={{ textAlign: "right" }}>Ativ. atrasada</th>
                <th style={{ textAlign: "right" }}>Ganhos 12m</th><th style={{ textAlign: "right" }}>Perdidos 12m</th><th style={{ textAlign: "right" }}>Conversão</th>
              </tr></thead>
              <tbody>
                {resumo.map((r) => (
                  <tr key={r.f.id} className="linha-click" onClick={() => escolherFunil(String(r.f.id))}>
                    <td><span className="proj-link">{r.f.name}</span></td>
                    <td className="r">{r.abertos}</td>
                    <td className="r">{fmtR(r.valor)}</td>
                    <td className="r" style={{ color: r.parados ? "#b8203a" : undefined }}>{r.parados || "—"}</td>
                    <td className="r" style={{ color: r.atrasadas ? "#c86a1e" : undefined }}>{r.atrasadas || "—"}</td>
                    <td className="r">{r.ganhos || "—"}</td>
                    <td className="r">{r.perdidos || "—"}</td>
                    <td className="r">{r.conv == null ? "—" : `${fmtN(r.conv * 100, 0)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {visao === "lista" || funilSel === TODOS ? (
        <>
          {faixa.length > 0 && (
            <div className="faixa">
              {faixa.map(({ etapa, n, valor }) => (
                <button key={etapa.id} className={`faixa-et${etapaSel === etapa.id ? " on" : ""}${n === 0 ? " vazia" : ""}`}
                  onClick={() => setEtapaSel((v) => (v === etapa.id ? null : etapa.id))} title={`${etapa.name} · clique para filtrar`}>
                  <span className="faixa-nome">{etapa.name}</span>
                  <b>{n}</b>
                  <span className="faixa-val">{valor ? fmtR(valor) : "—"}</span>
                </button>
              ))}
            </div>
          )}

          <section className="card">
            <div className="hm-head">
              <h2 className="hm-title">{tabela.length} negócios
                {etapaSel && <> · <span className="per">{etapaPorId.get(etapaSel)?.name}</span> <button className="btn-ghost" onClick={() => setEtapaSel(null)}>limpar</button></>}
                <small style={{ color: "var(--muted)", fontSize: 12 }}> · {fmtR(tabela.reduce((s, d) => s + (d.value ?? 0), 0))}</small>
              </h2>
            </div>
            <div className="hm-wrap">
              <table className="acessos tabela-proj tabela-funil">
                <thead><tr>
                  {th("title", "Negócio")}
                  {funilSel === TODOS && th("funil", "Funil")}
                  {th("etapa_ordem", "Etapa")}
                  {th("value", "Valor", true)}
                  {th("regiao", "Região")}
                  <th>Tipo de projeto</th>
                  {status === "open" ? <>{th("na_etapa", "Na etapa", true)}{th("sem_att", "Últ. atualização", true)}{th("prox_atividade", "Próx. atividade")}</>
                    : <>{th("fechado", status === "won" ? "Ganho em" : status === "lost" ? "Perdido em" : "Fechado em", true)}<th>Status</th></>}
                </tr></thead>
                <tbody>
                  {tabela.map((d) => (
                    <tr key={d.id} className={`${parado(d) ? "parado" : ""}${ficha === d.id ? " aberto" : ""}`}>
                      <td><button className="link-negocio" onClick={() => abrirFicha(d.id)} title="Abrir a ficha">{d.title}</button>
                        <a href={`${PD_URL}${d.id}`} target="_blank" rel="noreferrer" className="link-pd" title="Abrir no Pipedrive">↗</a>
                        {d.org && <div className="sub">{d.org}</div>}</td>
                      {funilSel === TODOS && <td className="sub-cell">{d.funil}</td>}
                      <td>{d.etapa}</td>
                      <td className="r">{d.value ? fmtR(d.value) : <span className="muted">—</span>}</td>
                      <td>{d.regiao ?? <span className="muted">—</span>}</td>
                      <td className="sub-cell">{(d.tipo_projeto ?? []).join(", ") || <span className="muted">—</span>}</td>
                      {status === "open" ? <>
                        <td className="r">{d.na_etapa == null ? "—" : `${d.na_etapa} d`}</td>
                        <td className="r" style={{ color: parado(d) ? "#b8203a" : undefined }}>{d.sem_att == null ? "—" : d.sem_att === 0 ? "hoje" : `há ${d.sem_att} d`}</td>
                        <td>{ativ(d)}</td>
                      </> : <>
                        <td className="r">{d.fechado ? dataBR(d.fechado) : "—"}</td>
                        <td>{STATUS_LABEL[d.status] ?? d.status}</td>
                      </>}
                    </tr>
                  ))}
                  {tabela.length === 0 && <tr><td colSpan={9} className="muted" style={{ textAlign: "center", padding: 20 }}>Nenhum negócio com esses filtros.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <div className="kanban">
          {faixa.map(({ etapa }) => {
            const itens = linhas.filter((d) => d.stage_id === etapa.id).sort((a, b) => (b.update_time ?? "").localeCompare(a.update_time ?? ""));
            return (
              <section className="kb-col" key={etapa.id}>
                <header className="kb-head">
                  <div className="kb-nome" title={etapa.name}>{etapa.name}</div>
                  <div className="kb-tot">{itens.length} · {fmtR(itens.reduce((s, d) => s + (d.value ?? 0), 0))}</div>
                </header>
                <div className="kb-list">
                  {itens.length === 0 && <div className="kb-vazio">—</div>}
                  {itens.map((d) => (
                    <button type="button" key={d.id} onClick={() => abrirFicha(d.id)}
                      className={`kb-card${parado(d) ? " parado" : ""}${ficha === d.id ? " aberto" : ""}`} title="Abrir a ficha">
                      <div className="kb-titulo">{d.title}</div>
                      {d.org && <div className="kb-org">{d.org}</div>}
                      <div className="kb-linha">
                        <b>{d.value ? fmtR(d.value) : "sem valor"}</b>
                        {d.regiao && <span className="chip">{d.regiao}</span>}
                      </div>
                      <div className="kb-meta">
                        {d.na_etapa != null && <span>{d.na_etapa} d na etapa</span>}
                        {parado(d) && <span className="kb-alerta">parado há {d.sem_att} d</span>}
                      </div>
                      <div className="kb-ativ">{ativ(d)}</div>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {criando && <NovoNegocio funis={funis} etapas={etapas} funilInicial={funilSel === TODOS ? null : funilSel}
        onClose={() => setCriando(false)} onCriado={(id) => { setCriando(false); setFicha(id); }} />}
      {ficha != null && <Ficha dealId={ficha} etapas={etapas} onClose={() => setFicha(null)} />}

      {chat && (
        <aside className="funil-chat" aria-label="Assistente">
          <div className="funil-chat-topo">
            <b>Assistente</b>
            <span>responde com os dados do Pipedrive, do DOit e do financeiro</span>
            <button className="btn-ghost" onClick={() => setChat(false)} aria-label="Fechar">✕</button>
          </div>
          <div className="funil-chat-corpo"><Chat sugestoes={SUGESTOES_FUNIL} compacto /></div>
        </aside>
      )}
    </>
  );
}
