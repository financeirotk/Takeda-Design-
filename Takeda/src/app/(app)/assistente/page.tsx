import { Chat } from "./Chat";
import "./assistente.css";

export const metadata = { title: "Assistente" };

export default function AssistentePage() {
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <p className="page-kicker">Visão geral</p>
        <h1 className="page-title">Assistente</h1>
      </div>
      <Chat />
    </>
  );
}
