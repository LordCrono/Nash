-- NASH — Supabase Free-first: schema inicial (migração 0001)
-- Aplicar somente depois que o dono criar o projeto Free (ver CHECKPOINT.md).
-- Nenhum dado pessoal neste arquivo. Todas as tabelas privadas têm owner_id
-- e RLS na migração 0002. Banco Free: 500 MB — retenção desde o início.

create extension if not exists pgcrypto;

-- Conversas e histórico -------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx
  on public.messages (conversation_id, created_at);

-- Memórias relevantes ---------------------------------------------------------
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  namespace text not null default 'core',
  key text not null,
  value jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, namespace, key)
);

-- Preferências do usuário -----------------------------------------------------
create table if not exists public.preferences (
  owner_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, key)
);

-- Projetos e decisões ---------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  slug text not null,
  name text not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'done', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);

create table if not exists public.decisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  title text not null,
  rationale text not null default '',
  decided_at timestamptz not null default now()
);

-- Missões, checkpoints e execuções de agentes ---------------------------------
create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  title text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'checkpointed', 'paused',
                      'blocked', 'completed', 'failed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.checkpoints (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  state jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists checkpoints_mission_idx
  on public.checkpoints (mission_id, created_at desc);

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete set null,
  agent text not null,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed', 'cancelled')),
  summary text not null default '',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

-- Bibliotecas (beats/fotos) e metadados de mídia do Studio --------------------
-- O arquivo vive no Storage (migração 0003); aqui só metadados.
-- storage_path nunca guarda signed URL (credencial bearer com TTL).
create table if not exists public.library_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('beat', 'foto')),
  slug text not null,
  title text not null,
  storage_path text not null,
  mime text not null,
  bytes bigint not null check (bytes >= 0),
  duration_s numeric,
  lufs numeric,
  true_peak numeric,
  status text not null default 'pausado'
    check (status in ('aprovado', 'pausado', 'reprovado', 'historico')),
  sha256 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, kind, slug)
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'audio', 'project', 'reference')),
  storage_path text not null,
  mime text not null,
  bytes bigint not null check (bytes >= 0),
  sha256 text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists media_assets_owner_kind_idx
  on public.media_assets (owner_id, kind, created_at desc);

-- Anti-pausa e monitoramento de uso (Free Resource Manager) -------------------
-- heartbeat: 1 linha por ping de atividade real de banco.
create table if not exists public.heartbeat (
  id bigint generated always as identity primary key,
  source text not null default 'nash',
  created_at timestamptz not null default now()
);

-- usage_snapshots: retratos de consumo para alertas preventivos.
create table if not exists public.usage_snapshots (
  id bigint generated always as identity primary key,
  database_bytes bigint,
  storage_bytes bigint,
  egress_bytes bigint,
  created_at timestamptz not null default now()
);
