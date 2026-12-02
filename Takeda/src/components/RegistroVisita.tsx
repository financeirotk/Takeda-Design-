"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/** Grava uma visita (quem, qual página, quando) para a aba Administração → Uso da intranet.
 *  A mesma página aberta de novo em menos de 1 minuto não conta outra vez. */
export function RegistroVisita() {
  const path = usePathname();
  useEffect(() => {
    if (!path) return;
    const chave = "tk_visita";
    try {
      const ultimo = JSON.parse(sessionStorage.getItem(chave) ?? "null") as { p: string; t: number } | null;
      if (ultimo && ultimo.p === path && Date.now() - ultimo.t < 60_000) return;
      sessionStorage.setItem(chave, JSON.stringify({ p: path, t: Date.now() }));
    } catch {
      // sem sessionStorage: grava assim mesmo
    }
    createClient().from("acessos_log").insert({ path: path.slice(0, 200) }).then(() => {});
  }, [path]);
  return null;
}
