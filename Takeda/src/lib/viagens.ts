// Prestação de contas de viagem: tipos e utilitários compartilhados
export type Categoria = { codigo: string; nome: string; limite_unitario: number | null; unidade: string | null; ordem: number };
export type Despesa = {
  id: string; participante_id: string; data: string; categoria: string; descricao: string | null; valor: number;
  forma_pagamento: "proprio" | "cartao_empresa"; comprovante_path: string | null;
  status_item: "pendente" | "aprovada" | "recusada"; motivo_recusa: string | null;
};
export type Viagem = {
  id: string; titulo: string; destino: string | null; data_ida: string | null; data_volta: string | null;
  motivo: string | null; projeto_nome: string | null; arquivada: boolean; criado_em: string;
};
export type Participante = {
  id: string; viagem_id: string; user_id: string; nome: string | null; email: string | null; adiantamento: number;
  status: "aberta" | "enviada" | "devolvida" | "aprovada" | "acertada";
  enviado_em: string | null; conferido_em: string | null; obs_financeiro: string | null; acertado_em: string | null;
};

export const STATUS: Record<Participante["status"], { t: string; c: string; bg: string; dica: string }> = {
  aberta: { t: "Em preenchimento", c: "#2f5d8a", bg: "#e3edf7", dica: "Lance as despesas e envie quando terminar." },
  enviada: { t: "Enviada · em conferência", c: "#7a5b00", bg: "#fbf0cf", dica: "O financeiro está conferindo." },
  devolvida: { t: "Devolvida para ajuste", c: "#a3341f", bg: "#fde8e4", dica: "Veja os apontamentos, ajuste e envie de novo." },
  aprovada: { t: "Aprovada · aguardando acerto", c: "#22663f", bg: "#dff0e3", dica: "Aprovada. Falta o acerto financeiro." },
  acertada: { t: "Acertada", c: "#55606b", bg: "#eef1f4", dica: "Prestação concluída." },
};
export const ITEM: Record<Despesa["status_item"], { t: string; c: string; bg: string }> = {
  pendente: { t: "Pendente", c: "#7a5b00", bg: "#fbf0cf" },
  aprovada: { t: "Aprovada", c: "#22663f", bg: "#dff0e3" },
  recusada: { t: "Recusada", c: "#a3341f", bg: "#fde8e4" },
};
export const PAGTO: Record<Despesa["forma_pagamento"], string> = { proprio: "Pago por mim", cartao_empresa: "Cartão da empresa" };

export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBR = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
export const periodo = (v: Pick<Viagem, "data_ida" | "data_volta">) =>
  v.data_ida ? (v.data_volta && v.data_volta !== v.data_ida ? `${dataBR(v.data_ida)} a ${dataBR(v.data_volta)}` : dataBR(v.data_ida)) : "Datas a definir";
export const lerValor = (s: string) => {
  const t = s.trim().replace(/[R$\s]/g, "");
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

/** Contas da prestação de uma pessoa. Recusadas não contam. */
export function resumo(despesas: Despesa[], adiantamento: number, cats: Categoria[]) {
  const validas = despesas.filter((d) => d.status_item !== "recusada");
  const total = validas.reduce((s, d) => s + Number(d.valor), 0);
  const proprio = validas.filter((d) => d.forma_pagamento === "proprio").reduce((s, d) => s + Number(d.valor), 0);
  const cartao = total - proprio;
  const aprovadoProprio = validas.filter((d) => d.forma_pagamento === "proprio" && d.status_item === "aprovada").reduce((s, d) => s + Number(d.valor), 0);
  // saldo > 0: empresa paga a pessoa; < 0: pessoa devolve
  const saldo = Math.round((proprio - Number(adiantamento)) * 100) / 100;
  // limite por unidade que se compensa: soma da categoria <= nº de lançamentos × limite
  const limites = cats.filter((c) => c.limite_unitario).map((c) => {
    const itens = validas.filter((d) => d.categoria === c.codigo);
    const gasto = itens.reduce((s, d) => s + Number(d.valor), 0);
    const permitido = itens.length * Number(c.limite_unitario);
    return { cat: c, n: itens.length, gasto, permitido, excesso: Math.max(0, Math.round((gasto - permitido) * 100) / 100) };
  }).filter((l) => l.n > 0);
  return { total, proprio, cartao, aprovadoProprio, saldo, limites, excesso: limites.reduce((s, l) => s + l.excesso, 0) };
}

/** Reduz a foto no celular antes de subir (notas ficam legíveis com 1800px). */
export async function comprimirImagem(f: File): Promise<Blob> {
  if (!f.type.startsWith("image/") || f.size < 350_000) return f;
  try {
    const bmp = await createImageBitmap(f);
    const max = 1800;
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82));
    return b && b.size < f.size ? b : f;
  } catch {
    return f; // formato que o navegador não decodifica (ex.: HEIC no Chrome): sobe o original
  }
}
export const extensao = (b: Blob, nome?: string) =>
  b.type === "image/jpeg" ? "jpg" : b.type === "image/png" ? "png" : b.type === "image/webp" ? "webp" : b.type === "application/pdf" ? "pdf" :
  (nome?.split(".").pop() ?? "bin").toLowerCase();

/** Planilha CSV no padrão do Excel brasileiro (; e BOM). */
export function baixarCSV(nome: string, linhas: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return v.toFixed(2).replace(".", ",");
    return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const txt = "﻿" + linhas.map((l) => l.map(esc).join(";")).join("\r\n");
  baixarBlob(nome, new Blob([txt], { type: "text/csv;charset=utf-8" }));
}
export function baixarBlob(nome: string, b: Blob) {
  const u = URL.createObjectURL(b);
  const a = document.createElement("a");
  a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
export const nomeArquivo = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.,$ -]+/g, "").replace(/\s+/g, "-").slice(0, 80);

// ---------- ZIP simples (sem compressão: fotos já são comprimidas) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function montarZip(arquivos: { nome: string; dados: Blob }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const partes: BlobPart[] = []; const central: BlobPart[] = [];
  let off = 0;
  const agora = new Date();
  const dt = ((agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1)) & 0xffff;
  const dd = (((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate()) & 0xffff;
  for (const a of arquivos) {
    const dados = new Uint8Array(await a.dados.arrayBuffer()) as Uint8Array<ArrayBuffer>;
    const nome = enc.encode(a.nome) as Uint8Array<ArrayBuffer>;
    const crc = crc32(dados);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true);
    h.setUint32(18, dados.length, true); h.setUint32(22, dados.length, true); h.setUint16(26, nome.length, true); h.setUint16(28, 0, true);
    partes.push(h.buffer, nome, dados);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, dados.length, true); c.setUint32(24, dados.length, true);
    c.setUint16(28, nome.length, true); c.setUint32(42, off, true);
    const cc = new Uint8Array(new ArrayBuffer(46 + nome.length)); cc.set(new Uint8Array(c.buffer), 0); cc.set(nome, 46); central.push(cc);
    off += 30 + nome.length + dados.length;
  }
  const tam = central.reduce<number>((s, c) => s + (c as Uint8Array).length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tam, true); fim.setUint32(16, off, true);
  return new Blob([...partes, ...central, fim.buffer], { type: "application/zip" });
}
