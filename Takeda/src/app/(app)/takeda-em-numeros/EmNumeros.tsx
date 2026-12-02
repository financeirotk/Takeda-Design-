"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import brazilRaw from "@svg-maps/brazil";
import { LogoMark } from "@/components/Logo";
import { fmtN } from "@/components/charts";
import { ORDEM_EQUIPES, coordComEquipe, equipeDe } from "@/lib/equipes";
import "./em-numeros.css";

export type PT = {
  id: number; name: string; status_name: string; coordenador: string; fase: string; tipo: string; tamanho: string;
  plataforma: string; area_m2: number | string | null; ano: number | null; uf: string | null;
  considerar_dashboard: boolean | null; tipologia: string | null; fim_previsto: string | null;
};

type Item = { k: string; v: number };

const VERMELHO = "#b2232a";
const CINZA = "#b9b0ab";
const ATIVOS = ["Em Andamento", "On hold"];
const ORDEM_FASE = ["(sem fase)", "AP - Anteprojeto", "EP1 - Estudo Preliminar 1", "EP2 - Estudo Preliminar 2", "Pré-Executivo", "EX - Projeto Executivo", "LO - Liberado para Obra"];
const REGIAO: Record<string, string> = {
  AC: "Norte", AM: "Norte", AP: "Norte", PA: "Norte", RO: "Norte", RR: "Norte", TO: "Norte",
  AL: "Nordeste", BA: "Nordeste", CE: "Nordeste", MA: "Nordeste", PB: "Nordeste", PE: "Nordeste", PI: "Nordeste", RN: "Nordeste", SE: "Nordeste",
  DF: "Centro-Oeste", GO: "Centro-Oeste", MT: "Centro-Oeste", MS: "Centro-Oeste",
  ES: "Sudeste", MG: "Sudeste", RJ: "Sudeste", SP: "Sudeste",
  PR: "Sul", RS: "Sul", SC: "Sul",
};
const REGIOES = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"];

const contar = (rows: PT[], f: (p: PT) => string): Item[] => {
  const m = new Map<string, number>();
  for (const p of rows) { const k = f(p); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([k, v]) => ({ k, v }));
};
const ordenar = (xs: Item[], ordem?: string[]) =>
  ordem ? [...xs].sort((a, b) => (ordem.indexOf(a.k) + 1 || 99) - (ordem.indexOf(b.k) + 1 || 99)) : [...xs].sort((a, b) => b.v - a.v);
const area = (p: PT) => (p.area_m2 == null ? 0 : Number(p.area_m2) || 0);
const mi = (m2: number) => `${fmtN(m2 / 1e6, 1)}M m²`;
const semVazio = (s: string | null | undefined, vazio: string) => (!s || s.startsWith("(sem") ? vazio : s);

// ---------------------------------------------------------------------------------------------------------------
// dados

function useNumeros(dados: PT[]) {
  return useMemo(() => {
    const agora = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    const ano = agora.getFullYear();
    const mes = agora.toLocaleDateString("pt-BR", { month: "long" });
    const mesCurto = agora.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

    const base = dados.filter((p) => p.considerar_dashboard !== false);
    const ativos = base.filter((p) => ATIVOS.includes(p.status_name));
    const concluidosAno = base.filter((p) => p.status_name === "Concluído" && p.fim_previsto?.startsWith(String(ano)));
    const historico = base; // como no Tableau: todos os projetos marcados para o painel

    const plat = (k: string) => historico.filter((p) => (p.plataforma ?? "").toUpperCase() === k);
    const charrette = historico.filter((p) => (p.tipo ?? "").toUpperCase().includes("CHARRET"));
    const destaques = {
      total: historico.reduce((s, p) => s + area(p), 0),
      bim: { n: plat("BIM").length, m2: plat("BIM").reduce((s, p) => s + area(p), 0) },
      cad: { n: plat("CAD").length, m2: plat("CAD").reduce((s, p) => s + area(p), 0) },
      charrette: { n: charrette.length, m2: charrette.reduce((s, p) => s + area(p), 0) },
    };

    const eq = (p: PT) => equipeDe(p.coordenador);
    const porEquipe = ordenar(contar(ativos, eq), ORDEM_EQUIPES).map((i) => ({
      ...i, concl: concluidosAno.filter((p) => eq(p) === i.k).length,
    }));
    for (const p of concluidosAno) {
      const k = eq(p);
      if (!porEquipe.some((i) => i.k === k)) porEquipe.push({ k, v: 0, concl: concluidosAno.filter((x) => eq(x) === k).length });
    }
    const porCoord = ordenar(contar(ativos, (p) => coordComEquipe(p.coordenador)), ORDEM_EQUIPES.map((e) => {
      const c = { "Equipe A": "Adriani Soares", "Equipe C": "Criação", "Equipe D": "David Gollo", "Equipe E": "Lígia Candiotto", Antigos: "Antigos" }[e];
      return coordComEquipe(c);
    }));

    const areaEquipe = ordenar(ativos.reduce<Item[]>((acc, p) => {
      const k = eq(p); const x = acc.find((i) => i.k === k);
      if (x) x.v += area(p); else acc.push({ k, v: area(p) });
      return acc;
    }, []));

    const fases = ordenar(contar(ativos, (p) => p.fase || "(sem fase)"), ORDEM_FASE);
    const tipos = ordenar(contar(ativos, (p) => semVazio(p.tipo, "Sem tipo")));
    const tipologias = ordenar(contar(ativos, (p) => p.tipologia || "Sem tipologia"));
    const escalaKey = (p: PT) => (["P", "M", "G"].includes((p.tamanho ?? "").trim().toUpperCase()) ? p.tamanho.trim().toUpperCase() : "Sem");
    const escala = ordenar(contar(ativos, escalaKey), ["Sem", "P", "M", "G"]);
    const escalaEquipe = ORDEM_EQUIPES.map((e) => ({
      k: e, itens: ordenar(contar(ativos.filter((p) => eq(p) === e), escalaKey), ["Sem", "P", "M", "G"]),
    })).filter((x) => x.itens.length);

    const anos = contar(historico, (p) => (p.ano ? String(p.ano) : "s/ ano"))
      .sort((a, b) => (a.k === "s/ ano" ? -1 : b.k === "s/ ano" ? 1 : Number(a.k) - Number(b.k)));

    const ufs = contar(ativos.filter((p) => p.uf), (p) => p.uf as string);
    const regioes = REGIOES.map((r) => {
      const us = ufs.filter((u) => REGIAO[u.k] === r).sort((a, b) => b.v - a.v);
      return { r, n: us.reduce((s, u) => s + u.v, 0), ufs: us };
    });
    const semUf = ativos.filter((p) => !p.uf).length;

    return {
      ano, mes, mesCurto, ativos: ativos.length, concluidos: concluidosAno.length, destaques, porEquipe, porCoord, areaEquipe,
      fases, tipos, tipologias, escala, escalaEquipe, anos, regioes, semUf,
    };
  }, [dados]);
}

type N = ReturnType<typeof useNumeros>;

// ---------------------------------------------------------------------------------------------------------------
// peças visuais

function Barras({ itens, cor = CINZA, rotulo = (k: string) => k, fmt = (v: number) => fmtN(v), dentro = false }:
  { itens: Item[]; cor?: string | ((k: string) => string); rotulo?: (k: string) => string; fmt?: (v: number) => string; dentro?: boolean }) {
  const max = Math.max(1, ...itens.map((i) => i.v));
  return (
    <div className={`tn-barras${dentro ? " dentro" : ""}`}>
      {itens.map((i) => (
        <div key={i.k} className="tn-b">
          <span className="tn-b-l">{rotulo(i.k)}</span>
          <span className="tn-b-t">
            <span className="tn-b-bar" style={{ width: `${Math.max(0.6, (i.v / max) * (dentro ? 100 : 86))}%`, background: typeof cor === "function" ? cor(i.k) : cor }}>
              {dentro && i.v / max > 0.12 && <b>{fmt(i.v)}</b>}
            </span>
            {(!dentro || i.v / max <= 0.12) && <b className="tn-b-v">{fmt(i.v)}</b>}
          </span>
        </div>
      ))}
    </div>
  );
}

function Rosca({ concl, ativos }: { concl: number; ativos: number }) {
  const tot = Math.max(1, concl + ativos), p = concl / tot, r = 40, c = 2 * Math.PI * r;
  return (
    <div className="tn-rosca">
      <span className="tn-rosca-l topo">Concluídos<br /><small>{fmtN(p * 100, 1)}%</small></span>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill="none" stroke={CINZA} strokeWidth="13" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#e05a5a" strokeWidth="13" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <span className="tn-rosca-l base">Ativos<br /><small>{fmtN((1 - p) * 100, 1)}%</small></span>
    </div>
  );
}

const CORES_PIZZA = ["#b9b9b9", "#b2232a", "#d6d6d6", "#5b5f68", "#8c8c8c", "#e2a3a3"];
function Pizza({ itens }: { itens: Item[] }) {
  const tot = itens.reduce((s, i) => s + i.v, 0) || 1;
  let a0 = -Math.PI / 2;
  const fatias = itens.map((i, idx) => {
    const ang = (i.v / tot) * Math.PI * 2, a1 = a0 + ang;
    const large = ang > Math.PI ? 1 : 0;
    const p = (a: number, r = 45) => [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1), [lx, ly] = p(a0 + ang / 2, 62);
    const d = ang >= Math.PI * 2 - 1e-6 ? "M50 5 A45 45 0 1 1 49.99 5Z" : `M50 50 L${x0} ${y0} A45 45 0 ${large} 1 ${x1} ${y1}Z`;
    a0 = a1;
    return { ...i, d, lx, ly, c: CORES_PIZZA[idx % CORES_PIZZA.length], pct: i.v / tot };
  });
  return (
    <svg className="tn-pizza" viewBox="-48 -20 196 140">
      {fatias.map((f) => <path key={f.k} d={f.d} fill={f.c} stroke="#fff" strokeWidth="0.6"><title>{`${f.k}: ${mi(f.v)}`}</title></path>)}
      {fatias.filter((f) => f.pct >= 0.001).map((f) => (
        <text key={f.k} x={f.lx} y={f.ly} textAnchor={f.lx < 50 ? "end" : "start"} className="tn-pizza-t">
          <tspan x={f.lx} fontWeight="700">{f.k.toUpperCase()}</tspan>
          <tspan x={f.lx} dy="1.15em">{mi(f.v)}</tspan>
          <tspan x={f.lx} dy="1.15em">{fmtN(f.pct * 100, 1)}%</tspan>
        </text>
      ))}
    </svg>
  );
}

function Linha({ itens }: { itens: Item[] }) {
  const w = 300, h = 120, pad = 14, max = Math.max(1, ...itens.map((i) => i.v));
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, itens.length - 1);
  const y = (v: number) => h - 22 - (v / max) * (h - 42);
  return (
    <svg className="tn-linha" viewBox={`0 0 ${w} ${h}`}>
      <polyline fill="none" stroke={VERMELHO} strokeWidth="1.6" points={itens.map((it, i) => `${x(i)},${y(it.v)}`).join(" ")} />
      {itens.map((it, i) => (
        <g key={it.k}>
          <circle cx={x(i)} cy={y(it.v)} r="2.2" fill={VERMELHO} />
          <text x={x(i)} y={y(it.v) - 5} textAnchor="middle" className="tn-linha-v">{it.v}</text>
          <text x={x(i)} y={h - 8} textAnchor="middle" className="tn-linha-k">{/^\d{4}$/.test(it.k) ? `'${it.k.slice(2)}` : "s/a"}</text>
        </g>
      ))}
    </svg>
  );
}

const brazil = brazilRaw as unknown as { viewBox: string; locations: { id: string; name: string; path: string }[] };
function MapaRegioes({ regioes, legenda = false }: { regioes: N["regioes"]; legenda?: boolean }) {
  const refs = useRef<Record<string, SVGGElement | null>>({});
  const [centros, setCentros] = useState<Record<string, [number, number]>>({});
  useLayoutEffect(() => {
    const c: Record<string, [number, number]> = {};
    for (const r of REGIOES) {
      const g = refs.current[r];
      if (g) { const b = g.getBBox(); c[r] = [b.x + b.width / 2, b.y + b.height / 2]; }
    }
    setCentros(c);
  }, []);
  const max = Math.max(1, ...regioes.map((r) => r.n));
  const corR = (n: number) => {
    if (!n) return "#e6e2e1";
    const t = Math.sqrt(n / max), a = [236, 214, 214], b = [140, 32, 40];
    return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
  };
  const n = (r: string) => regioes.find((x) => x.r === r)?.n ?? 0;
  return (
    <div className={`tn-mapa${legenda ? " com-legenda" : ""}`}>
      <svg viewBox={brazil.viewBox}>
        {REGIOES.map((r) => (
          <g key={r} ref={(el) => { refs.current[r] = el; }} fill={corR(n(r))}>
            {brazil.locations.filter((l) => REGIAO[l.id.toUpperCase()] === r).map((l) => (
              <path key={l.id} d={l.path} stroke="#fff" strokeWidth="0.8"><title>{`${l.name}: ${regioes.find((x) => x.r === r)?.ufs.find((u) => u.k === l.id.toUpperCase())?.v ?? 0}`}</title></path>
            ))}
          </g>
        ))}
        {REGIOES.filter((r) => n(r) && centros[r]).map((r) => (
          <text key={r} x={centros[r][0]} y={centros[r][1]} textAnchor="middle" dominantBaseline="middle" className="tn-mapa-n">{n(r)}</text>
        ))}
      </svg>
      {legenda && (
        <div className="tn-mapa-leg">
          {regioes.filter((r) => r.n).sort((a, b) => b.n - a.n).map((r) => (
            <div key={r.r} className="tn-mapa-r">
              <b>{r.r} · {r.n}</b>
              <Barras itens={r.ufs} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// slides

function Cabecalho({ titulo, n }: { titulo: React.ReactNode; n?: N }) {
  return (
    <div className="tn-cab">
      <span className="tn-cab-t">{titulo}</span>
      {n && <span className="tn-cab-m">{n.mesCurto} {n.ano}</span>}
    </div>
  );
}
function Marca() {
  return <div className="tn-marca"><LogoMark color={VERMELHO} size={34} /><span>TAKEDA<small>DESIGN</small></span></div>;
}

function SlideResumo({ n }: { n: N }) {
  return (
    <div className="tn-s tn-resumo">
      <div className="tn-res-topo">
        <div className="tn-marca mini"><LogoMark color={VERMELHO} size={26} /><span>TAKEDA<small>DESIGN</small></span></div>
        <h2><em>EM NÚMEROS</em> <small>{n.mesCurto} {n.ano}</small></h2>
      </div>
      <div className="tn-grid">
        <section className="tn-dest">
          <p><em>+{fmtN(n.destaques.total / 1e6, 1)}M m²</em> PROJETADOS EM ARQUITETURA PAISAGÍSTICA</p>
          <p><em>+{n.destaques.bim.n} PROJETOS</em> EM <em>BIM</em><br />{fmtN(n.destaques.bim.m2 / 1e6, 1)}M m² PROJETADOS</p>
          <p><em>+{n.destaques.cad.n} PROJETOS</em> EM <em>CAD</em><br />{fmtN(n.destaques.cad.m2 / 1e6, 1)}M m² PROJETADOS</p>
          <p><em>+{n.destaques.charrette.n} PROJETOS</em> REALIZADOS COM METODOLOGIA <em>CHARRETTE</em><br />{fmtN(n.destaques.charrette.m2 / 1e6, 1)}M m² PROJETADOS</p>
        </section>
        <section className="tn-ativos">
          <h3>ATIVOS E <em>CONCLUÍDOS</em></h3>
          <div className="tn-ativos-in">
            <Rosca concl={n.concluidos} ativos={n.ativos} />
            <Barras itens={n.porEquipe.map((e) => ({ k: e.k, v: e.v + e.concl }))} rotulo={(k) => k.toUpperCase()} />
          </div>
        </section>
        <section className="tn-col4">
          <h3>PROJETOS NO TEMPO</h3>
          <Linha itens={n.anos} />
          <h3>TIPOS DE PROJETO</h3>
          <Barras itens={n.tipos} cor={VERMELHO} rotulo={(k) => k.toUpperCase()} />
          <h3>TIPOLOGIAS</h3>
          <Barras itens={n.tipologias} cor={VERMELHO} rotulo={(k) => k.toUpperCase()} />
        </section>
        <section className="tn-fases">
          <h3>PROJETOS POR FASE</h3>
          <Barras itens={n.fases} cor="#e3e1e0" rotulo={(k) => (k === "(sem fase)" ? "Sem fase" : k)} dentro />
        </section>
        <section className="tn-brasil">
          <h3>NO BRASIL</h3>
          <MapaRegioes regioes={n.regioes} />
        </section>
        <section className="tn-area">
          <h3>ÁREA INTERVENÇÃO PAISAGÍSTICA</h3>
          <Pizza itens={n.areaEquipe} />
        </section>
      </div>
    </div>
  );
}

function SlideCapa({ n }: { n: N }) {
  return (
    <div className="tn-s tn-capa">
      <div className="tn-capa-faixa"><LogoMark color="#fff" size={120} /></div>
      <div className="tn-capa-txt">
        <h1>DADOS GERENCIAIS<br />DOS PROJETOS<br />ATIVOS</h1>
        <p>{n.mes.toUpperCase()} {n.ano}</p>
      </div>
      <Marca />
    </div>
  );
}

function SlideBarras({ titulo, itens, cor = VERMELHO, rotulo, n }: { titulo: React.ReactNode; itens: Item[]; cor?: string; rotulo?: (k: string) => string; n: N }) {
  return (
    <div className={`tn-s tn-padrao${itens.length > 8 ? " muitos" : ""}`}>
      <Cabecalho titulo={titulo} n={n} />
      <div className="tn-corpo"><Barras itens={itens} cor={cor} rotulo={rotulo} dentro /></div>
      <Marca />
    </div>
  );
}

function SlideTexto({ titulo, linhas, n }: { titulo: string; linhas: React.ReactNode[]; n: N }) {
  return (
    <div className="tn-s tn-texto">
      <div className="tn-cab vermelho"><span className="tn-cab-t">{titulo}</span><span className="tn-cab-m">{n.mesCurto} {n.ano}</span></div>
      <div className="tn-texto-in">{linhas.map((l, i) => <p key={i}>{l}</p>)}</div>
      <Marca />
    </div>
  );
}

function SlideNacional({ n }: { n: N }) {
  return (
    <div className="tn-s tn-padrao">
      <Cabecalho titulo={<span style={{ color: VERMELHO }}>TAKEDA EM NÍVEL NACIONAL</span>} n={n} />
      <div className="tn-corpo"><MapaRegioes regioes={n.regioes} legenda /></div>
      {n.semUf > 0 && <p className="tn-nota">{n.semUf} projeto(s) ativo(s) sem estado identificado no nome.</p>}
      <Marca />
    </div>
  );
}

function SlideArea({ n }: { n: N }) {
  return (
    <div className="tn-s tn-padrao">
      <Cabecalho titulo="ÁREA INTERVENÇÃO PAISAGÍSTICA" n={n} />
      <div className="tn-corpo centro"><div style={{ width: "62%" }}><Pizza itens={n.areaEquipe} /></div></div>
      <Marca />
    </div>
  );
}

function SlideAtivos({ n }: { n: N }) {
  return (
    <div className="tn-s tn-padrao">
      <Cabecalho titulo={<>PROJETOS {n.ano} <span style={{ color: "#8a8a8a" }}>ATIVOS</span> E <span style={{ color: VERMELHO }}>CONCLUÍDOS</span></>} />
      <div className="tn-corpo dois">
        <div><h3 className="tn-sub">GERAL</h3><Rosca concl={n.concluidos} ativos={n.ativos} /></div>
        <div>
          <h3 className="tn-sub">POR EQUIPE</h3>
          <div className="tn-barras">
            {n.porEquipe.map((e) => {
              const max = Math.max(1, ...n.porEquipe.map((x) => x.v + x.concl));
              return (
                <div key={e.k} className="tn-b">
                  <span className="tn-b-l">{e.k.toUpperCase()}</span>
                  <span className="tn-b-t">
                    <span className="tn-b-bar" style={{ width: `${(e.concl / max) * 100}%`, background: "#e05a5a" }} />
                    <span className="tn-b-bar" style={{ width: `${(e.v / max) * 100}%`, background: CINZA }} />
                    <b className="tn-b-v">{e.v + e.concl}</b>
                  </span>
                </div>
              );
            })}
          </div>
          <p className="tn-leg"><i style={{ background: "#e05a5a" }} /> Concluídos <i style={{ background: CINZA }} /> Ativos</p>
        </div>
      </div>
      <Marca />
    </div>
  );
}

function SlideEscala({ n }: { n: N }) {
  const lab = (k: string) => (k === "Sem" ? "s/ tam." : k);
  const Mini = ({ itens, grande = false }: { itens: Item[]; grande?: boolean }) => {
    const max = Math.max(1, ...itens.map((i) => i.v));
    return (
      <div className={`tn-colunas${grande ? " grande" : ""}`}>
        {itens.map((i) => (
          <div key={i.k} className="tn-col"><b>{i.v}</b><span style={{ height: `${(i.v / max) * 100}%` }} /><small>{lab(i.k)}</small></div>
        ))}
      </div>
    );
  };
  return (
    <div className="tn-s tn-padrao tn-escala">
      <Cabecalho titulo="PROJETOS POR ESCALA" n={n} />
      <div className="tn-escala-in">
        <div>
          <p className="tn-escala-leg"><em>PROJETOS P</em> – até 2.000 m²<br /><em>PROJETOS M</em> – de 2.000 m² a 10.000 m²<br /><em>PROJETOS G</em> – acima de 10.000 m²</p>
          <h3 className="tn-sub">ESCRITÓRIO TAKEDA</h3>
          <Mini itens={n.escala} grande />
        </div>
        <div className="tn-escala-eq">
          {n.escalaEquipe.map((e) => <div key={e.k}><h4>{e.k.toUpperCase()}</h4><Mini itens={e.itens} /></div>)}
        </div>
      </div>
      <Marca />
    </div>
  );
}

function SlideTempo({ n }: { n: N }) {
  return (
    <div className="tn-s tn-padrao">
      <Cabecalho titulo="PROJETOS AO LONGO DO TEMPO" n={n} />
      <div className="tn-corpo"><Linha itens={n.anos} /></div>
      <p className="tn-nota">Projetos por ano de início (ano no código do projeto), histórico completo.</p>
      <Marca />
    </div>
  );
}

function SlideFim() {
  return <div className="tn-s tn-fim"><LogoMark color={VERMELHO} size={160} /><div className="tn-fim-t">TAKEDA<small>DESIGN</small></div></div>;
}

// ---------------------------------------------------------------------------------------------------------------

export function EmNumeros({ dados }: { dados: PT[] }) {
  const n = useNumeros(dados);
  const slides = useMemo(() => [
    { k: "capa", t: "Capa", el: <SlideCapa n={n} /> },
    { k: "resumo", t: "Takeda em Números", el: <SlideResumo n={n} /> },
    { k: "coord", t: "Projetos ativos por coordenador", el: <SlideBarras n={n} titulo="PROJETOS ATIVOS POR COORDENADOR" itens={n.porCoord} /> },
    { k: "nacional", t: "Takeda em nível nacional", el: <SlideNacional n={n} /> },
    { k: "area", t: "Área de intervenção", el: <SlideArea n={n} /> },
    { k: "cad", t: "Sistema tradicional CAD", el: <SlideTexto n={n} titulo="SISTEMA TRADICIONAL CAD" linhas={[<>MAIS DE <em>{n.destaques.cad.n} PROJETOS</em><br />EXECUTADOS EM <em>CAD</em></>, <>CERCA DE <em>{fmtN(n.destaques.cad.m2 / 1e6, 1)}M M²</em><br />PROJETADOS</>]} /> },
    { k: "bim", t: "Metodologia BIM", el: <SlideTexto n={n} titulo="METODOLOGIA BIM" linhas={[<>MAIS DE <em>{n.destaques.bim.n} PROJETOS</em><br />DESENVOLVIDOS EM <em>BIM</em></>, <>CERCA DE <em>{fmtN(n.destaques.bim.m2 / 1e6, 1)}M M²</em><br />PROJETADOS</>]} /> },
    { k: "charrette", t: "Metodologia Charrette", el: <SlideTexto n={n} titulo="METODOLOGIA CHARRETTE" linhas={[<>MAIS DE <em>{n.destaques.charrette.n} PROJETOS</em><br />REALIZADOS COM <em>CHARRETTE</em></>, <>CERCA DE <em>{fmtN(n.destaques.charrette.m2 / 1e6, 1)}M M²</em><br />PROJETADOS</>]} /> },
    { k: "fases", t: "Fases dos projetos ativos", el: <SlideBarras n={n} titulo="FASES PROJETOS ATIVOS" itens={n.fases} rotulo={(k) => (k === "(sem fase)" ? "Sem fase" : k)} /> },
    { k: "ativos", t: "Ativos e concluídos", el: <SlideAtivos n={n} /> },
    { k: "escala", t: "Projetos por escala", el: <SlideEscala n={n} /> },
    { k: "tipos", t: "Nossos tipos de projetos", el: <SlideBarras n={n} titulo="NOSSOS TIPOS DE PROJETOS" itens={n.tipos} rotulo={(k) => k.toUpperCase()} /> },
    { k: "tipologias", t: "Nossas tipologias", el: <SlideBarras n={n} titulo="NOSSAS TIPOLOGIAS DE PROJETO" itens={n.tipologias} rotulo={(k) => k.toUpperCase()} /> },
    { k: "tempo", t: "Projetos ao longo do tempo", el: <SlideTempo n={n} /> },
    { k: "fim", t: "Encerramento", el: <SlideFim /> },
  ], [n]);

  const [aberto, setAberto] = useState<number | null>(null);
  const palco = useRef<HTMLDivElement>(null);
  const ir = useCallback((d: number) => setAberto((i) => (i == null ? i : Math.min(slides.length - 1, Math.max(0, i + d)))), [slides.length]);
  const fechar = useCallback(() => {
    setAberto(null);
    if (typeof document !== "undefined" && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    if (aberto == null) return;
    const tecla = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); ir(1); }
      else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); ir(-1); }
      else if (e.key === "Home") setAberto(0);
      else if (e.key === "Escape") fechar();
    };
    const saiuTelaCheia = () => { if (!document.fullscreenElement) setAberto(null); };
    window.addEventListener("keydown", tecla);
    document.addEventListener("fullscreenchange", saiuTelaCheia);
    return () => { window.removeEventListener("keydown", tecla); document.removeEventListener("fullscreenchange", saiuTelaCheia); };
  }, [aberto, ir, fechar]);

  const apresentar = (i: number) => {
    setAberto(i);
    requestAnimationFrame(() => palco.current?.requestFullscreen?.().catch(() => {}));
  };

  return (
    <>
      <div className="tn-acoes">
        <button className="btn-primary" style={{ width: "auto", padding: "9px 18px" }} onClick={() => apresentar(0)}>▶ Apresentar</button>
        <span className="tn-dica">Tela cheia · setas ← → para navegar · Esc para sair</span>
      </div>

      <div className="tn-quadro">{slides[1].el}</div>

      <h3 className="tn-lista-t">Slides da apresentação</h3>
      <div className="tn-miniaturas">
        {slides.map((s, i) => (
          <button key={s.k} className="tn-mini" onClick={() => apresentar(i)} title={`Apresentar a partir de: ${s.t}`}>
            <div className="tn-mini-in" aria-hidden>{s.el}</div>
            <span>{i + 1}. {s.t}</span>
          </button>
        ))}
      </div>

      <div ref={palco} className={`tn-palco${aberto != null ? " aberto" : ""}`}>
        {aberto != null && (
          <>
            <div className="tn-palco-slide">{slides[aberto].el}</div>
            <div className="tn-nav">
              <button onClick={() => ir(-1)} disabled={aberto === 0} aria-label="Slide anterior">‹</button>
              <button onClick={() => setAberto(0)} aria-label="Primeiro slide">⌂</button>
              <span>{aberto + 1} / {slides.length}</span>
              <button onClick={() => ir(1)} disabled={aberto === slides.length - 1} aria-label="Próximo slide">›</button>
              <button onClick={fechar} aria-label="Sair da apresentação">✕</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
