import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Ponte para o painel de Fluxo de Caixa (projeto "fluxodecaixa" na Vercel).
// Quem lê a planilha no Drive continua sendo ele; aqui só conferimos o login
// da intranet e repassamos o pedido com a senha guardada no servidor.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ORIGEM = (process.env.FLUXO_URL || "https://fluxodecaixa-phi.vercel.app").replace(/\/$/, "");

const erro = (msg: string, status: number) =>
  NextResponse.json({ erro: msg }, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return erro("login", 401);

  const { data: profile } = await supabase.from("profiles").select("papel,ativo").eq("id", user.id).single();
  if (!(profile?.ativo && (profile.papel === "admin" || profile.papel === "direcao"))) {
    return erro("Seu acesso não inclui o financeiro.", 403);
  }

  const senha = process.env.FLUXO_APP_PASSWORD;
  if (!senha) return erro("Falta cadastrar FLUXO_APP_PASSWORD nas variáveis da Vercel.", 500);

  const qs = new URLSearchParams();
  const mes = req.nextUrl.searchParams.get("mes") ?? "";
  const ano = req.nextUrl.searchParams.get("ano") ?? "";
  if (/^\d{1,2}$/.test(mes)) qs.set("mes", mes);
  if (/^\d{4}$/.test(ano)) qs.set("ano", ano);

  try {
    const r = await fetch(`${ORIGEM}/api/fluxo?${qs}`, {
      headers: { "x-app-password": senha },
      cache: "no-store",
      signal: AbortSignal.timeout(28_000),
    });
    if (r.status === 401) return erro("A senha do painel de fluxo de caixa mudou. Atualize FLUXO_APP_PASSWORD na Vercel.", 502);
    const corpo = await r.text();
    return new NextResponse(corpo, {
      status: r.ok ? 200 : r.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return erro("Não foi possível falar com o painel de fluxo de caixa. Tente de novo em instantes.", 502);
  }
}
