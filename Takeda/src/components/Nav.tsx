"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { qsGlobais } from "@/lib/filtros";

type Item = { href: string; label: string; soon?: boolean };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Visão geral", items: [{ href: "/inicio", label: "Início" }, { href: "/takeda-em-numeros", label: "Apresentação Comercial" }, { href: "/assistente", label: "Assistente" }] },
  { title: "Produção", items: [
    { href: "/producao/horas", label: "Horas da Equipe" },
    { href: "/producao/projetos-ativos", label: "Projetos Ativos" },
    { href: "/producao/visao-projeto", label: "Visão Projeto" },
    { href: "/producao/carteira", label: "Carteira de Projetos" },
  ]},
  { title: "Financeiro", items: [{ href: "/financeiro/fluxo", label: "Fluxo do Mês" }] },
  { title: "Comercial", items: [{ href: "/comercial", label: "Funil de Vendas" }] },
];

export function Nav({ admin = false, paineis = false, finViagens = false, comercial = false, assistente = false, teste = false, onNavigate }: {
  admin?: boolean; paineis?: boolean; finViagens?: boolean; comercial?: boolean; assistente?: boolean; teste?: boolean; onNavigate?: () => void;
}) {
  const path = usePathname();
  const sp = useSearchParams();
  const g = paineis ? qsGlobais(new URLSearchParams(sp.toString())) : "";
  const viagens: Item[] = [{ href: "/viagens", label: "Minhas viagens" }];
  if (finViagens) viagens.push({ href: "/viagens/gestao", label: "Gestão de viagens" });
  const groups = teste ? [{ title: "Ambiente de teste", items: [{ href: "/cobranca", label: "Quadro de Cobrança" }] }] : [
    ...(paineis ? GROUPS : [
      // papel Comercial (ou módulo "comercial"): só o que foi liberado
      ...(assistente ? [{ title: "Visão geral", items: [{ href: "/assistente", label: "Assistente" }] }] : []),
      ...(comercial ? GROUPS.filter((gr) => gr.title === "Comercial") : []),
    ]),
    { title: "Viagens", items: viagens },
    ...(admin ? [{ title: "Administração", items: [{ href: "/admin/acessos", label: "Acessos" }, { href: "/admin/uso", label: "Uso da intranet" }] }] : []),
  ];
  // "Minhas viagens" não fica ativo quando se está na gestão
  const ativoEm = (href: string) => path.startsWith(href) && !(href === "/viagens" && path.startsWith("/viagens/gestao"));
  return (
    <>
      {groups.map((gr) => (
        <nav className="nav-group" key={gr.title}>
          <h4>{gr.title}</h4>
          {gr.items.map((i) => (
            <Link key={i.href} href={`${i.href}${i.soon ? "" : g}`} onClick={onNavigate}
              className={`nav-link${ativoEm(i.href) ? " active" : ""}${i.soon ? " soon" : ""}`}>
              {i.label}
            </Link>
          ))}
        </nav>
      ))}
    </>
  );
}
