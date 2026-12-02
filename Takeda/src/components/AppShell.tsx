"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Nav } from "./Nav";
import { LogoMark } from "./Logo";
import { BarraFiltros } from "./BarraFiltros";
import { Busca } from "./Busca";
import { RegistroVisita } from "./RegistroVisita";
import "./sidebar.css";

const PAPEL_LABEL: Record<string, string> = { admin: "Admin", direcao: "Direção", coordenador: "Coordenador", colaborador: "Colaborador", comercial: "Comercial" };

// Ambiente de teste (projeto separado na Vercel): só o Quadro de Cobrança.
const TESTE = process.env.NEXT_PUBLIC_AMBIENTE === "teste";

export function AppShell({ nome, papel, admin, ativo, paineis, finViagens, cobranca = false, comercial = false, assistente = false, coords, children }: {
  nome: string; papel: string; admin: boolean; ativo: boolean; paineis: boolean; finViagens: boolean; cobranca?: boolean;
  comercial?: boolean; assistente?: boolean; coords: string[]; children: React.ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const p = usePathname();
  const router = useRouter();

  // o que cada pessoa pode abrir
  const ehViagens = p.startsWith("/viagens");
  const ehGestaoViagens = p.startsWith("/viagens/gestao");
  const ehCobranca = p.startsWith("/cobranca");
  const ehComercial = p.startsWith("/comercial");
  const ehAssistente = p.startsWith("/assistente");
  const podeAbrir = ativo && (
    TESTE ? ehCobranca && cobranca :
    ehGestaoViagens ? finViagens :
    ehViagens ? true :
    p.startsWith("/admin") ? admin :
    ehComercial ? comercial :
    ehAssistente ? assistente :
    paineis
  );
  // quem não vê os painéis cai no Funil de Vendas (papel Comercial) ou em Minhas viagens
  const fora = !ehViagens && !(ehComercial && comercial) && !(ehAssistente && assistente);
  useEffect(() => {
    if (TESTE) { if (ativo && !ehCobranca) router.replace("/cobranca"); return; }
    if (ativo && !paineis && fora) router.replace(comercial ? "/comercial" : "/viagens");
  }, [ativo, paineis, fora, comercial, ehCobranca, router]);

  // filtros de coordenador/plataforma não valem para o financeiro, a apresentação e as viagens
  const semFiltros = p.startsWith("/financeiro") || p.startsWith("/takeda-em-numeros") || p.startsWith("/assistente") || p.startsWith("/comercial") || ehViagens;
  return (
    <div className="shell">
      <aside className={`sidebar${menu ? " aberto" : ""}`}>
        <div className="brand">
          <LogoMark /> TAKEDA
          <button className="menu-btn" onClick={() => setMenu((v) => !v)} aria-label="Menu">{menu ? "✕" : "☰"}</button>
        </div>
        <div className="sidebar-nav">
          {ativo && <Suspense><Nav admin={admin} paineis={paineis} finViagens={finViagens} comercial={comercial} assistente={assistente} teste={TESTE} onNavigate={() => setMenu(false)} /></Suspense>}
          <div className="sidebar-foot">
            <div>{nome}</div>
            <div style={{ opacity: 0.7 }}>{PAPEL_LABEL[papel] ?? papel}{finViagens && !admin ? " · Financeiro" : ""}</div>
            <form action="/auth/sair" method="post"><button>Sair</button></form>
          </div>
        </div>
      </aside>
      <main className="main">
        {paineis && !TESTE && (
          <div className="header-global">
            {!semFiltros && <Suspense><BarraFiltros coords={coords} /></Suspense>}
            <Suspense><Busca /></Suspense>
          </div>
        )}
        {ativo && <RegistroVisita />}
        {!ativo || podeAbrir ? children : (
          <div className="card empty">
            <h2>Sem acesso a esta área</h2>
            <p>{TESTE ? "Este é o ambiente de teste do Quadro de Cobrança, e seu acesso não inclui o quadro. Fale com a direção." : "Seu nível de acesso não inclui esta página."}</p>
            {!TESTE && <p><Link href="/viagens" style={{ color: "var(--accent)" }}>Ir para Minhas viagens</Link></p>}
          </div>
        )}
      </main>
    </div>
  );
}
