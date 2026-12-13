// Teste estrutural da migração 0004 (integridade cross-owner) e do script
// SQL negativo. Lê os arquivos como texto — NÃO conecta em banco nenhum.
// Caminhos relativos a este arquivo, como ficarão no repo:
//   supabase/tests/hardening-structural.test.js
//   supabase/migrations/0004_cross_owner_integrity.sql
//   supabase/tests/sql/0004_cross_owner_negative.sql

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../migrations/0004_cross_owner_integrity.sql', import.meta.url),
  'utf8',
);
const negative = readFileSync(
  new URL('./sql/0004_cross_owner_negative.sql', import.meta.url),
  'utf8',
);

// Normaliza para casar SQL independente de quebra de linha/caixa.
const squash = (s) => s.toLowerCase().replace(/\s+/g, ' ');
// Remove linhas de comentário SQL para as checagens de sintaxe não casarem
// com texto explicativo (ex.: menções a SET NULL nos comentários).
const stripComments = (s) =>
  s
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');

const mig = squash(stripComments(migration));
const neg = squash(stripComments(negative));

// --- FKs compostas: as 5 relações -------------------------------------------
const compositeFks = [
  ['messages', 'foreign key (conversation_id, owner_id) references public.conversations (id, owner_id) on delete cascade'],
  ['checkpoints', 'foreign key (mission_id, owner_id) references public.missions (id, owner_id) on delete cascade'],
  ['decisions', 'foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete set null (project_id)'],
  ['missions', 'foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete set null (project_id)'],
  ['agent_runs', 'foreign key (mission_id, owner_id) references public.missions (id, owner_id) on delete set null (mission_id)'],
];

for (const [table, fk] of compositeFks) {
  test(`FK composta presente: ${table}`, () => {
    assert.ok(mig.includes(fk), `não achei na migração: ${fk}`);
  });
}

test('cascade só nas 2 relações NOT NULL (messages, checkpoints)', () => {
  assert.equal(mig.match(/on delete cascade/g)?.length, 2);
});

test('set null sempre só na coluna do pai, nunca no owner_id', () => {
  // Nenhum "on delete set null" pelado (anularia owner_id NOT NULL também).
  assert.ok(!/on delete set null(?!\s*\()/.test(mig));
  assert.equal(mig.match(/on delete set null \(project_id\)/g)?.length, 2);
  assert.equal(mig.match(/on delete set null \(mission_id\)/g)?.length, 1);
});

// --- Unique (id, owner_id) nas 3 tabelas-pai ---------------------------------
for (const parent of ['conversations', 'projects', 'missions']) {
  test(`unique (id, owner_id) declarada para ${parent}`, () => {
    assert.ok(
      mig.includes(`('${parent}', '${parent}_id_owner_key')`),
      `tabela-pai ${parent} fora da lista de uniques`,
    );
  });
}

test('cláusula unique (id, owner_id) presente na migração', () => {
  assert.ok(mig.includes('unique (id, owner_id)'));
});

// --- Idempotência -------------------------------------------------------------
test('guardas de idempotência via pg_constraint', () => {
  assert.ok(mig.includes('pg_constraint'));
  // unique guardada, FK composta guardada (not exists) e remoção dinâmica.
  assert.ok((mig.match(/if not exists/g) ?? []).length >= 2);
  assert.ok(mig.includes("c.contype = 'f'"));
  // Remoção mira só FK de coluna única (não derruba a composta ao reaplicar).
  assert.ok(mig.includes('array[t.col]'));
  assert.ok(mig.includes('drop constraint'));
});

test('índices de apoio com if not exists (5)', () => {
  assert.equal(mig.match(/create index if not exists/g)?.length, 5);
});

test('migração é transacional (begin/commit)', () => {
  assert.ok(mig.includes('begin;'));
  assert.ok(mig.trimEnd().endsWith('commit;'));
});

// --- Sem secrets ---------------------------------------------------------------
const secretPatterns = [
  /sb_secret_[A-Za-z0-9_-]{8,}/, // secret key do Supabase com valor
  /sbp_[A-Za-z0-9]{16,}/, // personal access token
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, // JWT embutido
  /(password|senha|passwd)\s*[:=]\s*['"][^'"]+['"]/i, // senha literal
  /service_role\s*(key)?\s*[:=]\s*\S+/i, // service_role com valor atribuído
];

for (const [name, content] of [
  ['migração', migration],
  ['script negativo', negative],
]) {
  test(`sem padrões de secret: ${name}`, () => {
    for (const pattern of secretPatterns) {
      assert.ok(!pattern.test(content), `padrão de secret casou: ${pattern}`);
    }
  });
}

// --- Script SQL negativo -------------------------------------------------------
test('script negativo marcado NOT RUN e transacional com ROLLBACK', () => {
  assert.ok(negative.includes('NOT RUN'));
  assert.ok(neg.includes('begin;'));
  assert.ok(neg.trimEnd().endsWith('rollback;'));
});

test('script negativo cria dois usuários de teste com UUIDs fixos', () => {
  assert.ok(neg.includes('insert into auth.users'));
  assert.ok(neg.includes('11111111-1111-4111-8111-111111111111'));
  assert.ok(neg.includes('22222222-2222-4222-8222-222222222222'));
  assert.ok(neg.includes('on conflict do nothing'));
});

test('script negativo simula auth.uid via role + request.jwt.claims', () => {
  assert.ok(neg.includes('set local role authenticated'));
  assert.ok(neg.includes('set local role anon'));
  assert.ok(neg.includes('request.jwt.claims'));
});

test('script negativo cobre os 6 casos cross-owner/owner alheio', () => {
  for (const label of [
    'n1 mensagem -> conversa de b',
    'n2 insert com owner_id de b',
    'n3 missão -> projeto de b',
    'n4 decisão -> projeto de b',
    'n5 checkpoint -> missão de b',
    'n6 agent_run -> missão de b',
  ]) {
    assert.ok(neg.includes(label), `caso ausente no script negativo: ${label}`);
  }
  // Cada negativo que não falhar deve acusar FAIL explícito.
  assert.ok((neg.match(/fail: insert/g) ?? []).length >= 6);
  assert.ok(neg.includes('exception when others'));
});

test('script negativo cobre isolamento e positivos same-owner', () => {
  for (const label of [
    'i1 a não enxerga conversa de b',
    'i2 update de a em linha de b afeta 0',
    'i3 anon não lê conversations',
    'p1 conversa+mensagem same-owner',
    'p2 projeto+missão+checkpoint+decisão+agent_run same-owner',
  ]) {
    assert.ok(neg.includes(label), `caso ausente no script negativo: ${label}`);
  }
});

test('script negativo resume com raise notice contando casos', () => {
  assert.ok(neg.includes('raise notice'));
  assert.ok(neg.includes('pg_temp.test_results'));
});
