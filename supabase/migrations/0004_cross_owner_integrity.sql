-- ============================================================================
-- 0004_cross_owner_integrity.sql
-- NASH — integridade cross-owner (bloqueio nº 4 da auditoria Supabase)
-- ----------------------------------------------------------------------------
-- Problema: as FKs simples das migrações 0001–0003 (ex.: messages.conversation_id
-- -> conversations.id) não garantem que o registro pai pertence ao mesmo
-- owner_id do filho. A RLS só confere o owner_id da própria linha, então um
-- usuário autenticado poderia vincular a sua mensagem/checkpoint/etc. à
-- conversa/missão/projeto de OUTRO usuário.
--
-- Correção: FKs compostas (coluna_pai, owner_id) -> pai(id, owner_id), apoiadas
-- em unique (id, owner_id) nas tabelas-pai. Com isso, pai e filho são obrigados
-- pelo próprio banco a compartilhar o mesmo owner_id.
--
-- Por que FK composta e não só policy de RLS: a FK vale para TODOS os caminhos
-- de escrita, inclusive service_role / secret key e conexões diretas como
-- postgres, que bypassam RLS. Policy protege a API; FK composta protege o dado.
-- É defesa em profundidade, mais forte que policy sozinha.
--
-- Idempotência: esta migração pode ser reaplicada sem erro. Uniques e FKs
-- compostas só são criadas se ainda não existirem (checagem em pg_constraint),
-- e a remoção das FKs antigas localiza dinamicamente qualquer FK de coluna
-- única sobre a coluna-alvo (não assume o nome padrão gerado pelo Postgres).
-- Não altera dados nem as migrações 0001–0003 já aplicadas.
--
-- Comportamento desejado se já existirem linhas cross-owner: a validação da FK
-- composta FALHA ALTO (erro ao adicionar a constraint) em vez de aceitar dado
-- inconsistente silenciosamente. Nesse caso, diagnosticar ANTES de reaplicar
-- com queries de leitura como estas (rodar como postgres/service role, que
-- enxerga todas as linhas; qualquer linha retornada é um vínculo cross-owner
-- a corrigir manualmente — a migração não corrige nem apaga dado nenhum):
--
--   select m.id, m.owner_id as filho_owner, c.owner_id as pai_owner
--     from public.messages m
--     join public.conversations c on c.id = m.conversation_id
--    where c.owner_id <> m.owner_id;
--
--   select d.id, d.owner_id as filho_owner, p.owner_id as pai_owner
--     from public.decisions d
--     join public.projects p on p.id = d.project_id
--    where p.owner_id <> d.owner_id;
--
--   select mi.id, mi.owner_id as filho_owner, p.owner_id as pai_owner
--     from public.missions mi
--     join public.projects p on p.id = mi.project_id
--    where p.owner_id <> mi.owner_id;
--
--   select cp.id, cp.owner_id as filho_owner, mi.owner_id as pai_owner
--     from public.checkpoints cp
--     join public.missions mi on mi.id = cp.mission_id
--    where mi.owner_id <> cp.owner_id;
--
--   select ar.id, ar.owner_id as filho_owner, mi.owner_id as pai_owner
--     from public.agent_runs ar
--     join public.missions mi on mi.id = ar.mission_id
--    where mi.owner_id <> ar.owner_id;
--
-- Requisito de versão: "on delete set null (coluna)" exige PostgreSQL 15+
-- (Supabase atual já roda 15+). É necessário porque owner_id é NOT NULL:
-- ao apagar o pai, só a coluna do pai pode virar NULL, nunca o owner_id.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Unique (id, owner_id) nas tabelas-pai: conversations, projects, missions.
--    (id já é PK; a unique composta é o alvo referenciável das FKs compostas.)
--    Guardada por checagem em pg_constraint: se já existir uma unique/pk
--    exatamente sobre (id, owner_id), nada é criado de novo.
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('conversations', 'conversations_id_owner_key'),
      ('projects',      'projects_id_owner_key'),
      ('missions',      'missions_id_owner_key')
    ) as t(tbl, con_name)
  loop
    if not exists (
      select 1
        from pg_constraint c
       where c.conrelid = format('public.%I', r.tbl)::regclass
         and c.contype in ('u', 'p')
         and (
           select array_agg(a.attname::text order by k.ord)
             from unnest(c.conkey) with ordinality as k(attnum, ord)
             join pg_attribute a
               on a.attrelid = c.conrelid and a.attnum = k.attnum
         ) = array['id', 'owner_id']
    ) then
      execute format(
        'alter table public.%I add constraint %I unique (id, owner_id)',
        r.tbl, r.con_name
      );
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Remover as FKs simples antigas (coluna única) das 5 relações.
--    Localização dinâmica em pg_constraint: qualquer FK cuja lista de colunas
--    seja exatamente [coluna_pai] na tabela-filha é removida, seja qual for o
--    nome dela. FKs compostas (2 colunas) nunca casam com esse filtro, então
--    reaplicar a migração não derruba a FK nova.
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select t.tbl, c.conname
      from (values
        ('messages',    'conversation_id'),
        ('checkpoints', 'mission_id'),
        ('decisions',   'project_id'),
        ('missions',    'project_id'),
        ('agent_runs',  'mission_id')
      ) as t(tbl, col)
      join pg_constraint c
        on c.conrelid = format('public.%I', t.tbl)::regclass
       and c.contype = 'f'
       and (
         select array_agg(a.attname::text order by k.ord)
           from unnest(c.conkey) with ordinality as k(attnum, ord)
           join pg_attribute a
             on a.attrelid = c.conrelid and a.attnum = k.attnum
       ) = array[t.col]
  loop
    execute format('alter table public.%I drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Adicionar as 5 FKs compostas (coluna_pai, owner_id) -> pai(id, owner_id),
--    só se ainda não existirem (checagem por nome em pg_constraint).
--
--    - messages -> conversations e checkpoints -> missions: ON DELETE CASCADE
--      (mesma semântica das FKs originais; filho não existe sem o pai).
--    - decisions -> projects, missions -> projects, agent_runs -> missions:
--      ON DELETE SET NULL apenas na coluna do pai — sintaxe PostgreSQL 15+
--      "on delete set null (project_id)" / "(mission_id)" — porque owner_id
--      é NOT NULL e não pode ser anulado junto.
--    Nota: com a coluna do pai NULL, a FK composta não é verificada (MATCH
--    SIMPLE), o que preserva o vínculo opcional; com a coluna preenchida,
--    o par (pai, owner_id) precisa existir no pai — cross-owner é impossível.
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('messages',    'messages_conversation_owner_fk',
       'foreign key (conversation_id, owner_id) references public.conversations (id, owner_id) on delete cascade'),
      ('checkpoints', 'checkpoints_mission_owner_fk',
       'foreign key (mission_id, owner_id) references public.missions (id, owner_id) on delete cascade'),
      ('decisions',   'decisions_project_owner_fk',
       'foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete set null (project_id)'),
      ('missions',    'missions_project_owner_fk',
       'foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete set null (project_id)'),
      ('agent_runs',  'agent_runs_mission_owner_fk',
       'foreign key (mission_id, owner_id) references public.missions (id, owner_id) on delete set null (mission_id)')
    ) as t(tbl, con_name, definition)
  loop
    if not exists (
      select 1
        from pg_constraint c
       where c.conrelid = format('public.%I', r.tbl)::regclass
         and c.conname = r.con_name
    ) then
      execute format('alter table public.%I add constraint %I %s',
                     r.tbl, r.con_name, r.definition);
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 4. Índices compostos de apoio às FKs (lookup do pai e deleções em cascata /
--    set null sem seq scan na tabela-filha). IF NOT EXISTS = idempotente.
-- ----------------------------------------------------------------------------
create index if not exists messages_conversation_owner_idx
  on public.messages (conversation_id, owner_id);
create index if not exists checkpoints_mission_owner_idx
  on public.checkpoints (mission_id, owner_id);
create index if not exists decisions_project_owner_idx
  on public.decisions (project_id, owner_id);
create index if not exists missions_project_owner_idx
  on public.missions (project_id, owner_id);
create index if not exists agent_runs_mission_owner_idx
  on public.agent_runs (mission_id, owner_id);

commit;
