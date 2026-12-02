import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("nome,papel,ativo,modulos").eq("id", user.id).single();
  const ativo = !!profile?.ativo && !!profile?.papel;
  // painéis (produção, financeiro, apresentação): admin e direção
  const paineis = ativo && (profile!.papel === "admin" || profile!.papel === "direcao");
  // módulos extras por pessoa (admin tem todos)
  const modulos: string[] = profile?.modulos ?? [];
  const finViagens = ativo && (profile!.papel === "admin" || modulos.includes("viagens_financeiro"));
  const cobranca = ativo && (profile!.papel === "admin" || modulos.includes("cobranca"));
  // Funil de Vendas: painéis, papel Comercial ou módulo "comercial"; Assistente: painéis ou papel Comercial
  const comercial = ativo && (paineis || profile!.papel === "comercial" || modulos.includes("comercial"));
  const assistente = ativo && (paineis || profile!.papel === "comercial");

  let coords: string[] = [];
  if (paineis && process.env.NEXT_PUBLIC_AMBIENTE !== "teste") {
    // consulta leve (a view do painel é pesada e o layout roda em toda navegação)
    const { data } = await supabase.from("doit_projects").select("coordenador:details->>Coordenador").is("deleted_at", null).in("status_name", ["Em Andamento", "On hold"]).limit(2000);
    coords = [...new Set((data ?? []).map((r) => r.coordenador ?? "(sem coordenador)"))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  return (
    <AppShell nome={profile?.nome ?? user.email ?? ""} papel={profile?.papel ?? "sem acesso"} admin={profile?.papel === "admin"}
      ativo={ativo} paineis={paineis} finViagens={finViagens} cobranca={cobranca} comercial={comercial} assistente={assistente} coords={coords}>
      {ativo ? children : (
        <div className="card empty">
          <h2>Acesso pendente</h2>
          <p>Seu login funcionou, mas seu e-mail ({user.email}) não está liberado. Fale com a direção.</p>
        </div>
      )}
    </AppShell>
  );
}
