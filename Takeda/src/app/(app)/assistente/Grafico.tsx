"use client";

import type { Grafico as G } from "@/lib/assistente/ferramentas";
import { baixarCSV } from "@/lib/viagens";

const PALETA = ["#3e6fa3", "#59a14f", "#e9c46a", "#e15759", "#b07aa1", "#a9805f", "#76b7b2", "#9c9c9c"];
const fmt = (v: number, u?: string) => {
  if (u === "R$") return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v >= 1000 ? 0 : 2 });
  const t = v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 100 ? 0 : 1 });
  return u ? `${t} ${u}` : t;
};
const curto = (v: number, u?: string) => {
  const a = Math.abs(v);
  const t = a >= 1e6 ? `${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : a >= 1e4 ? `${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return u === "R$" ? `R$ ${t}` : t;
};

export function Grafico({ g }: { g: G }) {
  const csv = () => baixarCSV(`${g.titulo.replace(/[^\w\- ]+/g, "").slice(0, 60) || "grafico"}.csv`,
    [["", ...g.series.map((s) => s.nome)], ...g.categorias.map((c, i) => [c, ...g.series.map((s) => s.valores[i] ?? 0)])]);
  return (
    <figure className="as-graf">
      <figcaption>
        <b>{g.titulo}</b>
        <button className="as-mini" onClick={csv}>Baixar planilha</button>
      </figcaption>
      {g.tipo === "tabela" ? <Tabela g={g} /> : g.tipo === "rosca" ? <Rosca g={g} /> : g.tipo === "barras_h" ? <BarrasH g={g} /> : <Cartesiano g={g} />}
      {g.series.length > 1 && g.tipo !== "tabela" && (
        <div className="as-leg">{g.series.map((s, i) => <span key={s.nome}><i style={{ background: PALETA[i % PALETA.length] }} />{s.nome}</span>)}</div>
      )}
      <div className="as-fonte">Fonte: {g.fonte}</div>
    </figure>
  );
}

function Tabela({ g }: { g: G }) {
  return (
    <div className="as-tab-wrap">
      <table className="as-tab">
        <thead><tr><th></th>{g.series.map((s) => <th key={s.nome} className="n">{s.nome}</th>)}</tr></thead>
        <tbody>{g.categorias.map((c, i) => <tr key={c + i}><td>{c}</td>{g.series.map((s) => <td key={s.nome} className="n">{fmt(s.valores[i] ?? 0, g.unidade)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function BarrasH({ g }: { g: G }) {
  const s = g.series[0];
  const max = Math.max(...s.valores, 0) || 1;
  return (
    <div className="as-bh">
      {g.categorias.map((c, i) => (
        <div key={c + i} className="lin">
          <span className="rot" title={c}>{c}</span>
          <span className="trilho"><i style={{ width: `${(Math.max(0, s.valores[i]) / max) * 100}%`, background: PALETA[0] }} /></span>
          <span className="val">{fmt(s.valores[i] ?? 0, g.unidade)}</span>
        </div>
      ))}
    </div>
  );
}

function Rosca({ g }: { g: G }) {
  const vals = g.series[0].valores.map((v) => Math.max(0, v));
  const tot = vals.reduce((a, b) => a + b, 0) || 1;
  const R = 70, r = 44, c = 90;
  let ang = -Math.PI / 2;
  const fatias = vals.map((v, i) => {
    const a0 = ang, a1 = ang + (v / tot) * Math.PI * 2; ang = a1;
    const grande = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, raio: number) => `${c + raio * Math.cos(rad)} ${c + raio * Math.sin(rad)}`;
    const d = v >= tot ? `M ${p(0, R)} A ${R} ${R} 0 1 1 ${p(Math.PI - 0.0001, R)} A ${R} ${R} 0 1 1 ${p(0, R)} M ${p(0, r)} A ${r} ${r} 0 1 0 ${p(Math.PI, r)} A ${r} ${r} 0 1 0 ${p(0, r)} Z`
      : `M ${p(a0, R)} A ${R} ${R} 0 ${grande} 1 ${p(a1, R)} L ${p(a1, r)} A ${r} ${r} 0 ${grande} 0 ${p(a0, r)} Z`;
    return <path key={i} d={d} fill={PALETA[i % PALETA.length]} fillRule="evenodd" />;
  });
  return (
    <div className="as-rosca">
      <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label={g.titulo}>{fatias}</svg>
      <ul>{g.categorias.map((cat, i) => (
        <li key={cat + i}><i style={{ background: PALETA[i % PALETA.length] }} />{cat}<b>{fmt(vals[i], g.unidade)} · {((vals[i] / tot) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</b></li>
      ))}</ul>
    </div>
  );
}

function Cartesiano({ g }: { g: G }) {
  const W = 720, H = 280, E = 56, B = 54, T = 14, D = 12;
  const n = g.categorias.length;
  const empilha = g.tipo === "barras_empilhadas";
  const totais = g.categorias.map((_, i) => g.series.reduce((a, s) => a + Math.max(0, s.valores[i] ?? 0), 0));
  const bruto = Math.max(...(empilha ? totais : g.series.flatMap((s) => s.valores)), 0) || 1;
  // topo "redondo" (1, 2, 2,5, 5 × 10^k) para as marcações do eixo ficarem legíveis
  const pot = Math.pow(10, Math.floor(Math.log10(bruto / 4)));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p * 4 >= bruto) ?? pot * 10;
  const max = passo * 4;
  const min = g.tipo === "linhas" ? Math.min(0, ...g.series.flatMap((s) => s.valores)) : 0;
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  const larg = (W - E - D) / Math.max(n, 1);
  const x = (i: number) => E + larg * i + larg / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => min + (max - min) * t);
  const passoRot = Math.ceil(n / 14);
  const grupos = g.series.length;
  return (
    <div className="as-cart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={g.titulo}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={E} x2={W - D} y1={y(t)} y2={y(t)} stroke="#e6e6e6" />
            <text x={E - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6b6b6b">{curto(t, g.unidade)}</text>
          </g>
        ))}
        {g.tipo === "linhas" ? g.series.map((s, si) => (
          <g key={s.nome}>
            <polyline fill="none" stroke={PALETA[si % PALETA.length]} strokeWidth="2.2" strokeLinejoin="round" points={s.valores.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {s.valores.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={PALETA[si % PALETA.length]}><title>{`${g.categorias[i]} · ${s.nome}: ${fmt(v, g.unidade)}`}</title></circle>)}
          </g>
        )) : g.categorias.map((cat, i) => {
          if (empilha) {
            let base = 0;
            return <g key={i}>{g.series.map((s, si) => {
              const v = Math.max(0, s.valores[i] ?? 0); const y0 = y(base), y1 = y(base + v); base += v;
              return <rect key={si} x={x(i) - larg * 0.34} width={larg * 0.68} y={y1} height={Math.max(0, y0 - y1)} fill={PALETA[si % PALETA.length]}><title>{`${cat} · ${s.nome}: ${fmt(v, g.unidade)}`}</title></rect>;
            })}</g>;
          }
          const lb = (larg * 0.72) / grupos;
          return <g key={i}>{g.series.map((s, si) => {
            const v = s.valores[i] ?? 0;
            return <rect key={si} x={x(i) - larg * 0.36 + lb * si} width={Math.max(1, lb - 1)} y={y(Math.max(0, v))} height={Math.abs(y(0) - y(v))} fill={PALETA[si % PALETA.length]} rx="2"><title>{`${cat} · ${s.nome}: ${fmt(v, g.unidade)}`}</title></rect>;
          })}</g>;
        })}
        {g.categorias.map((cat, i) => i % passoRot === 0 && (
          <text key={i} x={x(i)} y={H - B + 16} fontSize="11" fill="#555" textAnchor={n > 8 ? "end" : "middle"} transform={n > 8 ? `rotate(-35 ${x(i)} ${H - B + 16})` : undefined}>
            {cat.length > 16 ? cat.slice(0, 15) + "…" : cat}
          </text>
        ))}
      </svg>
    </div>
  );
}
