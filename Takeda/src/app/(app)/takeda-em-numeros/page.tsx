import { createClient } from "@/lib/supabase/server";
import { SyncStatus } from "@/components/SyncStatus";
import { Info } from "@/components/Info";
import { EmNumeros, type PT } from "./EmNumeros";

export const metadata = { title: "Apresentação Comercial" };

export default async function ApresentacaoComercialPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_projetos_numeros")
    .select("id,name,status_name,coordenador,fase,tipo,tamanho,plataforma,area_m2,ano,uf,considerar_dashboard,tipologia,fim_previsto")
    .limit(5000);
  if (error) throw new Error(error.message);
  return (
    <>
      <div className="topbar">
        <div>
          <p className="page-kicker">Visão geral</p>
          <h1 className="page-title">
            Apresentação Comercial{" "}
            <Info texto="Apresentação mensal dos números da Takeda (substitui o Takeda em Números do Tableau), para reuniões e clientes. Ativos = Em Andamento + On hold. Concluídos no ano = status Concluído com término previsto no ano corrente. Destaques de m² e 'projetos no tempo' = histórico de todos os projetos (como no Tableau). Considera só projetos marcados como 'Considerar no Painel'." />
          </h1>
        </div>
        <SyncStatus entity="projects" />
      </div>
      <EmNumeros dados={(data ?? []) as PT[]} />
    </>
  );
}
