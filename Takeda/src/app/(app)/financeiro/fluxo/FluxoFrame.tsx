"use client";

import { useEffect, useState } from "react";

/** Painel "Fluxo do mês" (HTML original do fluxodecaixa), num quadro que cresce com o conteúdo. */
export function FluxoFrame() {
  const [altura, setAltura] = useState(900);
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.tipo === "fluxo-altura" && typeof e.data.altura === "number") setAltura(Math.max(400, e.data.altura));
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, []);
  return (
    <iframe
      src="/fluxo/painel"
      title="Fluxo do mês"
      style={{ width: "100%", height: altura, border: 0, display: "block", background: "#fff", borderRadius: "var(--radius)", boxShadow: "0 1px 2px rgba(0,0,0,.04)" }}
    />
  );
}
