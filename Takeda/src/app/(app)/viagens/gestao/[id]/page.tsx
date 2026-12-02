"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  baixarBlob, baixarCSV, brl, dataBR, extensao, lerValor, montarZip, nomeArquivo, periodo, resumo, STATUS, ITEM, PAGTO,
  type Categoria, type Despesa, type Participante, type Viagem,
} from "@/lib/viagens";
import { Limites, ListaDespesas, Visor, ehPdf, useCategorias, useUrls } from "../../componentes";
import { SeletorPessoas } from "../SeletorPessoas";
import "../../viagens.css";

type Part = Participante & { despesas: Despesa[] };

export default function ViagemGestao() {
  const { id } = useParams<{ id: string }>();
  const cats = useCategorias();
  const [viagem, setViagem] = useState<Viagem | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [ver, setVer] = useState<Despesa | null>(null);
  const [editarViagem, setEditarViagem] = useState(false);
  const [incluir, setIncluir] = useState(false);
  const [ocupado, setOcupado] = useState("");
  const todas = parts.flatMap((p) => p.despesas);
  const urls = useUrls(todas.map((d) => d.comprovante_path));

  const carregar = useCallback(async () => {
    const sb = createClient();
    const [v, p] = await Promise.all([
      sb.from("viagens").select("*").eq("id", id).maybeSingle(),
      sb.from("viagem_participantes").select("*, despesas:viagem_despesas(*)").eq("viagem_id", id).order("nome"),
    ]);
    if (v.error || !v.data) return setErro(v.error?.message ?? "Viagem não encontrada.");
    setViagem(v.data as Viagem);
    setParts(((p.data ?? []) as Part[]).map((x) => ({ ...x, despesas: [...x.despesas].sort((a, b) => a.data.localeCompare(b.data)) })));
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro && !viagem) return <div className="msg err">{erro}</div>;
  if (!viagem) return <p>Carregando…</p>;
  const nomeCat = (c: string) => cats.find((x) => x.codigo === c)?.nome ?? c;

  async function exec(fn: () => PromiseLike<{ error: { message: string } | null }>, ok?: string) {
    setErro(""); setMsg("");
    const { error } = await fn();
    if (error) setErro(error.message); else { if (ok) setMsg(ok); carregar(); }
  }
  const sb = () => createClient();
  const statusItem = (d: Despesa, status_item: Despesa["status_item"], motivo_recusa: string | null = null) =>
    exec(() => sb().from("viagem_despesas").update({ status_item, motivo_recusa }).eq("id", d.id));
  const recusar = (d: Despesa) => {
    const m = prompt("Motivo da recusa (a pessoa vai ver):", d.motivo_recusa ?? "");
    if (m === null) return;
    statusItem(d, "recusada", m.trim() || "Sem comprovante válido");
  };
  const mudarStatus = (p: Part, campos: Partial<Participante>, ok: string) =>
    exec(() => sb().from("viagem_participantes").update(campos).eq("id", p.id), ok);

  async function aprovarPendentes(p: Part) {
    const ids = p.despesas.filter((d) => d.status_item === "pendente").map((d) => d.id);
    if (ids.length) await exec(() => sb().from("viagem_despesas").update({ status_item: "aprovada", motivo_recusa: null }).in("id", ids));
  }
  async function aprovarPrestacao(p: Part) {
    const pend = p.despesas.filter((d) => d.status_item === "pendente").length;
    if (pend && !confirm(`Há ${pend} item(ns) pendente(s). Aprovar todos e fechar a prestação?`)) return;
    if (pend) await aprovarPendentes(p);
    const { data: { user } } = await sb().auth.getUser();
    const obs = prompt("Observação para a pessoa (opcional):", p.obs_financeiro ?? "") ?? p.obs_financeiro;
    mudarStatus(p, { status: "aprovada", conferido_por: user?.id, conferido_em: new Date().toISOString(), obs_financeiro: obs || null } as Partial<Participante>, `Prestação de ${p.nome} aprovada.`);
  }
  function devolver(p: Part) {
    const obs = prompt("O que a pessoa precisa ajustar?", p.obs_financeiro ?? "");
    if (obs === null) return;
    mudarStatus(p, { status: "devolvida", obs_financeiro: obs.trim() || null }, `Devolvida para ${p.nome}.`);
  }
  function acertar(p: Part) {
    const r = resumo(p.despesas, p.adiantamento, cats);
    const txt = r.saldo > 0 ? `a empresa pagou ${brl(r.saldo)} a ${p.nome}` : r.saldo < 0 ? `${p.nome} devolveu ${brl(-r.saldo)}` : "não há saldo";
    if (!confirm(`Confirmar acerto: ${txt}?`)) return;
    mudarStatus(p, { status: "acertada", acertado_em: new Date().toISOString() }, "Acerto registrado.");
  }
  function mudarAdiantamento(p: Part) {
    const t = prompt(`Adiantamento de ${p.nome} (R$):`, String(p.adiantamento).replace(".", ","));
    if (t === null) return;
    const v = t.trim() ? lerValor(t) : 0;
    if (!(v >= 0)) return setErro("Valor inválido.");
    mudarStatus(p, { adiantamento: v }, "Adiantamento atualizado.");
  }
  function remover(p: Part) {
    if (p.despesas.length) return setErro(`${p.nome} já lançou despesas; não dá para remover.`);
    if (!confirm(`Tirar ${p.nome} desta viagem?`)) return;
    exec(() => sb().from("viagem_participantes").delete().eq("id", p.id), "Pessoa removida da viagem.");
  }

  // ---------- exportações ----------
  function exportarPlanilha() {
    const v = viagem!;
    const L: (string | number | null)[][] = [
      ["Viagem", v.titulo], ["Destino", v.destino], ["Período", periodo(v)], ["Projeto", v.projeto_nome], [],
      ["Pessoa", "Data", "Categoria", "Descrição", "Valor", "Quem pagou", "Situação", "Motivo recusa", "Comprovante"],
    ];
    parts.forEach((p) => p.despesas.forEach((d) => L.push([
      p.nome, dataBR(d.data), nomeCat(d.categoria), d.descricao, Number(d.valor), PAGTO[d.forma_pagamento].replace("Pago por mim", "Próprio bolso"),
      ITEM[d.status_item].t, d.motivo_recusa, d.comprovante_path ? arquivoNota(p, d) : "sem nota",
    ])));
    L.push([], ["Resumo por pessoa"], ["Pessoa", "Situação", "Total gasto", "Próprio bolso", "Cartão empresa", "Adiantamento", "Empresa paga à pessoa", "Pessoa devolve", "Acima do limite"]);
    parts.forEach((p) => {
      const r = resumo(p.despesas, p.adiantamento, cats);
      L.push([p.nome, STATUS[p.status].t, r.total, r.proprio, r.cartao, Number(p.adiantamento), r.saldo > 0 ? r.saldo : 0, r.saldo < 0 ? -r.saldo : 0, r.excesso]);
    });
    baixarCSV(`${nomeArquivo(v.titulo)}.csv`, L);
  }
  function arquivoNota(p: Part, d: Despesa) {
    const ext = d.comprovante_path?.split(".").pop() ?? "jpg";
    return nomeArquivo(`${d.data}_${nomeCat(d.categoria)}_R$${Number(d.valor).toFixed(2).replace(".", ",")}_${(p.nome ?? "").split(" ")[0]}_${d.id.slice(0, 4)}`) + "." + ext;
  }
  async function baixarComprovantes() {
    const lista = parts.flatMap((p) => p.despesas.filter((d) => d.comprovante_path).map((d) => ({ p, d })));
    if (!lista.length) return setErro("Nenhum comprovante anexado ainda.");
    setOcupado(`Baixando 0 de ${lista.length}…`); setErro("");
    const arqs: { nome: string; dados: Blob }[] = [];
    let i = 0;
    for (const { p, d } of lista) {
      const { data, error } = await sb().storage.from("comprovantes").download(d.comprovante_path!);
      setOcupado(`Baixando ${++i} de ${lista.length}…`);
      if (error || !data) continue;
      const nome = arquivoNota(p, d).replace(/\.[^.]+$/, "." + extensao(data, d.comprovante_path!));
      arqs.push({ nome: `${nomeArquivo(p.nome ?? "pessoa")}/${nome}`, dados: data });
    }
    const zip = await montarZip(arqs);
    baixarBlob(`comprovantes-${nomeArquivo(viagem!.titulo)}.zip`, zip);
    setOcupado("");
    if (arqs.length < lista.length) setErro(`${lista.length - arqs.length} comprovante(s) não puderam ser baixados.`);
  }

  const conferidas = parts.filter((p) => p.status === "enviada").length;

  return (
    <>
      <Link href="/viagens/gestao" className="vg-voltar">← Gestão de viagens</Link>
      <div className="topbar" style={{ marginTop: 6 }}>
        <div>
          <p className="page-kicker">{[viagem.destino, periodo(viagem), viagem.projeto_nome].filter(Boolean).join(" · ")}{viagem.arquivada ? " · ARQUIVADA" : ""}</p>
          <h1 className="page-title">{viagem.titulo}</h1>
          {viagem.motivo && <p className="vg-sub" style={{ margin: "4px 0 0" }}>{viagem.motivo}</p>}
        </div>
        <div className="vg-acoes">
          <button className="vg-btn" onClick={exportarPlanilha}>Exportar planilha</button>
          <button className="vg-btn" onClick={baixarComprovantes} disabled={!!ocupado}>{ocupado || "Baixar comprovantes (.zip)"}</button>
          <button className="vg-btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>
      <div className="vg-acoes" style={{ marginBottom: 14 }}>
        <button className="vg-btn" onClick={() => setIncluir((x) => !x)}>+ Incluir pessoas</button>
        <button className="vg-btn" onClick={() => setEditarViagem(true)}>Editar dados da viagem</button>
        <button className="vg-btn" onClick={() => exec(() => sb().from("viagens").update({ arquivada: !viagem.arquivada }).eq("id", viagem.id), viagem.arquivada ? "Viagem reativada." : "Viagem arquivada.")}>
          {viagem.arquivada ? "Reativar" : "Arquivar"}
        </button>
      </div>
      {erro && <div className="msg err" style={{ marginTop: 0, marginBottom: 12 }}>{erro}</div>}
      {msg && <div className="msg ok" style={{ marginTop: 0, marginBottom: 12 }}>{msg}</div>}
      {conferidas > 0 && <div className="vg-aviso amarelo"><b>{conferidas} prestação(ões) enviada(s) aguardando sua conferência.</b></div>}

      {incluir && <IncluirPessoas viagemId={viagem.id} jaEstao={parts.map((p) => p.user_id)} onFeito={() => { setIncluir(false); carregar(); }} />}
      {editarViagem && <EditarViagem v={viagem} onClose={() => setEditarViagem(false)} onSalvo={() => { setEditarViagem(false); carregar(); }} />}

      {!parts.length && <div className="card empty">Ninguém nesta viagem ainda. Use “Incluir pessoas”.</div>}
      {parts.map((p) => {
        const st = STATUS[p.status];
        const r = resumo(p.despesas, p.adiantamento, cats);
        const pend = p.despesas.filter((d) => d.status_item === "pendente").length;
        const semNota = p.despesas.filter((d) => !d.comprovante_path).length;
        const podeConferir = p.status === "enviada" || p.status === "devolvida" || p.status === "aberta";
        return (
          <section key={p.id} className="card vg-part">
            <div className="vg-part-head">
              <div>
                <h3>{p.nome}</h3>
                <div className="vg-sub">
                  <span className="badge" style={{ color: st.c, background: st.bg }}>{st.t}</span>
                  {p.enviado_em && <> · enviada {new Date(p.enviado_em).toLocaleDateString("pt-BR")}</>}
                  {p.acertado_em && <> · acertada {new Date(p.acertado_em).toLocaleDateString("pt-BR")}</>}
                </div>
              </div>
              <div className="vg-acoes">
                {p.status === "enviada" && <button className="vg-btn verde" onClick={() => aprovarPrestacao(p)}>Aprovar prestação</button>}
                {p.status === "enviada" && pend > 0 && <button className="vg-btn" onClick={() => aprovarPendentes(p)}>Aprovar {pend} pendente(s)</button>}
                {(p.status === "enviada" || p.status === "aprovada") && <button className="vg-btn perigo" onClick={() => devolver(p)}>Devolver para ajuste</button>}
                {p.status === "aprovada" && <button className="vg-btn verde" onClick={() => acertar(p)}>Marcar como acertado</button>}
                {p.status === "acertada" && <button className="vg-btn" onClick={() => mudarStatus(p, { status: "aprovada", acertado_em: null }, "Acerto desfeito.")}>Desfazer acerto</button>}
              </div>
            </div>

            <div className="vg-resumo">
              <div className="card" style={{ background: "#fafafa" }}><div className="l">Total gasto</div><div className="v">{brl(r.total)}</div><div className="s">{p.despesas.length} itens{semNota ? ` · ${semNota} sem nota` : ""}</div></div>
              <div className="card" style={{ background: "#fafafa" }}><div className="l">Próprio bolso</div><div className="v">{brl(r.proprio)}</div><div className="s">Cartão empresa {brl(r.cartao)}</div></div>
              <div className="card" style={{ background: "#fafafa" }}><div className="l">Adiantamento</div><div className="v">{brl(Number(p.adiantamento))}</div>
                <div className="s">{p.status !== "acertada" && <button className="link-btn" style={{ margin: 0, display: "inline" }} onClick={() => mudarAdiantamento(p)}>alterar</button>}</div></div>
              <div className="card" style={{ background: "#fafafa" }}><div className="l">{r.saldo > 0 ? "Empresa paga" : r.saldo < 0 ? "Pessoa devolve" : "Saldo"}</div>
                <div className={`v ${r.saldo > 0 ? "pos" : r.saldo < 0 ? "neg" : ""}`}>{brl(Math.abs(r.saldo))}</div><div className="s">{r.excesso > 0 ? `${brl(r.excesso)} acima do limite` : "dentro dos limites"}</div></div>
            </div>
            <Limites despesas={p.despesas} cats={cats} />

            <ListaDespesas despesas={p.despesas} cats={cats} urls={urls} onVer={setVer}
              acoes={podeConferir ? (d) => (<>
                {d.status_item !== "aprovada" && <button className="ok" onClick={() => statusItem(d, "aprovada")}>Aprovar</button>}
                {d.status_item !== "recusada" && <button className="no" onClick={() => recusar(d)}>Recusar</button>}
                {d.status_item !== "pendente" && <button onClick={() => statusItem(d, "pendente")}>Voltar a pendente</button>}
              </>) : undefined} />

            {p.obs_financeiro && <div className="vg-aviso azul" style={{ marginTop: 10, marginBottom: 0 }}>Observação enviada: {p.obs_financeiro}</div>}
            {!p.despesas.length && <div className="vg-acoes" style={{ marginTop: 8 }}><button className="vg-btn perigo" onClick={() => remover(p)}>Tirar da viagem</button></div>}
          </section>
        );
      })}

      {ver?.comprovante_path && urls[ver.comprovante_path] && (
        <Visor url={urls[ver.comprovante_path]} pdf={ehPdf(ver.comprovante_path)}
          titulo={`${parts.find((p) => p.id === ver.participante_id)?.nome ?? ""} · ${dataBR(ver.data)} · ${nomeCat(ver.categoria)} · ${brl(Number(ver.valor))}`}
          onClose={() => setVer(null)} />
      )}

      <Relatorio viagem={viagem} parts={parts} cats={cats} urls={urls} />
    </>
  );
}

function IncluirPessoas({ viagemId, jaEstao, onFeito }: { viagemId: string; jaEstao: string[]; onFeito: () => void }) {
  const [escolhidas, setEscolhidas] = useState<Record<string, string>>({});
  const [erro, setErro] = useState("");
  async function salvar() {
    const linhas = Object.entries(escolhidas).map(([user_id, a]) => ({ viagem_id: viagemId, user_id, adiantamento: a.trim() ? lerValor(a) : 0 }));
    if (!linhas.length) return onFeito();
    if (linhas.some((l) => !(l.adiantamento >= 0))) return setErro("Confira os valores de adiantamento.");
    const { error } = await createClient().from("viagem_participantes").insert(linhas);
    if (error) setErro(error.message); else onFeito();
  }
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-t">Incluir pessoas nesta viagem</div>
      <SeletorPessoas escolhidas={escolhidas} setEscolhidas={setEscolhidas} excluir={jaEstao} />
      {erro && <div className="msg err">{erro}</div>}
      <div className="vg-acoes" style={{ marginTop: 10 }}>
        <button className="vg-btn prim" onClick={salvar}>Incluir {Object.keys(escolhidas).length || ""}</button>
        <button className="vg-btn" onClick={onFeito}>Cancelar</button>
      </div>
    </div>
  );
}

function EditarViagem({ v, onClose, onSalvo }: { v: Viagem; onClose: () => void; onSalvo: () => void }) {
  const [f, setF] = useState({ titulo: v.titulo, destino: v.destino ?? "", data_ida: v.data_ida ?? "", data_volta: v.data_volta ?? "", motivo: v.motivo ?? "", projeto_nome: v.projeto_nome ?? "" });
  const [erro, setErro] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (f.data_ida && f.data_volta && f.data_volta < f.data_ida) return setErro("A volta é antes da ida.");
    const { error } = await createClient().from("viagens").update({
      titulo: f.titulo.trim(), destino: f.destino.trim() || null, data_ida: f.data_ida || null, data_volta: f.data_volta || null,
      motivo: f.motivo.trim() || null, projeto_nome: f.projeto_nome.trim() || null,
    }).eq("id", v.id);
    if (error) setErro(error.message); else onSalvo();
  }
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h3 style={{ marginBottom: 14 }}>Editar viagem</h3>
        <form className="vg-form" onSubmit={salvar}>
          <div className="full"><label>Título</label><input required value={f.titulo} onChange={set("titulo")} /></div>
          <div><label>Destino</label><input value={f.destino} onChange={set("destino")} /></div>
          <div><label>Projeto (opcional)</label><input value={f.projeto_nome} onChange={set("projeto_nome")} /></div>
          <div><label>Ida</label><input type="date" value={f.data_ida} onChange={set("data_ida")} /></div>
          <div><label>Volta</label><input type="date" value={f.data_volta} onChange={set("data_volta")} /></div>
          <div className="full"><label>Motivo / observações</label><textarea value={f.motivo} onChange={set("motivo")} /></div>
          {erro && <div className="full msg err" style={{ marginTop: 0 }}>{erro}</div>}
          <div className="full vg-acoes"><button className="vg-btn prim">Salvar</button><button type="button" className="vg-btn" onClick={onClose}>Cancelar</button></div>
        </form>
      </div>
    </div>
  );
}

/** Versão para impressão / PDF: tabela + fotos das notas. Só aparece ao imprimir. */
function Relatorio({ viagem, parts, cats, urls }: { viagem: Viagem; parts: Part[]; cats: Categoria[]; urls: Record<string, string> }) {
  const nomeCat = (c: string) => cats.find((x) => x.codigo === c)?.nome ?? c;
  return (
    <div className="vg-relatorio">
      <h1>Prestação de contas · {viagem.titulo}</h1>
      <div>{[viagem.destino, periodo(viagem), viagem.projeto_nome].filter(Boolean).join(" · ")}</div>
      <div style={{ fontSize: "9pt", color: "#555" }}>Gerado em {new Date().toLocaleString("pt-BR")}</div>
      <h2>Resumo</h2>
      <table>
        <thead><tr><th>Pessoa</th><th>Situação</th><th>Total</th><th>Próprio bolso</th><th>Cartão empresa</th><th>Adiantamento</th><th>Saldo</th></tr></thead>
        <tbody>
          {parts.map((p) => {
            const r = resumo(p.despesas, p.adiantamento, cats);
            return (
              <tr key={p.id}><td>{p.nome}</td><td>{STATUS[p.status].t}</td><td className="n">{brl(r.total)}</td><td className="n">{brl(r.proprio)}</td>
                <td className="n">{brl(r.cartao)}</td><td className="n">{brl(Number(p.adiantamento))}</td>
                <td className="n">{r.saldo > 0 ? `empresa paga ${brl(r.saldo)}` : r.saldo < 0 ? `devolve ${brl(-r.saldo)}` : "—"}</td></tr>
            );
          })}
        </tbody>
      </table>
      {parts.map((p) => (
        <div key={p.id} className="pessoa">
          <h2>{p.nome}</h2>
          <table>
            <thead><tr><th>Data</th><th>Categoria</th><th>Descrição</th><th>Quem pagou</th><th>Situação</th><th>Valor</th></tr></thead>
            <tbody>
              {p.despesas.map((d) => (
                <tr key={d.id}><td>{dataBR(d.data)}</td><td>{nomeCat(d.categoria)}</td><td>{d.descricao ?? ""}{d.motivo_recusa ? ` (recusa: ${d.motivo_recusa})` : ""}</td>
                  <td>{d.forma_pagamento === "proprio" ? "Próprio bolso" : "Cartão empresa"}</td><td>{ITEM[d.status_item].t}</td><td className="n">{brl(Number(d.valor))}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="notas">
            {p.despesas.filter((d) => d.comprovante_path && !ehPdf(d.comprovante_path) && urls[d.comprovante_path]).map((d) => (
              <figure key={d.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urls[d.comprovante_path!]} alt="" />
                <figcaption>{dataBR(d.data)} · {nomeCat(d.categoria)} · {brl(Number(d.valor))}</figcaption>
              </figure>
            ))}
          </div>
          {p.despesas.some((d) => ehPdf(d.comprovante_path)) && <div style={{ fontSize: "9pt" }}>Comprovantes em PDF não aparecem aqui; estão no .zip.</div>}
        </div>
      ))}
    </div>
  );
}
