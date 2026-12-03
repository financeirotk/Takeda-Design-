"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Grafico as G } from "@/lib/assistente/ferramentas";
import { Grafico } from "./Grafico";

type Item = { papel: "usuario" | "assistente"; texto: string; graficos?: G[]; erro?: boolean };
type Registro = { id: number; quando: string; pergunta: string; resposta: string | null; graficos: G[] | null; conversa: string | null; erro: string | null };
type Conversa = { id: string; inicio: string; fim: string; titulo: string; registros: Registro[] };

const novoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "00000000-0000-4000-8000-" + String(Date.now()).padStart(12, "0").slice(-12));
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Perguntas das últimas 24 h desta pessoa, agrupadas por conversa (mais recente primeiro). */
async function carregarHistorico(): Promise<Conversa[]> {
  const sb = createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return [];
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data } = await sb.from("assistente_log").select("id,quando,pergunta,resposta,graficos,conversa,erro")
    .eq("user_id", user.id).gte("quando", desde).order("quando", { ascending: true }).limit(200);
  const grupos = new Map<string, Registro[]>();
  for (const r of (data ?? []) as Registro[]) {
    const k = r.conversa ?? `avulsa-${r.id}`;
    grupos.set(k, [...(grupos.get(k) ?? []), r]);
  }
  return [...grupos.entries()].map(([id, registros]) => ({
    id, registros, inicio: registros[0].quando, fim: registros[registros.length - 1].quando, titulo: registros[0].pergunta,
  })).sort((a, b) => b.fim.localeCompare(a.fim));
}

const SUGESTOES = [
  "Quanto temos em aberto no funil, por funil?",
  "Quantas horas o 2125 já gastou, por etapa?",
  "Faz um gráfico das horas por coordenador nos últimos 3 meses",
  "Quantos projetos ativos cada coordenador tem?",
  "Quanto foi recebido por mês em 2026?",
];

// Markdown simples e seguro: parágrafos, listas com "- ", **negrito** e tabelas "| a | b |".
function Texto({ t }: { t: string }) {
  const negrito = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  const blocos: React.ReactNode[] = [];
  let lista: string[] = [];
  let tabela: string[][] = [];
  const celulas = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const numero = (c: string) => /^[-−]?\s*(R\$\s*)?[\d.,]+\s*(%|h|d)?$/.test(c);
  const fecharLista = () => { if (lista.length) { blocos.push(<ul key={blocos.length}>{lista.map((l, i) => <li key={i}>{negrito(l)}</li>)}</ul>); lista = []; } };
  const fecharTabela = () => {
    if (!tabela.length) return;
    const [cab, ...linhas] = tabela;
    blocos.push(
      <div className="as-tab-wrap" key={blocos.length}>
        <table className="as-tab">
          <thead><tr>{cab.map((c, i) => <th key={i}>{negrito(c)}</th>)}</tr></thead>
          <tbody>{linhas.map((l, i) => <tr key={i}>{l.map((c, j) => <td key={j} className={numero(c) ? "n" : undefined}>{negrito(c)}</td>)}</tr>)}</tbody>
        </table>
      </div>,
    );
    tabela = [];
  };
  const linhasTxt = t.split("\n");
  linhasTxt.forEach((linha, idx) => {
    const l = linha.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(l)) {
      fecharLista();
      if (!/^\s*\|?\s*:?-{2,}/.test(l)) tabela.push(celulas(l)); // ignora a linha |---|---|
      return;
    }
    // linha em branco no meio da tabela: continua a mesma tabela
    if (!l.trim() && tabela.length && /^\s*\|/.test(linhasTxt.slice(idx + 1).find((x) => x.trim()) ?? "")) return;
    fecharTabela();
    if (/^\s*[-•*]\s+/.test(l)) { lista.push(l.replace(/^\s*[-•*]\s+/, "")); return; }
    fecharLista();
    if (!l.trim()) return;
    const tit = l.match(/^#{1,4}\s+(.*)/);
    blocos.push(tit ? <p key={blocos.length}><b>{tit[1]}</b></p> : <p key={blocos.length}>{negrito(l)}</p>);
  });
  fecharTabela();
  fecharLista();
  return <>{blocos}</>;
}

export function Chat({ sugestoes = SUGESTOES, compacto = false }: { sugestoes?: string[]; compacto?: boolean } = {}) {
  const [itens, setItens] = useState<Item[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [conversa, setConversa] = useState<string>(() => novoId());
  const [historico, setHistorico] = useState<Conversa[] | null>(null); // null = painel fechado
  const fim = useRef<HTMLDivElement>(null);

  async function abrirHistorico() {
    if (historico) return setHistorico(null);
    setHistorico([]);
    setHistorico(await carregarHistorico());
  }
  function retomar(c: Conversa) {
    const its: Item[] = [];
    for (const r of c.registros) {
      its.push({ papel: "usuario", texto: r.pergunta });
      its.push(r.erro ? { papel: "assistente", texto: "O assistente não conseguiu responder esta.", erro: true }
        : { papel: "assistente", texto: r.resposta ?? "", graficos: r.graficos ?? [] });
    }
    setItens(its);
    setConversa(c.id.startsWith("avulsa-") ? novoId() : c.id);
    setHistorico(null);
  }
  function novaConversa() { setItens([]); setConversa(novoId()); setHistorico(null); }
  useEffect(() => { fim.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [itens, pensando]);

  async function enviar(p?: string) {
    const pergunta = (p ?? texto).trim();
    if (!pergunta || pensando) return;
    const novos: Item[] = [...itens, { papel: "usuario", texto: pergunta }];
    setItens(novos); setTexto(""); setPensando(true);
    try {
      const r = await fetch("/api/assistente", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversa, mensagens: novos.filter((i) => !i.erro).map(({ papel, texto }) => ({ papel, texto })) }),
      });
      const j = await r.json().catch(() => ({ erro: "Resposta inválida do servidor." }));
      if (!r.ok || j.erro) setItens((x) => [...x, { papel: "assistente", texto: j.erro ?? "Erro ao responder.", erro: true }]);
      else setItens((x) => [...x, { papel: "assistente", texto: j.texto ?? "", graficos: j.graficos ?? [] }]);
    } catch {
      setItens((x) => [...x, { papel: "assistente", texto: "Sem conexão com o servidor. Tente de novo.", erro: true }]);
    } finally { setPensando(false); }
  }

  return (
    <div className={`as${compacto ? " as-compacto" : ""}`}>
      <div className="as-barra">
        <button type="button" className={`as-mini${historico ? " on" : ""}`} onClick={abrirHistorico} aria-expanded={!!historico}>Histórico de hoje</button>
        {itens.length > 0 && <button type="button" className="as-mini" onClick={novaConversa} disabled={pensando}>Nova conversa</button>}
      </div>
      {historico && (
        <div className="as-hist" role="region" aria-label="Histórico das últimas 24 horas">
          <p className="as-hist-tit">Suas perguntas das últimas 24 horas. Toque em uma conversa para reabrir e continuar.</p>
          {!historico.length ? <p className="as-hist-vazio">Nenhuma pergunta nas últimas 24 horas.</p> : (
            <ul>{historico.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => retomar(c)}>
                  <span className="t">{c.titulo}</span>
                  <span className="d">{hora(c.inicio)}{c.registros.length > 1 ? ` · ${c.registros.length} perguntas` : ""}{c.id === conversa ? " · aberta agora" : ""}</span>
                </button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
      <div className="as-conversa" aria-live="polite" style={historico ? { display: "none" } : undefined}>
        {!itens.length && (
          <div className="as-vazio">
            <p>Pergunte sobre projetos, horas, carteira, recebimentos e cobranças. Peça gráficos quando quiser.</p>
            <div className="as-sug">{sugestoes.map((s) => <button key={s} onClick={() => enviar(s)}>{s}</button>)}</div>
          </div>
        )}
        {itens.map((it, i) => (
          <div key={i} className={`as-msg ${it.papel}${it.erro ? " erro" : ""}`}>
            {it.papel === "assistente" && it.graficos?.map((g, k) => <Grafico key={k} g={g} />)}
            {it.texto && <div className="as-txt"><Texto t={it.texto} /></div>}
          </div>
        ))}
        {pensando && <div className="as-msg assistente"><div className="as-txt as-pensando">Consultando os dados<span>.</span><span>.</span><span>.</span></div></div>}
        <div ref={fim} />
      </div>
      <form className="as-form" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
        <label className="as-sr" htmlFor="as-pergunta">Pergunta</label>
        <textarea id="as-pergunta" rows={2} value={texto} placeholder="Ex.: horas do 2125 por pessoa em novembro, em gráfico"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }} />
        <button className="as-enviar" disabled={pensando || !texto.trim()}>Enviar</button>
      </form>
      <p className="as-aviso">As respostas usam os dados da intranet com algumas horas de atraso em relação ao DOit. Confira números importantes antes de decidir.</p>
    </div>
  );
}
