"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { periodo, resumo, STATUS, brl, type Despesa, type Participante, type Viagem } from "@/lib/viagens";
import { FormDespesa, Limites, ListaDespesas, ResumoCards, Visor, ehPdf, useCategorias, useUrls } from "../componentes";
import "../viagens.css";

export default function Prestacao() {
  const { id } = useParams<{ id: string }>();
  const cats = useCategorias();
  const [part, setPart] = useState<(Participante & { viagem: Viagem }) | null>(null);
  const [despesas, setDespesas] = useState<Despesa[]>([]);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [editando, setEditando] = useState<Despesa | null>(null);
  const [ver, setVer] = useState<Despesa | null>(null);
  const [novo, setNovo] = useState(false);
  const urls = useUrls(despesas.map((d) => d.comprovante_path));

  const carregar = useCallback(async () => {
    const sb = createClient();
    const [p, d] = await Promise.all([
      sb.from("viagem_participantes").select("*, viagem:viagens(*)").eq("id", id).maybeSingle(),
      sb.from("viagem_despesas").select("*").eq("participante_id", id).order("data").order("criado_em"),
    ]);
    if (p.error || !p.data) return setErro(p.error?.message ?? "Viagem não encontrada.");
    setPart(p.data as Participante & { viagem: Viagem });
    setDespesas((d.data ?? []) as Despesa[]);
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro) return <div className="msg err">{erro}</div>;
  if (!part) return <p>Carregando…</p>;

  const editavel = part.status === "aberta" || part.status === "devolvida";
  const st = STATUS[part.status];
  const r = resumo(despesas, part.adiantamento, cats);
  const semNota = despesas.filter((d) => !d.comprovante_path && d.status_item !== "recusada").length;
  const hoje = new Date().toISOString().slice(0, 10);
  const dataPadrao = part.viagem.data_ida && hoje < part.viagem.data_ida ? part.viagem.data_ida
    : part.viagem.data_volta && hoje > part.viagem.data_volta ? part.viagem.data_volta : hoje;

  async function apagar(d: Despesa) {
    if (!confirm("Apagar esta despesa?")) return;
    const sb = createClient();
    const { error } = await sb.from("viagem_despesas").delete().eq("id", d.id);
    if (error) return setErro(error.message);
    if (d.comprovante_path) await sb.storage.from("comprovantes").remove([d.comprovante_path]);
    carregar();
  }

  async function enviar() {
    const avisos = [
      semNota ? `${semNota} despesa(s) sem foto da nota.` : "",
      r.excesso > 0 ? `${brl(r.excesso)} acima dos limites.` : "",
    ].filter(Boolean).join(" ");
    if (!confirm(`Enviar a prestação para o financeiro conferir?${avisos ? "\n\nAtenção: " + avisos : ""}\n\nDepois de enviar, você só consegue alterar se o financeiro devolver.`)) return;
    const { error } = await createClient().rpc("viagem_enviar", { p_participante: part!.id });
    if (error) return setErro(error.message);
    setMsg("Prestação enviada. O financeiro vai conferir.");
    carregar();
  }

  return (
    <>
      <Link href="/viagens" className="vg-voltar">← Minhas viagens</Link>
      <div className="topbar" style={{ marginTop: 6 }}>
        <div>
          <p className="page-kicker">{[part.viagem.destino, periodo(part.viagem)].filter(Boolean).join(" · ")}</p>
          <h1 className="page-title">{part.viagem.titulo}</h1>
          {part.viagem.motivo && <p className="vg-sub" style={{ margin: "4px 0 0" }}>{part.viagem.motivo}</p>}
        </div>
        <span className="badge" style={{ color: st.c, background: st.bg, fontSize: 13, padding: "5px 12px" }}>{st.t}</span>
      </div>

      {part.status === "devolvida" && (
        <div className="vg-aviso vermelho"><b>O financeiro devolveu para ajuste.</b>{part.obs_financeiro ? ` ${part.obs_financeiro}` : ""} Corrija os itens marcados e envie de novo.</div>
      )}
      {part.status === "enviada" && <div className="vg-aviso amarelo">Enviada em {new Date(part.enviado_em!).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. O financeiro está conferindo.</div>}
      {part.status === "aprovada" && <div className="vg-aviso azul">Prestação aprovada.{part.obs_financeiro ? ` ${part.obs_financeiro}` : ""} Falta o acerto financeiro.</div>}
      {msg && <div className="msg ok" style={{ marginTop: 0, marginBottom: 12 }}>{msg}</div>}

      <ResumoCards despesas={despesas} adiantamento={part.adiantamento} cats={cats} />
      <Limites despesas={despesas} cats={cats} />

      {editavel && (
        <div className="card" style={{ marginBottom: 14 }}>
          {editando ? (
            <>
              <div className="card-t">Editar despesa</div>
              <FormDespesa key={editando.id} cats={cats} viagemId={part.viagem_id} userId={part.user_id} participanteId={part.id}
                dataPadrao={dataPadrao} editar={editando} onSalvo={() => { setEditando(null); carregar(); }} onCancelar={() => setEditando(null)} />
            </>
          ) : novo || !despesas.length ? (
            <>
              <div className="card-t">Nova despesa</div>
              <FormDespesa cats={cats} viagemId={part.viagem_id} userId={part.user_id} participanteId={part.id}
                dataPadrao={dataPadrao} onSalvo={carregar} onCancelar={despesas.length ? () => setNovo(false) : undefined} />
            </>
          ) : (
            <button className="vg-btn prim" style={{ width: "100%" }} onClick={() => setNovo(true)}>+ Adicionar despesa</button>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-t">Despesas</div>
        <ListaDespesas despesas={despesas} cats={cats} urls={urls} onVer={setVer}
          acoes={editavel ? (d) => (<>
            <button onClick={() => { setEditando(d); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
            <button className="no" onClick={() => apagar(d)}>Apagar</button>
          </>) : undefined} />
      </div>

      {editavel && despesas.length > 0 && (
        <div className="vg-acoes" style={{ marginBottom: 24 }}>
          <button className="vg-btn verde" onClick={enviar}>Enviar prestação para o financeiro</button>
          {semNota > 0 && <span className="vg-sub">{semNota} sem foto da nota</span>}
        </div>
      )}

      {ver?.comprovante_path && urls[ver.comprovante_path] && (
        <Visor url={urls[ver.comprovante_path]} pdf={ehPdf(ver.comprovante_path)} titulo={`${ver.data.split("-").reverse().join("/")} · ${brl(Number(ver.valor))}`} onClose={() => setVer(null)} />
      )}
    </>
  );
}
