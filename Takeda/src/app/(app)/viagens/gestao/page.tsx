"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { baixarCSV, brl, dataBR, lerValor, periodo, STATUS, type Categoria, type Participante, type Viagem } from "@/lib/viagens";
import { SeletorPessoas } from "./SeletorPessoas";
import "../viagens.css";

type Linha = Viagem & { participantes: (Participante & { despesas: { valor: number; forma_pagamento: string; status_item: string }[] })[] };

export default function GestaoViagens() {
  const router = useRouter();
  const [lista, setLista] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState("");
  const [ver, setVer] = useState<"ativas" | "arquivadas">("ativas");
  const [criando, setCriando] = useState(false);
  const [limites, setLimites] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await createClient().from("viagens")
      .select("*, participantes:viagem_participantes(*, despesas:viagem_despesas(valor,forma_pagamento,status_item))")
      .order("data_ida", { ascending: false, nullsFirst: true }).order("criado_em", { ascending: false });
    if (error) setErro(error.message); else setLista((data ?? []) as Linha[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const mostradas = (lista ?? []).filter((v) => (ver === "ativas" ? !v.arquivada : v.arquivada));
  const conferir = (lista ?? []).flatMap((v) => v.participantes.filter((p) => p.status === "enviada")).length;

  async function exportarTudo() {
    const { data, error } = await createClient().from("viagem_despesas")
      .select("data,categoria,descricao,valor,forma_pagamento,status_item,motivo_recusa,comprovante_path, p:viagem_participantes(nome,status,viagem:viagens(titulo,destino,data_ida,data_volta,projeto_nome))")
      .order("data");
    if (error) return setErro(error.message);
    type R = { data: string; categoria: string; descricao: string | null; valor: number; forma_pagamento: string; status_item: string; motivo_recusa: string | null; comprovante_path: string | null;
      p: { nome: string; status: string; viagem: { titulo: string; destino: string | null; data_ida: string | null; data_volta: string | null; projeto_nome: string | null } } };
    const linhas: (string | number | null)[][] = [["Viagem", "Destino", "Período", "Projeto", "Pessoa", "Situação da prestação", "Data", "Categoria", "Descrição", "Valor", "Quem pagou", "Situação do item", "Motivo recusa", "Tem nota"]];
    ((data ?? []) as unknown as R[]).forEach((d) => linhas.push([
      d.p.viagem.titulo, d.p.viagem.destino, periodo(d.p.viagem), d.p.viagem.projeto_nome, d.p.nome, STATUS[d.p.status as Participante["status"]]?.t ?? d.p.status,
      dataBR(d.data), d.categoria, d.descricao, Number(d.valor), d.forma_pagamento === "proprio" ? "Próprio bolso" : "Cartão da empresa", d.status_item, d.motivo_recusa, d.comprovante_path ? "sim" : "não",
    ]));
    baixarCSV(`despesas-de-viagem-${new Date().toISOString().slice(0, 10)}.csv`, linhas);
  }

  return (
    <>
      <div className="topbar">
        <div>
          <p className="page-kicker">Viagens · Financeiro</p>
          <h1 className="page-title">Gestão de viagens</h1>
        </div>
        <div className="vg-acoes">
          <button className="vg-btn" onClick={() => setLimites((v) => !v)}>Limites por categoria</button>
          <button className="vg-btn" onClick={exportarTudo}>Exportar planilha geral</button>
          <button className="vg-btn prim" onClick={() => setCriando(true)}>+ Nova viagem</button>
        </div>
      </div>
      {erro && <div className="msg err" style={{ marginTop: 0, marginBottom: 12 }}>{erro}</div>}
      {conferir > 0 && <div className="vg-aviso amarelo"><b>{conferir} prestação(ões) aguardando conferência.</b></div>}

      {limites && <EditorLimites onClose={() => setLimites(false)} />}
      {criando && <NovaViagem onClose={() => setCriando(false)} onCriada={(id) => router.push(`/viagens/gestao/${id}`)} />}

      <div className="tabs" style={{ maxWidth: 320 }}>
        <button className={ver === "ativas" ? "on" : ""} onClick={() => setVer("ativas")}>Ativas</button>
        <button className={ver === "arquivadas" ? "on" : ""} onClick={() => setVer("arquivadas")}>Arquivadas</button>
      </div>

      {!lista ? <p>Carregando…</p> : !mostradas.length ? (
        <div className="card empty">{ver === "ativas" ? "Nenhuma viagem cadastrada. Clique em “Nova viagem”." : "Nenhuma viagem arquivada."}</div>
      ) : (
        <div className="card hm-wrap">
          <table className="vg-tabela">
            <thead><tr><th>Viagem</th><th className="vg-esconde-m">Período</th><th>Pessoas</th><th className="n vg-esconde-m">Adiantado</th><th className="n">Lançado</th></tr></thead>
            <tbody>
              {mostradas.map((v) => {
                const ad = v.participantes.reduce((s, p) => s + Number(p.adiantamento), 0);
                const tot = v.participantes.reduce((s, p) => s + p.despesas.filter((d) => d.status_item !== "recusada").reduce((a, d) => a + Number(d.valor), 0), 0);
                const cont: Partial<Record<Participante["status"], number>> = {};
                v.participantes.forEach((p) => { cont[p.status] = (cont[p.status] ?? 0) + 1; });
                return (
                  <tr key={v.id} className="click" onClick={() => router.push(`/viagens/gestao/${v.id}`)}>
                    <td><b>{v.titulo}</b><div className="vg-sub">{v.destino ?? ""}{v.projeto_nome ? ` · ${v.projeto_nome}` : ""}</div></td>
                    <td className="vg-esconde-m">{periodo(v)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {(Object.keys(cont) as Participante["status"][]).map((s) => (
                          <span key={s} className="badge" style={{ color: STATUS[s].c, background: STATUS[s].bg }}>{cont[s]} {STATUS[s].t.split(" ·")[0].toLowerCase()}</span>
                        ))}
                        {!v.participantes.length && <span className="vg-sub">ninguém</span>}
                      </div>
                    </td>
                    <td className="n vg-esconde-m">{brl(ad)}</td>
                    <td className="n">{brl(tot)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function NovaViagem({ onClose, onCriada }: { onClose: () => void; onCriada: (id: string) => void }) {
  const [f, setF] = useState({ titulo: "", destino: "", data_ida: "", data_volta: "", motivo: "", projeto_nome: "" });
  const [escolhidas, setEscolhidas] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function criar(e: React.FormEvent) {
    e.preventDefault(); setErro("");
    if (f.data_ida && f.data_volta && f.data_volta < f.data_ida) return setErro("A volta é antes da ida.");
    const parts = Object.entries(escolhidas).map(([user_id, a]) => ({ user_id, adiantamento: a.trim() ? lerValor(a) : 0 }));
    if (parts.some((p) => !(p.adiantamento >= 0))) return setErro("Confira os valores de adiantamento.");
    setSalvando(true);
    const sb = createClient();
    const { data, error } = await sb.from("viagens").insert({
      titulo: f.titulo.trim(), destino: f.destino.trim() || null, data_ida: f.data_ida || null, data_volta: f.data_volta || null,
      motivo: f.motivo.trim() || null, projeto_nome: f.projeto_nome.trim() || null,
    }).select("id").single();
    if (error) { setSalvando(false); return setErro(error.message); }
    if (parts.length) {
      const r = await sb.from("viagem_participantes").insert(parts.map((p) => ({ ...p, viagem_id: data.id })));
      if (r.error) { setSalvando(false); return setErro("Viagem criada, mas houve erro ao incluir as pessoas: " + r.error.message); }
    }
    onCriada(data.id);
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h3>Nova viagem</h3>
        <p className="vg-sub" style={{ margin: "0 0 14px" }}>Cada pessoa escolhida passa a ver a viagem em “Minhas viagens” e lança as próprias despesas.</p>
        <form className="vg-form" onSubmit={criar}>
          <div className="full"><label>Título</label><input required value={f.titulo} onChange={set("titulo")} placeholder="Ex.: Visita técnica obra Recife" /></div>
          <div><label>Destino</label><input value={f.destino} onChange={set("destino")} placeholder="Cidade / UF" /></div>
          <div><label>Projeto (opcional)</label><input value={f.projeto_nome} onChange={set("projeto_nome")} placeholder="Nome ou código" /></div>
          <div><label>Ida</label><input type="date" value={f.data_ida} onChange={set("data_ida")} /></div>
          <div><label>Volta</label><input type="date" value={f.data_volta} onChange={set("data_volta")} /></div>
          <div className="full"><label>Motivo / observações</label><textarea value={f.motivo} onChange={set("motivo")} /></div>
          <div className="full"><label>Quem vai ({Object.keys(escolhidas).length}) e adiantamento de cada um</label>
            <SeletorPessoas escolhidas={escolhidas} setEscolhidas={setEscolhidas} />
          </div>
          {erro && <div className="full msg err" style={{ marginTop: 0 }}>{erro}</div>}
          <div className="full vg-acoes">
            <button className="vg-btn prim" disabled={salvando}>{salvando ? "Criando…" : "Criar viagem"}</button>
            <button type="button" className="vg-btn" onClick={onClose}>Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function EditorLimites({ onClose }: { onClose: () => void }) {
  const [cats, setCats] = useState<Categoria[]>([]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  useEffect(() => {
    createClient().from("despesa_categorias").select("*").order("ordem").then(({ data }) => {
      const cs = (data ?? []) as Categoria[];
      setCats(cs);
      setVals(Object.fromEntries(cs.map((c) => [c.codigo, c.limite_unitario ? String(c.limite_unitario).replace(".", ",") : ""])));
    });
  }, []);
  async function salvar() {
    setMsg("");
    const sb = createClient();
    for (const c of cats) {
      const t = vals[c.codigo]?.trim() ?? "";
      const v = t ? lerValor(t) : null;
      if (t && !(v! > 0)) return setMsg(`Valor inválido em ${c.nome}.`);
      if (v !== (c.limite_unitario === null ? null : Number(c.limite_unitario))) {
        const { error } = await sb.from("despesa_categorias").update({ limite_unitario: v }).eq("codigo", c.codigo);
        if (error) return setMsg(error.message);
      }
    }
    setMsg("Limites salvos.");
  }
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-t">Limites por categoria <small>· valor por unidade (ex.: por refeição); dentro da viagem os valores se compensam. Em branco = sem limite.</small></div>
      <div className="vg-form" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))" }}>
        {cats.map((c) => (
          <div key={c.codigo}><label>{c.nome}{c.unidade ? ` (por ${c.unidade})` : ""}</label>
            <input inputMode="decimal" placeholder="sem limite" value={vals[c.codigo] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [c.codigo]: e.target.value }))} /></div>
        ))}
      </div>
      <div className="vg-acoes" style={{ marginTop: 10 }}>
        <button className="vg-btn prim" onClick={salvar}>Salvar limites</button>
        <button className="vg-btn" onClick={onClose}>Fechar</button>
        {msg && <span className="vg-sub">{msg}</span>}
      </div>
    </div>
  );
}
