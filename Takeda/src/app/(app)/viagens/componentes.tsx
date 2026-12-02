"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  brl, dataBR, lerValor, comprimirImagem, extensao, resumo, ITEM, PAGTO,
  type Categoria, type Despesa,
} from "@/lib/viagens";

export function useCategorias() {
  const [cats, setCats] = useState<Categoria[]>([]);
  useEffect(() => {
    createClient().from("despesa_categorias").select("codigo,nome,limite_unitario,unidade,ordem").eq("ativo", true).order("ordem")
      .then(({ data }) => setCats((data ?? []) as Categoria[]));
  }, []);
  return cats;
}

/** Links temporários (1h) para as fotos privadas. */
export function useUrls(paths: (string | null)[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const chave = paths.filter(Boolean).sort().join("|");
  useEffect(() => {
    const ps = chave ? chave.split("|") : [];
    const faltam = ps.filter((p) => !urls[p]);
    if (!faltam.length) return;
    createClient().storage.from("comprovantes").createSignedUrls(faltam, 3600).then(({ data }) => {
      if (!data) return;
      setUrls((u) => { const n = { ...u }; data.forEach((d) => { if (d.path && d.signedUrl) n[d.path] = d.signedUrl; }); return n; });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  return urls;
}
export const ehPdf = (p: string | null) => !!p && p.toLowerCase().endsWith(".pdf");

export function Visor({ url, pdf, titulo, onClose }: { url: string; pdf: boolean; titulo: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="vg-visor" onClick={onClose}>
      {pdf ? <iframe src={url} title={titulo} onClick={(e) => e.stopPropagation()} /> :
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={titulo} onClick={(e) => e.stopPropagation()} />}
      <div className="barra" onClick={(e) => e.stopPropagation()}>
        <span>{titulo}</span>
        <a href={url} target="_blank" rel="noreferrer">Abrir original</a>
        <button onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

export function Thumb({ path, url, onOpen }: { path: string | null; url?: string; onOpen: () => void }) {
  if (!path) return <div className="vg-thumb falta" title="Sem comprovante">sem<br />nota</div>;
  return (
    <button className="vg-thumb" onClick={onOpen} title="Ver comprovante">
      {ehPdf(path) ? "PDF" : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" />
      ) : "…"}
    </button>
  );
}

export function ResumoCards({ despesas, adiantamento, cats }: { despesas: Despesa[]; adiantamento: number; cats: Categoria[] }) {
  const r = resumo(despesas, adiantamento, cats);
  return (
    <div className="vg-resumo">
      <div className="card"><div className="l">Total gasto</div><div className="v">{brl(r.total)}</div><div className="s">{despesas.filter((d) => d.status_item !== "recusada").length} lançamentos</div></div>
      <div className="card"><div className="l">Pago do próprio bolso</div><div className="v">{brl(r.proprio)}</div><div className="s">Cartão da empresa: {brl(r.cartao)}</div></div>
      <div className="card"><div className="l">Adiantamento</div><div className="v">{brl(Number(adiantamento))}</div></div>
      <div className="card">
        <div className="l">{r.saldo > 0 ? "A receber da empresa" : r.saldo < 0 ? "A devolver à empresa" : "Saldo"}</div>
        <div className={`v ${r.saldo > 0 ? "pos" : r.saldo < 0 ? "neg" : ""}`}>{brl(Math.abs(r.saldo))}</div>
        <div className="s">próprio bolso − adiantamento</div>
      </div>
    </div>
  );
}

export function Limites({ despesas, cats }: { despesas: Despesa[]; cats: Categoria[] }) {
  const r = resumo(despesas, 0, cats);
  if (!r.limites.length) return null;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-t">Limites <small>· os valores se compensam dentro da categoria</small></div>
      {r.limites.map((l) => (
        <div key={l.cat.codigo} className={`vg-limite${l.excesso > 0 ? " estourou" : ""}`}>
          <span>{l.cat.nome}: {l.n} × {brl(Number(l.cat.limite_unitario))} = {brl(l.permitido)} permitidos</span>
          <b>{brl(l.gasto)}{l.excesso > 0 ? ` · ${brl(l.excesso)} acima` : ""}</b>
          <div className="trilho"><i style={{ width: `${Math.min(100, (l.gasto / (l.permitido || 1)) * 100)}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

/** Lista de despesas agrupada por dia. */
export function ListaDespesas({ despesas, cats, urls, onVer, acoes }: {
  despesas: Despesa[]; cats: Categoria[]; urls: Record<string, string>;
  onVer: (d: Despesa) => void; acoes?: (d: Despesa) => React.ReactNode;
}) {
  const nomeCat = (c: string) => cats.find((x) => x.codigo === c)?.nome ?? c;
  const dias = useMemo(() => {
    const m = new Map<string, Despesa[]>();
    [...despesas].sort((a, b) => a.data.localeCompare(b.data)).forEach((d) => m.set(d.data, [...(m.get(d.data) ?? []), d]));
    return [...m.entries()];
  }, [despesas]);
  if (!despesas.length) return <p style={{ color: "var(--ink-soft)", margin: "6px 0" }}>Nenhuma despesa lançada ainda.</p>;
  return (
    <div className="vg-itens">
      {dias.map(([dia, ds]) => (
        <div key={dia}>
          <div className="vg-dia">{new Date(dia + "T12:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}</div>
          {ds.map((d) => {
            const st = ITEM[d.status_item];
            const a = acoes?.(d);
            return (
              <div key={d.id} className={`vg-item ${d.status_item}`}>
                <Thumb path={d.comprovante_path} url={d.comprovante_path ? urls[d.comprovante_path] : undefined} onOpen={() => onVer(d)} />
                <div style={{ minWidth: 0 }}>
                  <div className="t">{nomeCat(d.categoria)}{d.descricao ? ` · ${d.descricao}` : ""}</div>
                  <div className="d">{PAGTO[d.forma_pagamento]}</div>
                  {d.status_item === "recusada" && d.motivo_recusa && <div className="recusa">Recusada: {d.motivo_recusa}</div>}
                </div>
                <div className="val">{brl(Number(d.valor))}<small><span className="badge" style={{ color: st.c, background: st.bg }}>{st.t}</span></small></div>
                {a && <div className="vg-item-acoes">{a}</div>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Formulário de lançamento (novo ou edição), com foto da nota. */
export function FormDespesa({ cats, viagemId, userId, participanteId, dataPadrao, editar, onSalvo, onCancelar }: {
  cats: Categoria[]; viagemId: string; userId: string; participanteId: string; dataPadrao: string;
  editar?: Despesa | null; onSalvo: () => void; onCancelar?: () => void;
}) {
  const [data, setData] = useState(editar?.data ?? dataPadrao);
  const [categoria, setCategoria] = useState(editar?.categoria ?? "refeicao");
  const [descricao, setDescricao] = useState(editar?.descricao ?? "");
  const [valor, setValor] = useState(editar ? String(editar.valor).replace(".", ",") : "");
  const [forma, setForma] = useState<Despesa["forma_pagamento"]>(editar?.forma_pagamento ?? "proprio");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const inp = useRef<HTMLInputElement>(null);
  const cat = cats.find((c) => c.codigo === categoria);

  function escolher(f: File | null) {
    setArquivo(f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault(); setErro("");
    const v = lerValor(valor);
    if (!(v > 0)) return setErro("Informe o valor (ex.: 52,90).");
    if (!data) return setErro("Informe a data.");
    if (!arquivo && !editar?.comprovante_path && !confirm("Salvar sem a foto da nota? Você pode anexar depois.")) return;
    setSalvando(true);
    const sb = createClient();
    let path = editar?.comprovante_path ?? null;
    if (arquivo) {
      const b = await comprimirImagem(arquivo);
      const novo = `${viagemId}/${userId}/${crypto.randomUUID()}.${extensao(b, arquivo.name)}`;
      const { error } = await sb.storage.from("comprovantes").upload(novo, b, { contentType: b.type || arquivo.type || undefined });
      if (error) { setSalvando(false); return setErro("Não consegui enviar a foto: " + error.message); }
      if (path) await sb.storage.from("comprovantes").remove([path]);
      path = novo;
    }
    const linha = { data, categoria, descricao: descricao.trim() || null, valor: v, forma_pagamento: forma, comprovante_path: path };
    const { error } = editar
      ? await sb.from("viagem_despesas").update(linha).eq("id", editar.id)
      : await sb.from("viagem_despesas").insert({ ...linha, participante_id: participanteId });
    setSalvando(false);
    if (error) return setErro(error.message);
    if (!editar) { setDescricao(""); setValor(""); escolher(null); }
    onSalvo();
  }

  return (
    <form className="vg-form" onSubmit={salvar}>
      <div className="full">
        <label className="vg-foto" onClick={() => inp.current?.click()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="" /> : <span style={{ fontSize: 26 }}>📷</span>}
          <span style={{ fontSize: 14 }}>
            {arquivo ? arquivo.name : editar?.comprovante_path ? "Trocar a foto da nota" : "Foto da nota fiscal (tirar foto ou escolher arquivo)"}
          </span>
          <input ref={inp} type="file" accept="image/*,application/pdf" onChange={(e) => escolher(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <div>
        <label>Data</label>
        <input type="date" value={data} onChange={(e) => setData(e.target.value)} required />
      </div>
      <div>
        <label>Valor (R$)</label>
        <input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} required />
      </div>
      <div>
        <label>Categoria</label>
        <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          {cats.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}{c.limite_unitario ? ` (até ${brl(Number(c.limite_unitario))} por ${c.unidade ?? "item"})` : ""}</option>)}
        </select>
      </div>
      <div>
        <label>Descrição</label>
        <input placeholder={categoria === "refeicao" ? "Ex.: almoço" : "Opcional"} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </div>
      <div className="full">
        <label>Quem pagou</label>
        <div className="vg-seg">
          <button type="button" className={forma === "proprio" ? "on" : ""} onClick={() => setForma("proprio")}>Paguei do meu bolso</button>
          <button type="button" className={forma === "cartao_empresa" ? "on" : ""} onClick={() => setForma("cartao_empresa")}>Cartão da empresa</button>
        </div>
      </div>
      {cat?.limite_unitario && lerValor(valor) > Number(cat.limite_unitario) && (
        <div className="full vg-aviso amarelo">Acima de {brl(Number(cat.limite_unitario))} por {cat.unidade ?? "item"}. Tudo bem se compensar com outras {cat.unidade ?? "despesa"}s mais baratas da viagem.</div>
      )}
      {erro && <div className="full msg err" style={{ marginTop: 0 }}>{erro}</div>}
      <div className="full vg-acoes">
        <button className="vg-btn prim" disabled={salvando}>{salvando ? "Salvando…" : editar ? "Salvar alteração" : "Adicionar despesa"}</button>
        {onCancelar && <button type="button" className="vg-btn" onClick={onCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

export { dataBR };
