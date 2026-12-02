-- Papel "Comercial": vê o Funil de Vendas, Minhas viagens e o Assistente.
-- No assistente: projetos, carteira e funil (Pipedrive). Sem horas, custos, financeiro e cobranças.

alter table public.profiles drop constraint profiles_papel_check;
alter table public.profiles add constraint profiles_papel_check
  check (papel = any (array['admin', 'direcao', 'coordenador', 'colaborador', 'comercial']));
alter table public.convites drop constraint convites_papel_check;
alter table public.convites add constraint convites_papel_check
  check (papel = any (array['admin', 'direcao', 'coordenador', 'colaborador', 'comercial']));

-- Cópia do Pipedrive: o papel comercial também lê (além de admin, direção e quem tem o módulo "comercial")
do $$
declare t text;
begin
  foreach t in array array['pd_users','pd_pipelines','pd_stages','pd_field_options',
                           'pd_organizations','pd_persons','pd_deals','pd_activities']
  loop
    execute format(
      'alter policy "comercial le" on public.%I using ((select public.pode(''comercial'')) or (select public.tem_papel(array[''admin'',''direcao'',''comercial''])))', t);
  end loop;
end $$;

-- Projetos e carteira para o assistente: admin, direção e comercial. Horas só para admin e direção.
create or replace function public.assistente_projetos(p_termo text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_coordenador text DEFAULT NULL::text, p_limite integer DEFAULT 30)
 returns table(id bigint, nome text, status text, cliente text, coordenador text, categoria text, inicio date, previsao_fim date, pct_concluido numeric, horas_contratadas numeric, horas_gastas numeric)
 language sql stable security definer set search_path to 'public'
as $function$
  with acesso as (select public.tem_papel(array['admin', 'direcao']) as horas, public.tem_papel(array['admin', 'direcao', 'comercial']) as ok)
  select p.id, p.name, p.status_name, p.customer_name, p.details->>'Coordenador', p.raw->>'category',
         p.start_date, p.target_finish_date, p.percent_done,
         case when a.horas then round(p.hired_minutes / 60.0, 1) end,
         case when a.horas then round(p.spent_minutes / 60.0, 1) end
  from public.doit_projects p cross join acesso a
  where a.ok and p.deleted_at is null and p.id <> 6
    and (p_termo is null or p.name ilike '%' || p_termo || '%' or p.customer_name ilike '%' || p_termo || '%')
    and (p_status is null or p.status_name ilike p_status)
    and (p_coordenador is null or p.details->>'Coordenador' ilike '%' || p_coordenador || '%')
  order by p.name desc
  limit least(greatest(coalesce(p_limite, 30), 1), 100);
$function$;

create or replace function public.assistente_carteira(p_agrupar text DEFAULT 'status'::text, p_somente_ativos boolean DEFAULT false)
 returns table(grupo text, projetos bigint, horas_gastas numeric)
 language sql stable security definer set search_path to 'public'
as $function$
  with acesso as (select public.tem_papel(array['admin', 'direcao']) as horas, public.tem_papel(array['admin', 'direcao', 'comercial']) as ok)
  select case p_agrupar
           when 'status' then coalesce(p.status_name, '(sem status)')
           when 'coordenador' then coalesce(p.details->>'Coordenador', '(sem coordenador)')
           when 'categoria' then coalesce(p.raw->>'category', '(sem categoria)')
           when 'ano_inicio' then coalesce(extract(year from p.start_date)::text, '(sem data)')
           when 'cliente' then coalesce(p.customer_name, '(sem cliente)')
           else 'total' end,
         count(*),
         case when bool_and(a.horas) then round(sum(coalesce(p.spent_minutes, 0)) / 60.0, 1) end
  from public.doit_projects p cross join acesso a
  where a.ok and p.deleted_at is null and p.id <> 6
    and (not p_somente_ativos or p.status_name in ('Em Andamento', 'On hold'))
  group by 1 order by 2 desc limit 100;
$function$;

revoke execute on function public.assistente_projetos(text, text, text, integer) from public, anon;
revoke execute on function public.assistente_carteira(text, boolean) from public, anon;
grant execute on function public.assistente_projetos(text, text, text, integer) to authenticated;
grant execute on function public.assistente_carteira(text, boolean) to authenticated;

-- Registro do assistente (limite diário e custo): o papel comercial também grava as próprias perguntas
alter policy "assist_log_inserir" on public.assistente_log
  with check ((user_id = (select auth.uid())) and (select public.tem_papel(array['admin', 'direcao', 'comercial'])));
