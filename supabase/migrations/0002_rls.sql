-- NASH — Supabase Free-first: Row Level Security (migração 0002)
-- Isolamento rigoroso por usuário: cada dono só enxerga as próprias linhas.
-- anon não tem nenhuma policy nas tabelas privadas (sem acesso).
-- service_role bypassa RLS por desenho: só em backend controlado.

do $$
declare
  t text;
begin
  foreach t in array array[
    'conversations', 'messages', 'memories', 'preferences',
    'projects', 'decisions', 'missions', 'checkpoints',
    'agent_runs', 'library_items', 'media_assets'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (owner_id = auth.uid())', t || '_select_own', t);

    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (owner_id = auth.uid())', t || '_insert_own', t);

    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (owner_id = auth.uid()) with check (owner_id = auth.uid())',
      t || '_update_own', t);

    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (owner_id = auth.uid())', t || '_delete_own', t);
  end loop;
end $$;

-- heartbeat/usage_snapshots: sem dados de usuário. RLS ligada e nenhuma
-- policy pública: só backend (secret key) escreve/lê. A leitura mínima de
-- anti-pausa pelo cliente autenticado é liberada abaixo, sem escrita.
alter table public.heartbeat enable row level security;
alter table public.usage_snapshots enable row level security;

drop policy if exists heartbeat_select_authenticated on public.heartbeat;
create policy heartbeat_select_authenticated
  on public.heartbeat for select to authenticated using (true);
