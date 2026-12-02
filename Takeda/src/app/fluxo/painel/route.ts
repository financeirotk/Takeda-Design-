// Serve o painel "Fluxo do mês" do projeto fluxodecaixa dentro da intranet.
// O HTML vem do próprio fluxodecaixa (sem dados dentro) e recebe aqui alguns
// ajustes: some a tela de senha e o logo, e os dados passam a vir da rota
// /api/financeiro/fluxo, que confere o login da intranet.
export const dynamic = "force-dynamic";

const ORIGEM = (process.env.FLUXO_URL || "https://fluxodecaixa-phi.vercel.app").replace(/\/$/, "");

const CABECA = `
<script>
  // a intranet já cuidou do login: o painel original não pede senha
  try { sessionStorage.setItem('tk_pw', 'intranet'); } catch (e) {}
  (function () {
    var original = window.fetch.bind(window);
    window.fetch = function (url, opts) {
      return original(url, opts).then(function (r) {
        var tipo = r.headers.get('content-type') || '';
        if (String(url).indexOf('/api/financeiro/') === 0 && (r.status === 401 || r.redirected || tipo.indexOf('json') < 0)) {
          (window.top || window).location.href = '/login';
          return new Promise(function () {});
        }
        return r;
      });
    };
  })();
</script>
<style>
  #gate, header.top .logo { display: none !important; }
  html, body { background: transparent !important; }
  header.top { position: static !important; border-radius: 10px 10px 0 0; }
  .brand h1 { display: none; }
  .brand p { font-size: 13px; font-weight: bold; color: var(--ink, #1a1a1a); }
</style>`;

const RODAPE = `
<script>
  // informa a altura à página da intranet, para o quadro crescer junto
  (function () {
    if (window.parent === window) return;
    var ultima = 0;
    function avisar() {
      var a = Math.ceil(document.documentElement.scrollHeight);
      if (a !== ultima) { ultima = a; window.parent.postMessage({ tipo: 'fluxo-altura', altura: a }, location.origin); }
    }
    if (window.ResizeObserver) new ResizeObserver(avisar).observe(document.body);
    window.addEventListener('load', avisar);
    setInterval(avisar, 1000);
  })();
</script>`;

function adaptar(html: string) {
  return html
    .replace(/(['"])\/api\/fluxo\?/g, "$1/api/financeiro/fluxo?")
    .replace(/<head>/i, `<head>${CABECA}`)
    .replace(/<\/body>/i, `${RODAPE}\n</body>`);
}

const pagina = (corpo: string, status: number) =>
  new Response(corpo, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });

export async function GET() {
  try {
    const r = await fetch(`${ORIGEM}/`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(String(r.status));
    return pagina(adaptar(await r.text()), 200);
  } catch {
    return pagina(
      `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui,sans-serif;color:#555;padding:24px">Não foi possível abrir o painel de fluxo de caixa agora. Tente atualizar a página em instantes.</body>`,
      502,
    );
  }
}
