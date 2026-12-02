import { Info } from "@/components/Info";
import { FluxoFrame } from "./FluxoFrame";

export const metadata = { title: "Fluxo do Mês" };

export default function FluxoDoMesPage() {
  return (
    <>
      <div style={{ marginBottom: 14 }}>
        <p className="page-kicker">Financeiro</p>
        <h1 className="page-title">
          Fluxo do Mês{" "}
          <Info texto="Lido da planilha de fluxo de caixa do mês, na pasta do Financeiro no Drive, a cada carregamento (cache de 1 minuto). Os filtros de coordenador e plataforma não se aplicam aqui." />
        </h1>
      </div>
      <FluxoFrame />
    </>
  );
}
