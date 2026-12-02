// Equipes da Takeda (de onde veio: apresentação "Dados Gerenciais" do Tableau, nov/2026).
// Coordenador no DOit → rótulo da equipe. Não existe Equipe B.
export const EQUIPE_DO_COORD: Record<string, string> = {
  "Adriani Soares": "Equipe A",
  "Criação": "Equipe C",
  "Criação Takeda": "Equipe C",
  "David Gollo": "Equipe D",
  "Lígia Candiotto": "Equipe E",
  "Antigos": "Antigos",
};

export const ORDEM_EQUIPES = ["Equipe A", "Antigos", "Equipe C", "Equipe D", "Equipe E"];

export const equipeDe = (coord: string | null | undefined) =>
  (coord && EQUIPE_DO_COORD[coord]) || coord || "(sem coordenador)";

/** "Adriani Soares (Equipe A)" */
export const coordComEquipe = (coord: string | null | undefined) => {
  const c = coord || "(sem coordenador)";
  const e = EQUIPE_DO_COORD[c];
  if (!e || e === c) return c;
  return `${c === "Criação" ? "Criação Takeda" : c} (${e})`;
};
