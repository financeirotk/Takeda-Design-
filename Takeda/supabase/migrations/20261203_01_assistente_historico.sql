-- Histórico do assistente (últimas 24 h na tela): agrupa as perguntas por conversa e guarda os gráficos da resposta.
alter table public.assistente_log add column if not exists conversa uuid;
alter table public.assistente_log add column if not exists graficos jsonb;
create index if not exists assistente_log_usuario_quando on public.assistente_log (user_id, quando desc);
