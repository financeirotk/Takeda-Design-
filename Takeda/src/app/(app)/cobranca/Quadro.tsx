"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { baixarCSV, brl, dataBR, lerValor } from "@/lib/viagens";

type Coluna = "sugestao" | "liberado" | "confirmado" | "solicitado" | "emitido" | "recebido" | "descartado";
type Origem = "entrega" | "parcela" | "aditivo" | "outro";
type Cartao = {
  id: string; origem: Origem; coluna: Coluna; chave_doit: string | null;
  projeto_id: number | null; projeto_nome: string | null; etapa: string | null; coordenador: string | null;
  titulo: string; descricao: string | null; origem_detalhe: string | null; data_origem: string | null;
  valor: number | null; valor_doit: number | null; pct: string | null; vencimento: string | null;
  obs_projeto: string | null; comentario: string | null; nf_numero: string | null; nf_data: string | null;
  motivo_descarte: string | null; criado_por_nome: string | null; criado_em: string; movido_em: string;
};
type Hist = { id: number; quando: string; quem_nome: string | null; acao: string; detalhe: string | null };
type Projeto = { id: number; nome: string; coordenador: string | null; status: string | null; etapas: string[] };

const FLUXO: Coluna[] = ["sugestao", "liberado", "confirmado", "solicitado", "emitido"];
const NOME: Record<Coluna, string> = {
  sugestao: "Sugestões do DOit", liberado: "Liberado", confirmado: "Confirmado", solicitado: "Solicitado",
  emitido: "Emitido", recebido: "Recebido", descartado: "Descartado",
};
const DOT: Record<Coluna, string> = {
  sugestao: "#8a8a8a", liberado: "#2f5d8a", confirmado: "#4a9a95", solicitado: "#e8823a", emitido: "#2e7d4f", recebido: "#55606b", descartado: "#a3341f",
};
const ORIGEM: Record<Origem, { t: string; bg: string; c: string }> = {
  entrega: { t: "Entrega", bg: "#e3edf7", c: "#1f3f63" },
  parcela: { t: "Parcela", bg: "#dff0ee", c: "#1e5f5a" },
  aditivo: { t: "Aditivo", bg: "#fdebd9", c: "#7d420e" },
  outro: { t: "Outro", bg: "#eef1f4", c: "#55606b" },
};
const codigo = (p: string | null) => (p?.match(/^\s*(\d{3,5})/)?.[1] ?? "—");
const projetoCurto = (p: string | null) => (p ?? "").replace(/^\s*\d{3,5}\s*-\s*(\d{4}\s*-\s*)?/, "").trim() || "—";
const dias = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const diasTxt = (iso: string) => { const d = dias(iso); return d === 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${d} dias`; };
const iniciais = (n: string | null) => (n ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "–";
const valorParaCampo = (v: number | null) => (v == null ? "" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export function Quadro() {
  const [cartoes, setCartoes] = useState<Cartao[] | null>(null);
  const [contratos, setContratos] = useState<Record<number, string>>({});
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [origem, setOrigem] = useState<"todas" | Origem>("todas");
  const [coord, setCoord] = useState("");
  const [busca, setBusca] = useState("");
  const [encerrados, setEncerrados] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [nova, setNova] = useState(false);
  const [atualizado, setAtualizado] = useState<Date | null>(null);

  const carregar = useCallback(async () => {
    const sb = createClient();
    const [c, k] = await Promise.all([
      sb.from("cobranca_cartoes").select("*").order("movido_em", { ascending: false }),
      sb.from("cobranca_contratos").select("projeto_id,link"),
    ]);
    if (c.error) return setErro(c.error.message);
    setCartoes((c.data ?? []) as Cartao[]);
    setContratos(Object.fromEntries((k.data ?? []).map((x) => [x.projeto_id, x.link])));
    setAtualizado(new Date());
  }, []);
  useEffect(() => { carregar(); const t = setInterval(carregar, 60_000); return () => clearInterval(t); }, [carregar]);

  const coords = useMemo(() => [...new Set((cartoes ?? []).map((c) => c.coordenador).filter(Boolean) as string[])].sort(), [cartoes]);
  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return (cartoes ?? []).filter((c) =>
      (origem === "todas" || c.origem === origem) &&
      (!coord || c.coordenador === coord) &&
      (!b || [c.titulo, c.projeto_nome, c.descricao, c.nf_numero].some((x) => x?.toLowerCase().includes(b))));
  }, [cartoes, origem, coord, busca]);
  const colunas: Coluna[] = encerrados ? [...FLUXO, "recebido", "descartado"] : FLUXO;
  const atual = (cartoes ?? []).find((c) => c.id === sel) ?? null;

  function exportar() {
    const L: (string | number | null)[][] = [["Coluna", "Origem", "Projeto", "Etapa", "Coordenação", "Título", "Valor", "Valor no DOit", "% contrato", "Vencimento", "NF nº", "NF data", "Origem no DOit", "Comentário", "Motivo descarte", "Criado por", "Na coluna desde"]];
    filtrados.forEach((c) => L.push([NOME[c.coluna], ORIGEM[c.origem].t, c.projeto_nome, c.etapa, c.coordenador, c.titulo, c.valor, c.valor_doit, c.pct, dataBR(c.vencimento),
      c.nf_numero, dataBR(c.nf_data), c.origem_detalhe, c.comentario, c.motivo_descarte, c.criado_por_nome, dataBR(c.movido_em)]));
    baixarCSV(`quadro-cobranca-${new Date().toISOString().slice(0, 10)}.csv`, L);
  }

  return (
    <div className="cb">
      <div className="cb-teste" role="note">Ambiente de teste · o que for feito aqui não altera o DOit nem a intranet. Continue usando as tarefas do DOit normalmente.</div>
      <div className="topbar">
        <div>
          <p className="page-kicker">Financeiro</p>
          <h1 className="page-title">Quadro de Cobrança</h1>
          <p className="cb-sub">Entregas e parcelas chegam do DOit sozinhas{atualizado ? ` · atualizado às ${atualizado.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}</p>
        </div>
        <div className="cb-acoes">
          <button className="cb-btn" onClick={carregar}>Atualizar</button>
          <button className="cb-btn" onClick={exportar}>Exportar planilha</button>
          <button className="cb-btn prim" onClick={() => setNova(true)}>+ Nova cobrança</button>
        </div>
      </div>

      <div className="cb-filtros card">
        <label className="cb-busca">
          <span className="cb-sr">Buscar</span>
          <input type="search" placeholder="Buscar projeto, título ou nº da nota" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <label className="cb-campo">Coordenação
          <select value={coord} onChange={(e) => setCoord(e.target.value)}>
            <option value="">Todas</option>
            {coords.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <div className="cb-chips" role="group" aria-label="Origem">
          {(["todas", "entrega", "parcela", "aditivo"] as const).map((o) => (
            <button key={o} aria-pressed={origem === o} className={origem === o ? "on" : ""} onClick={() => setOrigem(o)}>{o === "todas" ? "Todas" : ORIGEM[o].t}</button>
          ))}
        </div>
        <label className="cb-check"><input type="checkbox" checked={encerrados} onChange={(e) => setEncerrados(e.target.checked)} /> Mostrar recebidos e descartados</label>
      </div>
      {erro && <div className="msg err">{erro}</div>}
      {msg && <div className="msg ok">{msg}</div>}

      {!cartoes ? <p>Carregando…</p> : (
        <div className="cb-quadro-wrap">
          <div className="cb-quadro" style={{ gridTemplateColumns: `repeat(${colunas.length}, minmax(250px, 1fr))` }}>
            {colunas.map((col) => {
              const cs = filtrados.filter((c) => c.coluna === col);
              const soma = cs.reduce((s, c) => s + (c.valor ?? 0), 0);
              const sem = cs.filter((c) => c.valor == null).length;
              return (
                <section key={col} className={`cb-col ${col}`} aria-label={NOME[col]}>
                  <div className="cb-col-h">
                    <span className="dot" style={{ background: DOT[col] }} aria-hidden />
                    <h2>{NOME[col]}</h2>
                    <span className="qtd">{cs.length}</span>
                  </div>
                  <div className="cb-col-s">
                    {col === "sugestao" ? "Detectadas no DOit · aceite para entrar no quadro" : `${brl(soma)}${sem ? ` + ${sem} sem valor` : ""}`}
                  </div>
                  {cs.map((c) => (
                    <button key={c.id} className={`cb-card${col === "sugestao" ? " sug" : ""}${sel === c.id ? " sel" : ""}`} onClick={() => setSel(c.id)}>
                      <span className="l1">
                        <span className="badge" style={{ background: ORIGEM[c.origem].bg, color: ORIGEM[c.origem].c }}>{ORIGEM[c.origem].t}</span>
                        <span className="cod">{codigo(c.projeto_nome)}</span>
                        {c.obs_projeto && /financeiro/i.test(c.obs_projeto) && <span className="obs" title="O projeto tem recado para o financeiro">obs.</span>}
                      </span>
                      <span className="tit">{c.titulo}</span>
                      <span className="proj">{projetoCurto(c.projeto_nome)}</span>
                      <span className="quando">
                        {c.origem === "parcela" && c.vencimento ? `Vence ${dataBR(c.vencimento)}` : c.data_origem ? `${c.origem === "entrega" ? "Entrega" : "Desde"} ${dataBR(c.data_origem)}` : ""}
                      </span>
                      <span className="rod">
                        {c.valor != null ? <b>{brl(Number(c.valor))}</b>
                          : c.valor_doit != null ? <i>DOit: {brl(Number(c.valor_doit))}</i>
                          : <i>{col === "sugestao" ? "Valor a confirmar" : "Sem valor"}</i>}
                        <span className="dias">{diasTxt(c.movido_em)}<span className="av" aria-hidden>{iniciais(c.coordenador)}</span></span>
                      </span>
                    </button>
                  ))}
                  {!cs.length && <div className="cb-vazio">Nenhum cartão aqui</div>}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {atual && (
        <Detalhe key={atual.id + atual.movido_em} c={atual} contrato={atual.projeto_id ? contratos[atual.projeto_id] ?? "" : ""}
          onFechar={() => setSel(null)} onMudou={(t) => { setMsg(t); carregar(); }} />
      )}
      {nova && <NovaCobranca onFechar={() => setNova(false)} onCriada={(id) => { setNova(false); setMsg("Cobrança criada em Liberado."); carregar().then(() => setSel(id)); }} />}
    </div>
  );
}

function Detalhe({ c, contrato, onFechar, onMudou }: { c: Cartao; contrato: string; onFechar: () => void; onMudou: (msg: string) => void }) {
  const [valor, setValor] = useState(valorParaCampo(c.valor));
  const [pct, setPct] = useState(c.pct ?? "");
  const [venc, setVenc] = useState(c.vencimento ?? "");
  const [coment, setComent] = useState(c.comentario ?? "");
  const [nfNum, setNfNum] = useState(c.nf_numero ?? "");
  const [nfData, setNfData] = useState(c.nf_data ?? "");
  const [link, setLink] = useState(contrato);
  const [hist, setHist] = useState<Hist[]>([]);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [motivo, setMotivo] = useState("");

  useEffect(() => {
    createClient().from("cobranca_historico").select("id,quando,quem_nome,acao,detalhe").eq("cartao_id", c.id).order("quando", { ascending: false })
      .then(({ data }) => setHist((data ?? []) as Hist[]));
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [c.id, onFechar]);

  const i = FLUXO.indexOf(c.coluna);
  const noFluxo = i >= 0;
  const ant = noFluxo && i > 1 ? FLUXO[i - 1] : null;
  const prox = noFluxo && i < FLUXO.length - 1 ? FLUXO[i + 1] : null;
  const pedeNota = c.coluna === "solicitado" || c.coluna === "emitido" || c.coluna === "recebido";

  function campos() {
    const v = valor.trim() ? lerValor(valor) : null;
    if (v !== null && !(v > 0)) throw new Error("Valor inválido. Use o formato 12.345,67.");
    return { valor: v, pct: pct.trim() || null, vencimento: venc || null, comentario: coment.trim() || null, nf_numero: nfNum.trim() || null, nf_data: nfData || null };
  }
  async function salvarLink(sb: ReturnType<typeof createClient>) {
    const l = link.trim();
    if (!c.projeto_id || l === contrato) return;
    if (!l) return;
    if (!/^https?:\/\//i.test(l)) throw new Error("O link do contrato precisa começar com http:// ou https://");
    const { error } = await sb.from("cobranca_contratos").upsert({ projeto_id: c.projeto_id, link: l });
    if (error) throw new Error(error.message);
  }
  async function gravar(extra: Partial<Cartao>, ok: string) {
    setErro(""); setOcupado(true);
    try {
      const sb = createClient();
      await salvarLink(sb);
      const { error } = await sb.from("cobranca_cartoes").update({ ...campos(), ...extra }).eq("id", c.id);
      if (error) throw new Error(error.message);
      onMudou(ok);
      if (extra.coluna === "descartado") onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally { setOcupado(false); }
  }
  // atalho para preencher o valor com o do DOit (a pessoa confere)
  const usarDoit = () => setValor(valorParaCampo(c.valor_doit));

  return (
    <>
      <div className="cb-veu" onClick={onFechar} aria-hidden />
      <aside className="cb-painel" role="dialog" aria-label="Detalhe da cobrança">
        <div className="cb-painel-h">
          <div className="l1">
            <span className="badge" style={{ background: ORIGEM[c.origem].bg, color: ORIGEM[c.origem].c }}>{ORIGEM[c.origem].t}</span>
            <span className="col">{NOME[c.coluna]}</span>
            <button className="x" onClick={onFechar} aria-label="Fechar">✕</button>
          </div>
          <h2>{c.titulo}</h2>
          <div className="proj">{c.projeto_nome ?? "Sem projeto"}</div>
        </div>

        <div className="cb-painel-c">
          <dl className="cb-dl">
            <dt>Etapa</dt><dd>{c.etapa ?? "—"}</dd>
            <dt>Coordenação</dt><dd>{c.coordenador ?? "—"}</dd>
            <dt>Origem</dt><dd>{c.origem_detalhe ?? `Criado por ${c.criado_por_nome ?? "—"}`}</dd>
            {c.descricao && <><dt>Descrição</dt><dd>{c.descricao}</dd></>}
            {c.motivo_descarte && <><dt>Descartado</dt><dd>{c.motivo_descarte}</dd></>}
          </dl>

          {c.obs_projeto && (
            <div className="cb-obs">
              <b>Observação do projeto no DOit</b>
              <div>{c.obs_projeto}</div>
            </div>
          )}

          <div className="cb-grid2">
            <label className="cb-f">Valor a cobrar (R$)
              <input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
              {c.valor_doit != null && <span className="dica">No DOit: {brl(Number(c.valor_doit))} · <button type="button" className="cb-link" onClick={usarDoit}>usar este valor</button></span>}
            </label>
            <label className="cb-f">% do contrato
              <input placeholder="ex.: 20%" value={pct} onChange={(e) => setPct(e.target.value)} />
            </label>
            <label className="cb-f">Vencimento
              <input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} />
            </label>
            <label className="cb-f">Link do contrato
              <input placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} disabled={!c.projeto_id} />
              {c.projeto_id ? <span className="dica">Fica salvo no projeto para as próximas cobranças.</span> : null}
            </label>
          </div>
          {link && /^https?:\/\//i.test(link) && <a className="cb-link" href={link} target="_blank" rel="noreferrer">Abrir contrato ↗</a>}

          {pedeNota && (
            <div className="cb-nf">
              <b>Nota fiscal</b>
              <div className="cb-grid2">
                <label className="cb-f">Nº da nota<input value={nfNum} onChange={(e) => setNfNum(e.target.value)} /></label>
                <label className="cb-f">Data de emissão<input type="date" value={nfData} onChange={(e) => setNfData(e.target.value)} /></label>
              </div>
            </div>
          )}

          <label className="cb-f">Comentário
            <textarea rows={3} value={coment} onChange={(e) => setComent(e.target.value)} placeholder="Ex.: cliente pediu para faturar no CNPJ da SPE" />
          </label>

          <div>
            <b className="cb-hist-t">Histórico</b>
            <ol className="cb-hist">
              {hist.map((h) => (
                <li key={h.id}>
                  <span className="q">{new Date(h.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                  <span><b>{h.quem_nome ?? "—"}</b> · {h.acao}{h.detalhe ? `: ${h.detalhe}` : ""}</span>
                </li>
              ))}
              {!hist.length && <li className="vazio">Carregando…</li>}
            </ol>
          </div>
        </div>

        <div className="cb-painel-r">
          {erro && <div className="msg err" style={{ marginTop: 0, width: "100%" }}>{erro}</div>}
          {descartando ? (
            <>
              <input className="cb-motivo" autoFocus placeholder="Motivo do descarte (obrigatório)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              <button className="cb-btn perigo" disabled={ocupado} onClick={() => gravar({ coluna: "descartado", motivo_descarte: motivo.trim() }, "Cartão descartado (continua guardado).")}>Confirmar descarte</button>
              <button className="cb-btn" onClick={() => setDescartando(false)}>Cancelar</button>
            </>
          ) : (
            <>
              {c.coluna === "sugestao" && <button className="cb-btn prim grow" disabled={ocupado} onClick={() => gravar({ coluna: "liberado" }, "Cobrança aceita e liberada.")}>Aceitar e liberar cobrança</button>}
              {ant && <button className="cb-btn" disabled={ocupado} onClick={() => gravar({ coluna: ant }, `Voltou para ${NOME[ant]}.`)}>← {NOME[ant]}</button>}
              {prox && c.coluna !== "sugestao" && <button className="cb-btn prim grow" disabled={ocupado} onClick={() => gravar({ coluna: prox }, `Movido para ${NOME[prox]}.`)}>Mover para {NOME[prox]} →</button>}
              <button className="cb-btn" disabled={ocupado} onClick={() => gravar({}, "Alterações salvas.")}>Salvar</button>
              {c.coluna !== "descartado" && c.coluna !== "recebido" && <button className="cb-btn perigo" onClick={() => setDescartando(true)}>Descartar</button>}
              {c.coluna === "descartado" && <button className="cb-btn" disabled={ocupado} onClick={() => gravar({ coluna: "sugestao", motivo_descarte: null }, "Cartão reaberto em Sugestões.")}>Reabrir</button>}
              {c.coluna === "emitido" && <p className="cb-fim">Nota emitida. Parcelas do DOit vão para Recebido sozinhas quando o DOit registrar o pagamento.</p>}
            </>
          )}
        </div>
      </aside>
    </>
  );
}

function NovaCobranca({ onFechar, onCriada }: { onFechar: () => void; onCriada: (id: string) => void }) {
  const [projetos, setProjetos] = useState<Projeto[]>([]);
  const [tipo, setTipo] = useState<Origem>("aditivo");
  const [busca, setBusca] = useState("");
  const [projetoId, setProjetoId] = useState<number | null>(null);
  const [etapa, setEtapa] = useState("");
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [venc, setVenc] = useState("");
  const [coment, setComent] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    createClient().rpc("cobranca_projetos").then(({ data, error }) => { if (error) setErro(error.message); else setProjetos((data ?? []) as Projeto[]); });
  }, []);
  const lista = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return projetos.filter((p) => !b || p.nome.toLowerCase().includes(b)).slice(0, 60);
  }, [projetos, busca]);
  const proj = projetos.find((p) => p.id === projetoId) ?? null;

  async function criar(e: React.FormEvent) {
    e.preventDefault(); setErro("");
    if (!proj) return setErro("Escolha o projeto.");
    if (titulo.trim().length < 2) return setErro("Escreva um título para a cobrança.");
    const v = valor.trim() ? lerValor(valor) : null;
    if (v !== null && !(v > 0)) return setErro("Valor inválido. Use o formato 12.345,67.");
    setOcupado(true);
    const { data, error } = await createClient().from("cobranca_cartoes").insert({
      origem: tipo, coluna: "liberado", projeto_id: proj.id, projeto_nome: proj.nome, coordenador: proj.coordenador,
      etapa: etapa || null, titulo: titulo.trim(), valor: v, vencimento: venc || null, comentario: coment.trim() || null,
    }).select("id").single();
    setOcupado(false);
    if (error) return setErro(error.message);
    onCriada(data.id);
  }

  return (
    <div className="modal-back" onClick={onFechar}>
      <form className="modal cb-nova" onClick={(e) => e.stopPropagation()} onSubmit={criar}>
        <button type="button" className="close" onClick={onFechar} aria-label="Fechar">×</button>
        <h3>Nova cobrança</h3>
        <p className="cb-sub" style={{ marginTop: 0 }}>Para aditivos e cobranças que o DOit não sugere sozinho. Entra direto em Liberado.</p>
        <div className="cb-chips" role="group" aria-label="Tipo">
          {(["aditivo", "parcela", "entrega", "outro"] as Origem[]).map((t) => (
            <button type="button" key={t} aria-pressed={tipo === t} className={tipo === t ? "on" : ""} onClick={() => setTipo(t)}>{ORIGEM[t].t}</button>
          ))}
        </div>
        <label className="cb-f">Projeto
          <input placeholder="Buscar pelo número ou nome" value={busca} onChange={(e) => { setBusca(e.target.value); setProjetoId(null); }} />
        </label>
        <div className="cb-proj-lista" role="listbox" aria-label="Projetos">
          {lista.map((p) => (
            <button type="button" role="option" aria-selected={p.id === projetoId} key={p.id} className={p.id === projetoId ? "on" : ""}
              onClick={() => { setProjetoId(p.id); setBusca(p.nome); setEtapa(""); }}>
              {p.nome}<small>{[p.coordenador, p.status].filter(Boolean).join(" · ")}</small>
            </button>
          ))}
          {!lista.length && <span className="cb-sub">Nenhum projeto encontrado.</span>}
        </div>
        <div className="cb-grid2">
          <label className="cb-f">Etapa
            <select value={etapa} onChange={(e) => setEtapa(e.target.value)} disabled={!proj}>
              <option value="">—</option>
              {(proj?.etapas ?? []).map((et) => <option key={et}>{et}</option>)}
            </select>
          </label>
          <label className="cb-f">Coordenação<input value={proj?.coordenador ?? ""} readOnly placeholder="vem do projeto" /></label>
          <label className="cb-f">Valor a cobrar (R$)<input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} /></label>
          <label className="cb-f">Vencimento<input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} /></label>
        </div>
        <label className="cb-f">Título<input placeholder="Ex.: Aditivo de escopo – novo pavimento" value={titulo} onChange={(e) => setTitulo(e.target.value)} required /></label>
        <label className="cb-f">Comentário<textarea rows={2} value={coment} onChange={(e) => setComent(e.target.value)} /></label>
        {erro && <div className="msg err">{erro}</div>}
        <div className="cb-acoes" style={{ justifyContent: "flex-end", marginTop: 6 }}>
          <button type="button" className="cb-btn" onClick={onFechar}>Cancelar</button>
          <button className="cb-btn prim" disabled={ocupado}>{ocupado ? "Criando…" : "Criar cobrança"}</button>
        </div>
      </form>
    </div>
  );
}
