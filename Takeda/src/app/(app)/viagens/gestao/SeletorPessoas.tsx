"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Pessoa = { id: string; nome: string; email: string; papel: string };

export function SeletorPessoas({ escolhidas, setEscolhidas, excluir = [] }: {
  escolhidas: Record<string, string>; setEscolhidas: (f: (e: Record<string, string>) => Record<string, string>) => void; excluir?: string[];
}) {
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  useEffect(() => {
    createClient().rpc("viagens_pessoas").then(({ data, error }) => { if (error) setErro(error.message); else setPessoas((data ?? []) as Pessoa[]); });
  }, []);
  const filtradas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return pessoas.filter((p) => !excluir.includes(p.id) && (!b || p.nome.toLowerCase().includes(b) || p.email.toLowerCase().includes(b)));
  }, [pessoas, busca, excluir]);
  return (
    <div>
      <input className="vg-in" placeholder="Buscar pessoa…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginBottom: 6 }} />
      {erro && <div className="msg err">{erro}</div>}
      <div className="vg-pessoas">
        {filtradas.map((p) => {
          const on = p.id in escolhidas;
          return (
            <div key={p.id} className={`vg-pessoa${on ? " on" : ""}`}>
              <input type="checkbox" checked={on} id={`p-${p.id}`}
                onChange={() => setEscolhidas((e) => { const n = { ...e }; if (on) delete n[p.id]; else n[p.id] = ""; return n; })} />
              <label htmlFor={`p-${p.id}`} style={{ cursor: "pointer", minWidth: 0 }}>{p.nome}<small>{p.email}</small></label>
              {on && <input type="text" className="vg-in" inputMode="decimal" placeholder="Adiantamento R$" value={escolhidas[p.id]}
                onChange={(ev) => setEscolhidas((e) => ({ ...e, [p.id]: ev.target.value }))} />}
            </div>
          );
        })}
        {!filtradas.length && <span className="vg-sub" style={{ padding: 6 }}>Ninguém encontrado.</span>}
      </div>
      <p className="vg-sub" style={{ margin: "6px 0 0" }}>Só aparece quem já entrou na intranet ao menos uma vez. Para incluir alguém novo, convide em Administração › Acessos.</p>
    </div>
  );
}
