# Integração Pipedrive → Supabase → Intranet

O Pipedrive é sempre a fonte oficial. O Supabase guarda uma cópia só para leitura
(tabelas `pd_*`), usada pela intranet e para cruzar com Doit e financeiro.

## Como os dados chegam
- **Tempo real:** o Pipedrive avisa a função `pipedrive-webhook` a cada mudança
  (negócios, pessoas, organizações, atividades, funis, etapas). A função busca o
  registro atualizado na API v2 e grava a cópia.
- **Cópia completa diária:** `pipedrive-sync` às 03:20 (pg_cron `pipedrive-sync-diario`).
  Também marca como excluído o que sumiu do Pipedrive.

## Segredos (nunca no código)
- `PIPEDRIVE_API_TOKEN`: secret das Edge Functions no Supabase. Ao trocar o token no
  Pipedrive, atualize só esse secret.
- `sync_secret` (vault): mesmo segredo que o cron usa para o doit-sync.
- `pd_webhook_secret` (vault): senha HTTP Basic dos webhooks, gerada no banco.

## O que NÃO é copiado
Anexos, e-mails, anotações e histórico de alterações. Sem coluna `raw`.

## Acesso
Tabelas `pd_*` com RLS: leitura para admin, direção ou quem tiver o módulo `comercial`.
Nenhuma política de escrita: só as Edge Functions (service_role) gravam.

## Tela
`src/app/(app)/comercial` — Funil de Vendas em lista (com quadro opcional), somente leitura; cada negócio abre no Pipedrive.

## Administração dos webhooks
Chamando `pipedrive-webhook` com o cabeçalho `x-sync-secret` e o corpo
`{"mode":"list"}` (lista) ou `{"mode":"register"}` (cadastra os que faltarem).
