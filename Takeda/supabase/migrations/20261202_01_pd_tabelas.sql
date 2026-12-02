-- Pipedrive -> Supabase: cópia somente leitura para a intranet.
-- Fonte oficial é sempre o Pipedrive. Usuários só LEEM estas tabelas;
-- quem grava são as Edge Functions (service_role), depois que o Pipedrive aceita.
-- Sem coluna "raw", sem anotações, e-mails, anexos ou histórico de alterações.

-- ---------- Cadastros de apoio ----------
create table public.pd_users (
  id          bigint primary key,
  name        text not null,
  email       text,
  active      boolean not null default true,
  is_admin    boolean not null default false,
  synced_at   timestamptz not null default now()
);

create table public.pd_pipelines (
  id          bigint primary key,
  name        text not null,
  order_nr    integer,
  is_deleted  boolean not null default false,
  add_time    timestamptz,
  update_time timestamptz,
  synced_at   timestamptz not null default now()
);

create table public.pd_stages (
  id               bigint primary key,
  pipeline_id      bigint not null,
  name             text not null,
  order_nr         integer,
  deal_probability integer,
  is_deleted       boolean not null default false,
  add_time         timestamptz,
  update_time      timestamptz,
  synced_at        timestamptz not null default now()
);
create index pd_stages_pipeline_idx on public.pd_stages (pipeline_id, order_nr);

-- Rótulos das opções (etiquetas, enum/set) — necessário para exibir e para editar pelo ID
create table public.pd_field_options (
  entity      text   not null check (entity in ('deal','person','organization','activity')),
  field_code  text   not null,
  option_id   bigint not null,
  label       text   not null,
  color       text,
  synced_at   timestamptz not null default now(),
  primary key (entity, field_code, option_id)
);

-- ---------- Entidades principais ----------
create table public.pd_organizations (
  id            bigint primary key,
  name          text not null,
  owner_id      bigint,
  address       text,
  label_ids     integer[] not null default '{}',
  tipo_cliente  text,                       -- campo personalizado "Tipo de Cliente"
  add_time      timestamptz,
  update_time   timestamptz,
  is_deleted    boolean not null default false,
  synced_at     timestamptz not null default now()
);
create index pd_organizations_name_idx on public.pd_organizations (lower(name));

create table public.pd_persons (
  id           bigint primary key,
  name         text not null,
  org_id       bigint,
  owner_id     bigint,
  email        text,                        -- só o endereço principal
  phone        text,                        -- só o telefone principal
  label_ids    integer[] not null default '{}',
  add_time     timestamptz,
  update_time  timestamptz,
  is_deleted   boolean not null default false,
  synced_at    timestamptz not null default now()
);
create index pd_persons_org_idx on public.pd_persons (org_id);

create table public.pd_deals (
  id                  bigint primary key,
  title               text not null,
  value               numeric(14,2),
  currency            text,
  status              text not null check (status in ('open','won','lost','deleted')),
  pipeline_id         bigint,
  stage_id            bigint,
  org_id              bigint,
  person_id           bigint,
  owner_id            bigint,
  label_ids           integer[] not null default '{}',
  probability         integer,
  expected_close_date date,
  lost_reason         text,
  add_time            timestamptz,
  update_time         timestamptz,
  stage_change_time   timestamptz,
  won_time            timestamptz,
  lost_time           timestamptz,
  close_time          timestamptz,
  -- campos personalizados em uso (rótulos legíveis)
  tipo_projeto          text[],
  area                  text,
  mes                   text,
  cidade_estado         text,
  regiao                text,
  origem                text[],
  desenvolvimento       text[],
  padrao_empreendimento text[],
  tipo_produto          text[],
  valor_hora            text,
  descricao_horas       text,
  observacao            text,
  is_deleted          boolean not null default false,
  synced_at           timestamptz not null default now()
);
create index pd_deals_funil_idx  on public.pd_deals (pipeline_id, stage_id) where not is_deleted;
create index pd_deals_status_idx on public.pd_deals (status, update_time desc) where not is_deleted;
create index pd_deals_org_idx    on public.pd_deals (org_id);
create index pd_deals_person_idx on public.pd_deals (person_id);

create table public.pd_activities (
  id                   bigint primary key,
  subject              text not null,
  type                 text not null,
  done                 boolean not null default false,
  due_date             date,
  due_time             time,
  duration             interval,
  deal_id              bigint,
  lead_id              text,
  person_id            bigint,
  org_id               bigint,
  owner_id             bigint,
  priority             integer,
  location             text,
  marked_as_done_time  timestamptz,
  add_time             timestamptz,
  update_time          timestamptz,
  is_deleted           boolean not null default false,
  synced_at            timestamptz not null default now()
);
create index pd_activities_deal_idx    on public.pd_activities (deal_id);
create index pd_activities_person_idx  on public.pd_activities (person_id);
create index pd_activities_org_idx     on public.pd_activities (org_id);
create index pd_activities_pend_idx    on public.pd_activities (due_date) where not done and not is_deleted;

-- ---------- Controle (separado do sync_state do Doit) ----------
create table public.pd_sync_runs (
  id          bigint generated always as identity primary key,
  kind        text not null,                -- 'full' | 'write'
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  counts      jsonb,
  error       text
);

create table public.pd_webhook_log (
  id          bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  action      text,
  entity      text,
  entity_id   bigint,
  applied     boolean,
  error       text
);
create index pd_webhook_log_received_idx on public.pd_webhook_log (received_at);

-- ---------- Segurança ----------
-- RLS ligado em todas; só leitura para quem tem o módulo "comercial" (admins sempre).
-- Nenhuma política de escrita: só a service_role (Edge Functions) grava.
do $$
declare t text;
begin
  foreach t in array array['pd_users','pd_pipelines','pd_stages','pd_field_options',
                           'pd_organizations','pd_persons','pd_deals','pd_activities',
                           'pd_sync_runs','pd_webhook_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
  end loop;

  foreach t in array array['pd_users','pd_pipelines','pd_stages','pd_field_options',
                           'pd_organizations','pd_persons','pd_deals','pd_activities']
  loop
    execute format(
      'create policy "comercial le" on public.%I for select to authenticated using ((select public.pode(''comercial'')))', t);
  end loop;

  foreach t in array array['pd_sync_runs','pd_webhook_log']
  loop
    execute format(
      'create policy "admin le" on public.%I for select to authenticated using ((select public.tem_papel(array[''admin''])))', t);
  end loop;
end $$;

comment on table public.pd_deals is 'Cópia do Pipedrive (somente leitura). Editar sempre via Edge Function pipedrive-write.';
