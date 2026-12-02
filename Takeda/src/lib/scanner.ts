// Efeito "scanner" para a foto da nota fiscal, feito no próprio celular (a foto não vai para nenhum serviço).
// 1) acha as bordas do papel  2) corrige a perspectiva  3) tira sombra e deixa fundo branco e texto escuro.

export type Pt = { x: number; y: number };
/** Cantos do papel em fração da imagem (0 a 1): sup. esq., sup. dir., inf. dir., inf. esq. */
export type Quad = [Pt, Pt, Pt, Pt];
type Img = { data: Uint8ClampedArray; width: number; height: number };

export const QUAD_INTEIRO: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

/** Abre a foto já na orientação certa e reduzida (máx. `max` px no lado maior). null = formato que o navegador não abre. */
export async function carregarFoto(f: Blob, max = 2400): Promise<HTMLCanvasElement | null> {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c;
  } catch {
    return null;
  }
}

const ler = (c: HTMLCanvasElement): Img => {
  const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height };
};

/** Procura as bordas da nota. null = não achou com segurança (aí usa a foto inteira). */
export function detectarBorda(src: HTMLCanvasElement): Quad | null {
  const k = Math.min(1, 360 / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return detectarQuad(ler(c));
}

/** Corrige a perspectiva: devolve só o papel, "de frente". */
export function retificar(src: HTMLCanvasElement, q: Quad, max = 2000): HTMLCanvasElement {
  const W = src.width, H = src.height;
  const P = q.map((p) => ({ x: p.x * W, y: p.y * H }));
  const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  let ow = Math.max(dist(P[0], P[1]), dist(P[3], P[2]));
  let oh = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const k = Math.min(1, max / Math.max(ow, oh, 1));
  ow = Math.max(1, Math.round(ow * k));
  oh = Math.max(1, Math.round(oh * k));
  const s = ler(src);
  const out = document.createElement("canvas");
  out.width = ow; out.height = oh;
  const ctx = out.getContext("2d")!;
  const dst = ctx.createImageData(ow, oh);
  deformar(s, P, { data: dst.data, width: ow, height: oh });
  ctx.putImageData(dst, 0, 0);
  return out;
}

/** Deixa com cara de documento escaneado (tons de cinza, fundo branco, texto escuro). Altera o canvas. */
export function realcar(c: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const d = ctx.getImageData(0, 0, c.width, c.height);
  realcarDados({ data: d.data, width: d.width, height: d.height });
  ctx.putImageData(d, 0, 0);
  return c;
}

export const paraJpeg = (c: HTMLCanvasElement, q = 0.8) =>
  new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));

/** Tudo de uma vez: recorta pelos cantos e realça. */
export async function escanear(src: HTMLCanvasElement, q: Quad): Promise<Blob | null> {
  return paraJpeg(realcar(retificar(src, q)), 0.8);
}

// ---------------------------------------------------------------------------------------------
// Partes puras (sem DOM)

export function detectarQuad({ data, width: w, height: h }: Img): Quad | null {
  const n = w * h;
  const cinza = new Float32Array(n);
  for (let i = 0; i < n; i++) cinza[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const g = desfocar(cinza, w, h, 2);

  // limiar de Otsu: separa "papel claro" do "fundo"
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[Math.min(255, g[i] | 0)]++;
  let soma = 0;
  for (let i = 0; i < 256; i++) soma += i * hist[i];
  let sB = 0, wB = 0, melhor = -1, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += i * hist[i];
    const v = wB * wF * (sB / wB - (soma - sB) / wF) ** 2;
    if (v > melhor) { melhor = v; t = i; }
  }

  // maior região clara contínua = o papel
  const rot = new Int32Array(n);
  const pilha = new Int32Array(n);
  let id = 0, maior = 0, idMaior = 0;
  for (let s = 0; s < n; s++) {
    if (g[s] <= t || rot[s]) continue;
    id++;
    let topo = 0, cont = 0;
    pilha[topo++] = s; rot[s] = id;
    while (topo) {
      const p = pilha[--topo];
      cont++;
      const x = p % w;
      const viz = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const q of viz) {
        if (q < 0 || q >= n || rot[q] || g[q] <= t) continue;
        rot[q] = id; pilha[topo++] = q;
      }
    }
    if (cont > maior) { maior = cont; idMaior = id; }
  }
  if (maior < n * 0.12) return null; // papel pequeno demais ou não achou

  const pts: Pt[] = [];
  for (let y = 0; y < h; y++) {
    let a = -1, z = -1;
    for (let x = 0; x < w; x++) if (rot[y * w + x] === idMaior) { if (a < 0) a = x; z = x; }
    if (a >= 0) pts.push({ x: a, y }, { x: a, y: y + 1 }, { x: z + 1, y }, { x: z + 1, y: y + 1 });
  }
  const casco = cascoConvexo(pts);
  if (casco.length < 4) return null;

  // dois jeitos de achar os 4 cantos (papel reto ou bem girado); fica o de maior área
  const ext = (f: (p: Pt) => number, maior: boolean) => casco.reduce((m, p) => ((maior ? f(p) > f(m) : f(p) < f(m)) ? p : m));
  const a: Pt[] = [ext((p) => p.x + p.y, false), ext((p) => p.x - p.y, true), ext((p) => p.x + p.y, true), ext((p) => p.x - p.y, false)];
  const b: Pt[] = [ext((p) => p.y, false), ext((p) => p.x, true), ext((p) => p.y, true), ext((p) => p.x, false)];
  let quad = area(a) >= area(b) ? a : b;
  quad = ordenar(quad);
  const aq = area(quad);
  if (aq > n * 0.97) return null; // o papel ocupa a foto toda: nada a recortar
  if (maior / aq < 0.85) return null; // a região não tem forma de folha

  // fecha 1% para dentro: tira a faixa escura da mesa/sombra que fica rente à borda
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4, cy = quad.reduce((s, p) => s + p.y, 0) / 4;
  const lim = (v: number) => Math.min(1, Math.max(0, v));
  return quad.map((p) => ({ x: lim((cx + (p.x - cx) * 0.99) / w), y: lim((cy + (p.y - cy) * 0.99) / h) })) as Quad;
}

/** Mapeia o retângulo de saída para o quadrilátero P (em px da origem), com interpolação bilinear. */
export function deformar(s: Img, P: Pt[], o: Img) {
  const [a, b, c, d, e, f, g, h] = homografia(P);
  const W = s.width, H = s.height, sd = s.data, od = o.data;
  for (let j = 0; j < o.height; j++) {
    const v = (j + 0.5) / o.height;
    for (let i = 0; i < o.width; i++) {
      const u = (i + 0.5) / o.width;
      const z = g * u + h * v + 1;
      const X = Math.min(W - 1.001, Math.max(0, (a * u + b * v + c) / z - 0.5));
      const Y = Math.min(H - 1.001, Math.max(0, (d * u + e * v + f) / z - 0.5));
      const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0;
      const p00 = (y0 * W + x0) * 4, p10 = p00 + 4, p01 = p00 + W * 4, p11 = p01 + 4;
      const k = (j * o.width + i) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = sd[p00 + ch] + (sd[p10 + ch] - sd[p00 + ch]) * fx;
        const bot = sd[p01 + ch] + (sd[p11 + ch] - sd[p01 + ch]) * fx;
        od[k + ch] = top + (bot - top) * fy;
      }
      od[k + 3] = 255;
    }
  }
}

/** Quadrado unitário -> quadrilátero (Heckbert). */
function homografia(q: Pt[]) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h];
}

/** Fundo branco e texto escuro, compensando sombra e luz desigual. */
export function realcarDados({ data, width: w, height: h }: Img) {
  const n = w * h;
  const cz = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) cz[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];

  // brilho do papel em cada pedaço da imagem (percentil alto = papel, ignora o texto)
  const cel = Math.max(8, Math.round(Math.max(w, h) / 48));
  const gw = Math.ceil(w / cel), gh = Math.ceil(h / cel);
  let fundo = new Float32Array(gw * gh);
  const hist = new Uint32Array(256);
  for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
    hist.fill(0);
    let cont = 0;
    for (let y = cy * cel; y < Math.min(h, (cy + 1) * cel); y++) for (let x = cx * cel; x < Math.min(w, (cx + 1) * cel); x++) { hist[cz[y * w + x]]++; cont++; }
    let acc = 0, v = 255;
    while (v > 0 && (acc += hist[v]) < cont * 0.08) v--;
    fundo[cy * gw + cx] = v;
  }
  // células cheias de texto pegam o papel das vizinhas; depois suaviza
  const viz = (src: Float32Array, op: "max" | "media") => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let m = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const v = src[yy * gw + xx];
        if (op === "max") m = Math.max(m, v); else { m += v; c++; }
      }
      out[y * gw + x] = op === "max" ? m : m / c;
    }
    return out;
  };
  fundo = viz(viz(viz(fundo, "max"), "media"), "media");

  const LO = 90, HI = 235;
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / cel - 0.5));
    const y0 = Math.max(0, Math.min(gh - 2, gy | 0)), fy = gh > 1 ? gy - y0 : 0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / cel - 0.5));
      const x0 = Math.max(0, Math.min(gw - 2, gx | 0)), fx = gw > 1 ? gx - x0 : 0;
      const at = (xx: number, yy: number) => fundo[Math.min(gh - 1, yy) * gw + Math.min(gw - 1, xx)];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
      const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
      const bg = Math.max(40, top + (bot - top) * fy);
      const norm = (cz[y * w + x] / bg) * 255;
      const t = Math.min(1, Math.max(0, (norm - LO) / (HI - LO)));
      const v = 255 * Math.pow(t, 1.6);
      const k = (y * w + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = v;
      data[k + 3] = 255;
    }
  }
}

function desfocar(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; c++; } }
    tmp[y * w + x] = s / c;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; } }
    out[y * w + x] = s / c;
  }
  return out;
}

function cascoConvexo(p: Pt[]): Pt[] {
  const pts = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  const cruz = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of pts) { while (lo.length >= 2 && cruz(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (hi.length >= 2 && cruz(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

function area(q: Pt[]) {
  let s = 0;
  for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}

/** Ordena no sentido horário começando pelo canto superior esquerdo. */
export function ordenar(q: Pt[]): Quad {
  const cx = q.reduce((s, p) => s + p.x, 0) / q.length, cy = q.reduce((s, p) => s + p.y, 0) / q.length;
  const o = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let i0 = 0;
  o.forEach((p, i) => { if (p.x + p.y < o[i0].x + o[i0].y) i0 = i; });
  return [o[i0], o[(i0 + 1) % 4], o[(i0 + 2) % 4], o[(i0 + 3) % 4]] as Quad;
}
