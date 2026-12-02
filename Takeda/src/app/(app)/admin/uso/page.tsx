import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Info } from "@/components/Info";

type SP = Promise<Record<string, string | undefined>>;
type Pessoa = { user_id: string; nome: string | null; email: string; papel: string | null; ultimo_acesso: string | null; ultimo_login: string | null; dias_ativos: number; visitas: number };
type Pagina = { path: string; visitas: number; pessoas: number; ultima: string };
type Recente = { em: string; nome: string | null; email: string | null; path: string };
type Dia = { dia: string; visitas: number; pessoas: number };

export const metadata = { title: "Uso da intranet" };

const NOMES: [string, string][] = [
  ["/inicio", "Início"],
  ["/takeda-em-numeros", "Apresentação Comercial"],
  ["/producao/horas", "Horas da Equipe"],
  ["/producao/projetos-ativos", "Projetos Ativos"],
  ["/producao/visao-projeto", "Visão Projeto"],
  ["/producao/carteira", "Carteira de Projetos"],
  ["/financeiro/fluxo", "Fluxo do Mês"],
  ["/admin/acessos", "Acessos"],
  ["/admin/uso", "Uso da intranet"],
];
const nomePagina = (p: string) => NOMES.find(([pre]) => p === pre || p.startsWith(pre + "/"))?.[1] ?? p;

const PAPEL: Record<string, string> = { admin: "Admin", direcao: "Direção", coordenador: "Coordenador", colaborador: "Colaborador" };
const dataHora = (s: string | null) =>
  s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";

export default async function UsoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const dias = [7, 30, 90].includes(Number(sp.dias)) ? Number(sp.dias) : 30;
  const supabase = await createClient();
  const [pessoas, paginas, recentes, porDia] = await Promise.all([
    supabase.rpc("admin_uso_pessoas", { p_dias: dias }),
    supabase.rpc("admin_uso_paginas", { p_dias: dias }),
    supabase.rpc("admin_uso_recentes", { p_limite: 50 }),
    supabase.rpc("admin_uso_por_dia", { p_dias: dias }),
  ]);
  const erro = pessoas.error ?? paginas.error ?? recentes.error ?? porDia.error;
  if (erro) {
    return <div className="card empty"><h2>Sem acesso</h2><p>Esta aba é só para Admin. ({erro.message})</p></div>;
  }
  const P = (pessoas.data ?? []) as Pessoa[];
  const G = (paginas.data ?? []) as Pagina[];
  const R = (recentes.data ?? []) as Recente[];
  const D = (porDia.data ?? []) as Dia[];

  const ativos = P.filter((p) => p.visitas > 0).length;
  const totalVisitas = P.reduce((s, p) => s + Number(p.visitas), 0);

  // série diária completa (dias sem visita = 0)
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const serie = Array.from({ length: dias }, (_, i) => {
    const d = new Date(hoje); d.setDate(d.getDate() - (dias - 1 - i));
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const achado = D.find((x) => x.dia === iso);
    return { iso, visitas: Number(achado?.visitas ?? 0), pessoas: Number(achado?.pessoas ?? 0) };
  });
  const max = Math.max(1, ...serie.map((s) => s.visitas));
  const maxPag = Math.max(1, ...G.map((g) => Number(g.visitas)));

  return (
    <>
      <div className="topbar">
        <div>
          <p className="page-kicker">Administração</p>
          <h1 className="page-title">
            Uso da intranet{" "}
            <Info texto="Cada página aberta conta uma visita (a mesma página reaberta em menos de 1 minuto não conta de novo). Guarda só quem, qual página e quando. Começou a contar em 16/11/2026." />
          </h1>
        </div>
        <div className="pills" role="group" aria-label="Período">
          {[7, 30, 90].map((d) => (
            <Link key={d} href={`/admin/uso?dias=${d}`} className={`pill${d === dias ? " active" : ""}`}>{d} dias</Link>
          ))}
        </div>
      </div>

      <div className="kpi-grid">
        <div className="card kpi"><div className="kpi-v">{ativos}</div><div className="kpi-l">pessoas usaram</div><div className="kpi-s">de {P.length} com conta</div></div>
        <div className="card kpi"><div className="kpi-v">{totalVisitas.toLocaleString("pt-BR")}</div><div className="kpi-l">visitas</div><div className="kpi-s">últimos {dias} dias</div></div>
        <div className="card kpi"><div className="kpi-v">{G.length}</div><div className="kpi-l">páginas diferentes</div><div className="kpi-s">abertas no período</div></div>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-t">Visitas por dia <small>· altura = visitas; número em cima = pessoas</small></div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 120 }}>
          {serie.map((s) => (
            <div key={s.iso} title={`${s.iso.split("-").reverse().join("/")}: ${s.visitas} visitas, ${s.pessoas} pessoa(s)`}
              style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", height: "100%" }}>
              {s.pessoas > 0 && dias <= 30 && <span style={{ fontSize: 10, color: "var(--muted)" }}>{s.pessoas}</span>}
              <div style={{ width: "100%", height: `${(s.visitas / max) * 100}%`, minHeight: s.visitas ? 2 : 0, background: "var(--accent)", borderRadius: "3px 3px 0 0" }} />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
          <span>{serie[0].iso.split("-").reverse().join("/")}</span><span>hoje</span>
        </div>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-t">Pessoas</div>
        <div className="hm-wrap">
          <table className="acessos">
            <thead><tr><th>Pessoa</th><th>Nível</th><th>Último acesso</th><th>Último login</th><th style={{ textAlign: "right" }}>Dias ativos</th><th style={{ textAlign: "right" }}>Visitas</th></tr></thead>
            <tbody>
              {P.map((p) => (
                <tr key={p.user_id}>
                  <td><b>{p.nome ?? "—"}</b><br /><span style={{ color: "var(--muted)" }}>{p.email}</span></td>
                  <td>{PAPEL[p.papel ?? ""] ?? p.papel ?? "—"}</td>
                  <td>{dataHora(p.ultimo_acesso)}</td>
                  <td>{dataHora(p.ultimo_login)}</td>
                  <td style={{ textAlign: "right" }}>{p.dias_ativos}</td>
                  <td style={{ textAlign: "right" }}>{p.visitas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-t">Páginas mais abertas <small>· últimos {dias} dias</small></div>
        {G.length === 0 ? <p style={{ color: "var(--muted)" }}>Nenhuma visita no período.</p> : (
          <div className="barras-h">
            {G.map((g) => (
              <div key={g.path} className="bh-row" title={`${g.path} · última: ${dataHora(g.ultima)}`}>
                <span className="bh-l">{nomePagina(g.path)}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ height: 12, width: `${(Number(g.visitas) / maxPag) * 70}%`, minWidth: 2, background: "var(--accent)", borderRadius: 3 }} />
                  <span style={{ fontSize: 12, color: "#555", whiteSpace: "nowrap" }}>{g.visitas} visitas · {g.pessoas} pessoa{Number(g.pessoas) === 1 ? "" : "s"}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-t">Últimos acessos <small>· 50 mais recentes</small></div>
        {R.length === 0 ? <p style={{ color: "var(--muted)" }}>Ainda não há visitas registradas.</p> : (
          <div className="hm-wrap">
            <table className="acessos">
              <thead><tr><th>Quando</th><th>Pessoa</th><th>Página</th></tr></thead>
              <tbody>
                {R.map((r, i) => (
                  <tr key={i}><td style={{ whiteSpace: "nowrap" }}>{dataHora(r.em)}</td><td>{r.nome ?? r.email ?? "—"}</td><td>{nomePagina(r.path)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
