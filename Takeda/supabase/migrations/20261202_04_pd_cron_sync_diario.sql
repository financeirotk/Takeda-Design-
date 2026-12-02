-- Cópia completa diária do Pipedrive às 03:20 (Brasília) = 06:20 UTC.
-- Usa o mesmo segredo do doit-sync (vault: sync_secret).
select cron.schedule('pipedrive-sync-diario', '20 6 * * *', $$
  select net.http_post(
    url := 'https://ldfjlobggoobvequlckl.supabase.co/functions/v1/pipedrive-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='sync_secret')),
    body := '{"mode":"full"}'::jsonb,
    timeout_milliseconds := 140000
  );
$$);
