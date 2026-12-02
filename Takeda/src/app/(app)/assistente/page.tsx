import { createClient } from "@/lib/supabase/server";
import { Chat } from "./Chat";
import "./assistente.css";

export const metadata = { title: "Assistente" };

// Sugestões para o papel Comercial (o assistente só consulta projetos, carteira e funil para ele)
const SUGESTOES_COMERCIAL = [
  "Quanto temos em aberto no funil, por funil?",
  "Quais negócios estão parados há mais de 30 dias?",
  "Quantos negócios ganhamos por mês em 2026?",
  "Quantos projetos ativos temos por tipologia?",
];

export default async function AssistentePage() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user ? await sb.from("profiles").select("papel").eq("id", user.id).single() : { data: null };
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <p className="page-kicker">Visão geral</p>
        <h1 className="page-title">Assistente</h1>
      </div>
      {perfil?.papel === "comercial" ? <Chat sugestoes={SUGESTOES_COMERCIAL} /> : <Chat />}
    </>
  );
}
