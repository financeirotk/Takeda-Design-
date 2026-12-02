"use client";

import { useEffect, useState } from "react";
import { Chat } from "../../assistente/Chat";
import "../../assistente/assistente.css";

const SUGESTOES_FLUXO = [
  "Como fecha o caixa este mês?",
  "Quais são as 10 maiores saídas do mês?",
  "Quanto ainda falta entrar este mês, por cliente?",
  "Faz um gráfico do saldo dia a dia do mês",
];

/** Painel "Fluxo do mês" (HTML original do fluxodecaixa), num quadro que cresce com o conteúdo. */
export function FluxoFrame() {
  const [altura, setAltura] = useState(900);
  const [chat, setChat] = useState(false);
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.tipo === "fluxo-altura" && typeof e.data.altura === "number") setAltura(Math.max(400, e.data.altura));
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, []);
  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
        <button className={`as-btn-lado${chat ? " on" : ""}`} onClick={() => setChat((v) => !v)}>✦ Perguntar ao assistente</button>
      </div>
      <iframe
        src="/fluxo/painel"
        title="Fluxo do mês"
        style={{ width: "100%", height: altura, border: 0, display: "block", background: "#fff", borderRadius: "var(--radius)", boxShadow: "0 1px 2px rgba(0,0,0,.04)" }}
      />
      {chat && (
        <aside className="as-lado" aria-label="Assistente">
          <div className="as-lado-topo">
            <b>Assistente</b>
            <span>responde com a planilha de fluxo de caixa e os dados da intranet</span>
            <button className="btn-ghost" onClick={() => setChat(false)} aria-label="Fechar">✕</button>
          </div>
          <div className="as-lado-corpo"><Chat sugestoes={SUGESTOES_FLUXO} compacto /></div>
        </aside>
      )}
    </>
  );
}
