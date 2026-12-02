"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { brl, periodo, STATUS, type Participante, type Viagem } from "@/lib/viagens";
import "./viagens.css";

type Linha = Participante & { viagem: Viagem; despesas: { valor: number; forma_pagamento: string; status_item: string }[] };

export default function MinhasViagens() {
  const [lista, setLista] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    (async () => {
      const sb = createClient();
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from("viagem_participantes")
        .select("*, viagem:viagens(*), despesas:viagem_despesas(valor,forma_pagamento,status_item)")
        .eq("user_id", user!.id);
      if (error) return setErro(error.message);
      const ls = ((data ?? []) as Linha[]).filter((l) => l.viagem && !l.viagem.arquivada);
      ls.sort((a, b) => (b.viagem.data_ida ?? b.viagem.criado_em).localeCompare(a.viagem.data_ida ?? a.viagem.criado_em));
      setLista(ls);
    })();
  }, []);

  const abertas = (lista ?? []).filter((l) => l.status !== "acertada");
  const antigas = (lista ?? []).filter((l) => l.status === "acertada");

  return (
    <>
      <div className="topbar">
        <div>
          <p className="page-kicker">Viagens</p>
          <h1 className="page-title">Minhas viagens</h1>
        </div>
      </div>
      {erro && <div className="msg err">{erro}</div>}
      {!lista ? <p>Carregando…</p> : !lista.length ? (
        <div className="card empty">
          <h2 style={{ fontWeight: 600 }}>Nenhuma viagem por enquanto</h2>
          <p>Quando o financeiro cadastrar uma viagem com você, ela aparece aqui para você lançar as despesas e as fotos das notas.</p>
        </div>
      ) : (
        <>
          <div className="vg-lista">{abertas.map((l) => <Cartao key={l.id} l={l} />)}</div>
          {antigas.length > 0 && (
            <>
              <h2 className="card-t" style={{ margin: "22px 0 10px" }}>Concluídas</h2>
              <div className="vg-lista">{antigas.map((l) => <Cartao key={l.id} l={l} />)}</div>
            </>
          )}
        </>
      )}
    </>
  );
}

function Cartao({ l }: { l: Linha }) {
  const st = STATUS[l.status];
  const validas = l.despesas.filter((d) => d.status_item !== "recusada");
  const total = validas.reduce((s, d) => s + Number(d.valor), 0);
  const proprio = validas.filter((d) => d.forma_pagamento === "proprio").reduce((s, d) => s + Number(d.valor), 0);
  const saldo = proprio - Number(l.adiantamento);
  return (
    <Link href={`/viagens/${l.id}`} className="card vg-card">
      <span className="badge" style={{ color: st.c, background: st.bg }}>{st.t}</span>
      <h3>{l.viagem.titulo}</h3>
      <div className="vg-sub">{[l.viagem.destino, periodo(l.viagem)].filter(Boolean).join(" · ")}</div>
      <div className="vg-num">
        <div>Lançado<b>{brl(total)}</b></div>
        <div>Adiantamento<b>{brl(Number(l.adiantamento))}</b></div>
        <div>{saldo >= 0 ? "A receber" : "A devolver"}<b>{brl(Math.abs(saldo))}</b></div>
      </div>
    </Link>
  );
}
