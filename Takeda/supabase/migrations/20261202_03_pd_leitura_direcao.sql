-- Comercial: admin e direção (como os outros painéis) ou quem tiver o módulo "comercial"
do $$
declare t text;
begin
  foreach t in array array['pd_users','pd_pipelines','pd_stages','pd_field_options',
                           'pd_organizations','pd_persons','pd_deals','pd_activities']
  loop
    execute format('drop policy if exists "comercial le" on public.%I', t);
    execute format(
      'create policy "comercial le" on public.%I for select to authenticated using ((select public.pode(''comercial'')) or (select public.tem_papel(array[''admin'',''direcao''])))', t);
  end loop;
end $$;
