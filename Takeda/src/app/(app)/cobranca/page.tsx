import { notFound } from "next/navigation";
import { Quadro } from "./Quadro";
import "./cobranca.css";

export const metadata = { title: "Quadro de Cobrança (teste)" };

// Só existe no ambiente de teste, até ser aprovado.
export default function CobrancaPage() {
  if (process.env.NEXT_PUBLIC_AMBIENTE !== "teste") notFound();
  return <Quadro />;
}
