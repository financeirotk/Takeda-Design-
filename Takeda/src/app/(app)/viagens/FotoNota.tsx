"use client";

import { useEffect, useRef, useState } from "react";
import { carregarFoto, detectarBorda, escanear, ordenar, QUAD_INTEIRO, type Quad } from "@/lib/scanner";
import { comprimirImagem } from "@/lib/viagens";

export type NotaEscolhida = { blob: Blob; nome: string } | null;
type Modo = "scan" | "original";

/** Escolha da foto da nota com efeito de scanner (recorte, perspectiva e contraste), feito no próprio celular. */
export function FotoNota({ temAtual, onChange, onOcupado }: {
  temAtual: boolean; onChange: (n: NotaEscolhida) => void; onOcupado?: (b: boolean) => void;
}) {
  const inp = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null);
  const [quad, setQuad] = useState<Quad>(QUAD_INTEIRO);
  const [achou, setAchou] = useState(true);
  const [modo, setModo] = useState<Modo>("scan");
  const [prev, setPrev] = useState<string | null>(null);
  const [ocupado, setOcupadoLocal] = useState(false);
  const [ajustando, setAjustando] = useState(false);

  const setOcupado = (b: boolean) => { setOcupadoLocal(b); onOcupado?.(b); };
  const trocarPrev = (b: Blob | null) => setPrev(b ? URL.createObjectURL(b) : null);
  useEffect(() => () => { if (prev) URL.revokeObjectURL(prev); }, [prev]); // libera a prévia anterior

  async function gerar(c: HTMLCanvasElement, q: Quad, m: Modo, f: File) {
    setOcupado(true);
    await new Promise((r) => setTimeout(r, 30)); // deixa a tela mostrar "Preparando…"
    let blob: Blob | null = null;
    try { blob = m === "scan" ? await escanear(c, q) : await comprimirImagem(f); } catch { blob = null; }
    if (!blob) { blob = await comprimirImagem(f); setModo("original"); }
    trocarPrev(blob);
    onChange({ blob, nome: f.name });
    setOcupado(false);
  }

  async function escolher(f: File | null) {
    setArquivo(f); setSrc(null); setAjustando(false); setAchou(true); setModo("scan"); trocarPrev(null);
    if (!f) return onChange(null);
    if (!f.type.startsWith("image/")) return onChange({ blob: f, nome: f.name }); // PDF vai como está
    setOcupado(true);
    const c = await carregarFoto(f);
    if (!c) { // formato que o navegador não abre (ex.: HEIC no computador): vai a original
      setModo("original"); setOcupado(false);
      return onChange({ blob: f, nome: f.name });
    }
    const q = detectarBorda(c);
    setSrc(c); setQuad(q ?? QUAD_INTEIRO); setAchou(!!q);
    await gerar(c, q ?? QUAD_INTEIRO, "scan", f);
  }

  function mudarModo(m: Modo) {
    if (!src || !arquivo || m === modo) return;
    setModo(m); gerar(src, quad, m, arquivo);
  }

  return (
    <div className="vg-nota">
      <input ref={inp} type="file" accept="image/*,application/pdf" hidden
        onChange={(e) => { escolher(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      {!arquivo ? (
        <button type="button" className="vg-foto" onClick={() => inp.current?.click()}>
          <span style={{ fontSize: 26 }}>📷</span>
          <span style={{ fontSize: 14 }}>{temAtual ? "Trocar a foto da nota" : "Foto da nota fiscal (tirar foto ou escolher arquivo)"}</span>
        </button>
      ) : (
        <div className="vg-nota-box">
          <div className="vg-nota-prev">
            {ocupado ? <span className="vg-nota-msg">Preparando a foto…</span>
              // eslint-disable-next-line @next/next/no-img-element
              : prev ? <img src={prev} alt="Prévia da nota" />
              : <span className="vg-nota-msg">📄 {arquivo.name}</span>}
          </div>
          <div className="vg-nota-lado">
            {src && (
              <div className="vg-seg">
                <button type="button" className={modo === "scan" ? "on" : ""} onClick={() => mudarModo("scan")} disabled={ocupado}>Escaneada</button>
                <button type="button" className={modo === "original" ? "on" : ""} onClick={() => mudarModo("original")} disabled={ocupado}>Foto original</button>
              </div>
            )}
            {src && modo === "scan" && !achou && !ocupado && (
              <p className="vg-nota-dica">Não achei as bordas da nota, então usei a foto inteira. Para recortar, toque em “Ajustar recorte”.</p>
            )}
            {!src && arquivo.type.startsWith("image/") && !ocupado && (
              <p className="vg-nota-dica">Este formato de foto não pôde ser tratado aqui. Vai a foto original.</p>
            )}
            <div className="vg-nota-botoes">
              {src && modo === "scan" && <button type="button" className="vg-btn" onClick={() => setAjustando(true)} disabled={ocupado}>Ajustar recorte</button>}
              <button type="button" className="vg-btn" onClick={() => inp.current?.click()} disabled={ocupado}>Trocar foto</button>
              <button type="button" className="vg-btn perigo" onClick={() => escolher(null)} disabled={ocupado}>Remover</button>
            </div>
            {src && modo === "scan" && <p className="vg-nota-dica">Confira se o valor e a data estão legíveis. Se não estiverem, use a foto original.</p>}
          </div>
        </div>
      )}
      {ajustando && src && arquivo && (
        <AjusteRecorte src={src} quad={quad} onCancelar={() => setAjustando(false)}
          onAplicar={(q) => { setAjustando(false); setQuad(q); setAchou(true); gerar(src, q, "scan", arquivo); }} />
      )}
    </div>
  );
}

/** Tela para arrastar os 4 cantos da nota. */
function AjusteRecorte({ src, quad, onAplicar, onCancelar }: {
  src: HTMLCanvasElement; quad: Quad; onAplicar: (q: Quad) => void; onCancelar: () => void;
}) {
  const [q, setQ] = useState<Quad>(quad);
  const [url, setUrl] = useState<string | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const arrastando = useRef<number | null>(null);

  useEffect(() => {
    let u: string | null = null;
    src.toBlob((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u); } }, "image/jpeg", 0.85);
    const corpo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { if (u) URL.revokeObjectURL(u); document.body.style.overflow = corpo; };
  }, [src]);

  function mover(e: React.PointerEvent) {
    const i = arrastando.current;
    if (i === null || !caixa.current) return;
    const r = caixa.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setQ((v) => v.map((p, k) => (k === i ? { x, y } : p)) as Quad);
  }

  const pontos = q.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <div className="vg-ajuste" role="dialog" aria-label="Ajustar recorte da nota">
      <p className="vg-ajuste-tit">Arraste as 4 bolinhas até os cantos da nota</p>
      <div className="vg-ajuste-area">
        {url ? (
          <div className="vg-ajuste-img" ref={caixa} onPointerMove={mover} onPointerUp={() => (arrastando.current = null)} onPointerCancel={() => (arrastando.current = null)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" draggable={false} style={{ aspectRatio: `${src.width} / ${src.height}` }} />
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
              <path d={`M0 0H1V1H0Z M${pontos.split(" ").join(" L")} Z`} fill="rgba(0,0,0,.45)" fillRule="evenodd" />
              <polygon points={pontos} fill="none" stroke="#00b4d8" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            {q.map((p, i) => (
              <span key={i} className="vg-ajuste-canto" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                onPointerDown={(e) => { e.preventDefault(); arrastando.current = i; caixa.current?.setPointerCapture(e.pointerId); }} />
            ))}
          </div>
        ) : <span className="vg-nota-msg" style={{ color: "#fff" }}>Abrindo…</span>}
      </div>
      <div className="vg-ajuste-acoes">
        <button type="button" className="vg-btn" onClick={onCancelar}>Cancelar</button>
        <button type="button" className="vg-btn" onClick={() => setQ(QUAD_INTEIRO)}>Foto inteira</button>
        <button type="button" className="vg-btn prim" onClick={() => onAplicar(ordenar(q))}>Aplicar recorte</button>
      </div>
    </div>
  );
}
