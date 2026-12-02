-- Senha HTTP Basic dos webhooks do Pipedrive: gerada aqui, nunca sai do banco/Edge Functions.
select vault.create_secret(
  encode(extensions.gen_random_bytes(24), 'hex'),
  'pd_webhook_secret',
  'Senha HTTP Basic que o Pipedrive usa para chamar a função pipedrive-webhook'
)
where not exists (select 1 from vault.secrets where name = 'pd_webhook_secret');

create or replace function public.get_pd_webhook_secret()
returns text
language sql
stable
security definer
set search_path to 'public', 'vault'
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'pd_webhook_secret' limit 1;
$$;
revoke execute on function public.get_pd_webhook_secret() from public, anon, authenticated;
grant execute on function public.get_pd_webhook_secret() to service_role;

-- Log de webhooks: guarda só 7 dias
select cron.schedule('pipedrive-limpa-webhook-log', '35 6 * * *',
  $$ delete from public.pd_webhook_log where received_at < now() - interval '7 days' $$);
