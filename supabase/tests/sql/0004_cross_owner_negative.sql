-- ============================================================================
-- 0004_cross_owner_negative.sql — teste NEGATIVO de integridade cross-owner
-- ----------------------------------------------------------------------------
-- *** NOT RUN — este script NÃO foi executado por nós. ***
-- Ele foi escrito para rodar MANUALMENTE, depois da migração
-- 0004_cross_owner_integrity.sql, num ambiente de TESTE (projeto Supabase de
-- teste ou Postgres local com o schema aplicado), via SQL Editor ou psql
-- conectado como postgres.
--
-- Segurança do próprio script: tudo roda dentro de UMA transação encerrada
-- com ROLLBACK. Usuários de teste, seeds e linhas criadas nos casos positivos
-- são descartados no fim — nada persiste, mesmo se todos os casos passarem.
-- Não rodar em produção ainda assim: ele troca de role (authenticated/anon)
-- e simula JWT; ambiente de teste é o lugar dele.
--
-- O que ele prova:
--   1. Cross-owner é rejeitado nas 5 relações (FK composta da 0004) e inserir
--      com owner_id de outro usuário é rejeitado (RLS).
--   2. Isolamento de leitura/escrita: A não enxerga nem atualiza linha de B;
--      anon não lê tabela privada.
--   3. Same-owner continua funcionando (positivos).
-- Cada caso grava PASS/FAIL numa tabela temporária; caso negativo que NÃO
-- falhar é acusado como FAIL explícito no resumo final.
-- ============================================================================

begin;

-- Registro de resultados (temporário; morre no ROLLBACK).
create temp table test_results (
  case_name text not null,
  passed    boolean not null,
  detail    text
) on commit drop;
-- Os casos rodam como authenticated/anon e precisam registrar o resultado.
grant select, insert on pg_temp.test_results to authenticated, anon;

-- ----------------------------------------------------------------------------
-- Usuários de teste (UUIDs fixos, só existem dentro desta transação).
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'nash-test-a@example.invalid', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'nash-test-b@example.invalid', 'authenticated', 'authenticated')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Seeds como postgres (bypassa RLS de propósito: é o cenário "pai existe,
-- pertence a B" contra o qual A tenta vincular).
--   A = 1111..., B = 2222...
--   conversa A = a000...0001, conversa B = b000...0001
--   projeto  A = a000...0002, projeto  B = b000...0002
--   missão   A = a000...0003, missão   B = b000...0003
-- ----------------------------------------------------------------------------
insert into public.conversations (id, owner_id, title) values
  ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'conversa de A (teste)'),
  ('b0000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'conversa de B (teste)')
on conflict (id) do nothing;

insert into public.projects (id, owner_id, slug, name) values
  ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'projeto-a-teste', 'projeto de A (teste)'),
  ('b0000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'projeto-b-teste', 'projeto de B (teste)')
on conflict (id) do nothing;

insert into public.missions (id, owner_id, project_id, title) values
  ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111',
   'a0000000-0000-4000-8000-000000000002', 'missão de A (teste)'),
  ('b0000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222',
   'b0000000-0000-4000-8000-000000000002', 'missão de B (teste)')
on conflict (id) do nothing;

-- ============================================================================
-- A partir daqui, agir como o usuário A: role authenticated + JWT simulado
-- (auth.uid() lê o "sub" de request.jwt.claims).
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;

-- ----------------------------------------------------------------------------
-- NEGATIVOS cross-owner: owner_id = A (passa na RLS), pai pertence a B.
-- Só a FK composta pode barrar. Se o insert NÃO falhar, é FAIL explícito.
-- ----------------------------------------------------------------------------

-- N1: A vincula mensagem à conversa de B.
do $$
begin
  insert into public.messages (owner_id, conversation_id, role, content)
  values ('11111111-1111-4111-8111-111111111111',
          'b0000000-0000-4000-8000-000000000001', 'user', 'cross-owner N1');
  insert into pg_temp.test_results values
    ('N1 mensagem -> conversa de B', false,
     'FAIL: insert cross-owner foi ACEITO (FK composta ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N1 mensagem -> conversa de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- N2: A insere linha com owner_id = B (RLS with check deve barrar).
do $$
begin
  insert into public.messages (owner_id, conversation_id, role, content)
  values ('22222222-2222-4222-8222-222222222222',
          'b0000000-0000-4000-8000-000000000001', 'user', 'owner alheio N2');
  insert into pg_temp.test_results values
    ('N2 insert com owner_id de B', false,
     'FAIL: insert com owner_id alheio foi ACEITO (RLS with check ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N2 insert com owner_id de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- N3: A vincula missão ao projeto de B.
do $$
begin
  insert into public.missions (owner_id, project_id, title)
  values ('11111111-1111-4111-8111-111111111111',
          'b0000000-0000-4000-8000-000000000002', 'cross-owner N3');
  insert into pg_temp.test_results values
    ('N3 missão -> projeto de B', false,
     'FAIL: insert cross-owner foi ACEITO (FK composta ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N3 missão -> projeto de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- N4: A vincula decisão ao projeto de B.
do $$
begin
  insert into public.decisions (owner_id, project_id, title)
  values ('11111111-1111-4111-8111-111111111111',
          'b0000000-0000-4000-8000-000000000002', 'cross-owner N4');
  insert into pg_temp.test_results values
    ('N4 decisão -> projeto de B', false,
     'FAIL: insert cross-owner foi ACEITO (FK composta ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N4 decisão -> projeto de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- N5: A vincula checkpoint à missão de B.
do $$
begin
  insert into public.checkpoints (owner_id, mission_id, state)
  values ('11111111-1111-4111-8111-111111111111',
          'b0000000-0000-4000-8000-000000000003', '{"teste":"N5"}'::jsonb);
  insert into pg_temp.test_results values
    ('N5 checkpoint -> missão de B', false,
     'FAIL: insert cross-owner foi ACEITO (FK composta ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N5 checkpoint -> missão de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- N6: A vincula agent_run à missão de B.
do $$
begin
  insert into public.agent_runs (owner_id, mission_id, agent)
  values ('11111111-1111-4111-8111-111111111111',
          'b0000000-0000-4000-8000-000000000003', 'teste-n6');
  insert into pg_temp.test_results values
    ('N6 agent_run -> missão de B', false,
     'FAIL: insert cross-owner foi ACEITO (FK composta ausente?)');
exception when others then
  insert into pg_temp.test_results values
    ('N6 agent_run -> missão de B', true, 'rejeitado: ' || sqlerrm);
end $$;

-- ----------------------------------------------------------------------------
-- ISOLAMENTO: A não lê nem escreve linha de B (RLS).
-- ----------------------------------------------------------------------------

-- I1: A não enxerga a conversa de B (0 linhas).
do $$
declare n int;
begin
  select count(*) into n
    from public.conversations
   where id = 'b0000000-0000-4000-8000-000000000001';
  insert into pg_temp.test_results values
    ('I1 A não enxerga conversa de B', n = 0,
     'linhas visíveis de B para A: ' || n);
exception when others then
  insert into pg_temp.test_results values
    ('I1 A não enxerga conversa de B', false, 'erro inesperado: ' || sqlerrm);
end $$;

-- I2: update de A em linha de B afeta 0 linhas.
do $$
declare n int;
begin
  update public.conversations
     set title = 'invadido por A'
   where id = 'b0000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  insert into pg_temp.test_results values
    ('I2 update de A em linha de B afeta 0', n = 0,
     'linhas afetadas: ' || n);
exception when others then
  insert into pg_temp.test_results values
    ('I2 update de A em linha de B afeta 0', false, 'erro inesperado: ' || sqlerrm);
end $$;

-- ----------------------------------------------------------------------------
-- POSITIVOS same-owner: o caminho legítimo continua funcionando para A.
-- ----------------------------------------------------------------------------

-- P1: conversa + mensagem do mesmo dono (A).
do $$
declare v_conv uuid;
begin
  insert into public.conversations (owner_id, title)
  values ('11111111-1111-4111-8111-111111111111', 'conversa nova de A (teste)')
  returning id into v_conv;
  insert into public.messages (owner_id, conversation_id, role, content)
  values ('11111111-1111-4111-8111-111111111111', v_conv, 'user', 'same-owner P1');
  insert into pg_temp.test_results values
    ('P1 conversa+mensagem same-owner', true, 'ok');
exception when others then
  insert into pg_temp.test_results values
    ('P1 conversa+mensagem same-owner', false, 'FAIL: erro inesperado: ' || sqlerrm);
end $$;

-- P2: projeto + missão + checkpoint (+ decisão + agent_run) do mesmo dono (A).
do $$
declare v_proj uuid; v_mission uuid;
begin
  insert into public.projects (owner_id, slug, name)
  values ('11111111-1111-4111-8111-111111111111', 'projeto-a-novo-teste', 'projeto novo de A (teste)')
  returning id into v_proj;
  insert into public.missions (owner_id, project_id, title)
  values ('11111111-1111-4111-8111-111111111111', v_proj, 'missão nova de A (teste)')
  returning id into v_mission;
  insert into public.checkpoints (owner_id, mission_id, state)
  values ('11111111-1111-4111-8111-111111111111', v_mission, '{"teste":"P2"}'::jsonb);
  insert into public.decisions (owner_id, project_id, title)
  values ('11111111-1111-4111-8111-111111111111', v_proj, 'decisão de A (teste)');
  insert into public.agent_runs (owner_id, mission_id, agent)
  values ('11111111-1111-4111-8111-111111111111', v_mission, 'teste-p2');
  insert into pg_temp.test_results values
    ('P2 projeto+missão+checkpoint+decisão+agent_run same-owner', true, 'ok');
exception when others then
  insert into pg_temp.test_results values
    ('P2 projeto+missão+checkpoint+decisão+agent_run same-owner', false,
     'FAIL: erro inesperado: ' || sqlerrm);
end $$;

-- ----------------------------------------------------------------------------
-- ANON: sem login, tabela privada não é legível.
-- (reset role antes: authenticated não é membro de anon, a troca passa por
-- postgres.)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

-- I3: anon não lê conversations (0 linhas via RLS, ou permission denied se
-- nem grant existir — ambos são PASS).
do $$
declare n int;
begin
  select count(*) into n from public.conversations;
  insert into pg_temp.test_results values
    ('I3 anon não lê conversations', n = 0,
     'linhas visíveis para anon: ' || n);
exception
  when insufficient_privilege then
    insert into pg_temp.test_results values
      ('I3 anon não lê conversations', true,
       'permission denied (sem grant para anon): ' || sqlerrm);
  when others then
    insert into pg_temp.test_results values
      ('I3 anon não lê conversations', false, 'erro inesperado: ' || sqlerrm);
end $$;

-- ----------------------------------------------------------------------------
-- Resumo (de volta como postgres) e ROLLBACK: nada deste teste persiste.
-- ----------------------------------------------------------------------------
reset role;

select case_name,
       case when passed then 'PASS' else 'FAIL' end as resultado,
       detail
  from pg_temp.test_results
 order by passed, case_name;

do $$
declare
  v_total int;
  v_pass  int;
  v_fail  int;
begin
  select count(*),
         count(*) filter (where passed),
         count(*) filter (where not passed)
    into v_total, v_pass, v_fail
    from pg_temp.test_results;
  raise notice '0004 cross-owner: % casos, % PASS, % FAIL (transação será revertida)',
    v_total, v_pass, v_fail;
  if v_fail > 0 then
    raise notice 'ATENÇÃO: há FAIL acima — integridade cross-owner NÃO comprovada.';
  end if;
end $$;

rollback;
