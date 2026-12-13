// Executor local efêmero — fila, idempotência, retry, recuperação, custo.
// O dispatcher falso aqui testa a FILA; a execução real de ferramenta é
// provada em top5-adapters.test.js e nos jobs da rota operacional.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobQueue } from '../executor/job-queue.js';

function store() {
  return join(mkdtempSync(join(tmpdir(), 'nash-executor-')), 'jobs.json');
}
const noSleep = async () => {};

test('enqueue + runAll completa e registra custo R$ 0 e recursos', async () => {
  const q = new JobQueue({
    storePath: store(), sleep: noSleep,
    orchestrator: { execute: async () => ({ ok: true, tool: 'DuckDB', result: { rows: 3 }, tried: [] }) },
  });
  const { job, deduplicated } = q.enqueue({ capability: 'SQL analítico', operation: 'analyze', params: { sql: 'select 1' } });
  assert.equal(deduplicated, false);
  const summary = await q.runAll();
  assert.deepEqual(summary, { completed: 1, failed: 0, skipped: 0 });
  const done = q.get(job.id);
  assert.equal(done.state, 'COMPLETED');
  assert.equal(done.tool, 'DuckDB');
  assert.equal(done.cost.amount, 0);
  assert.equal(done.resources.length, 1);
  assert.equal(done.resources[0].costBrl, 0);
});

test('idempotência: mesmo job não duplica nem reexecuta', async () => {
  let calls = 0;
  const q = new JobQueue({
    storePath: store(), sleep: noSleep,
    orchestrator: { execute: async () => { calls += 1; return { ok: true, tool: 'MarkItDown', result: {}, tried: [] }; } },
  });
  const a = q.enqueue({ capability: 'HTML', operation: 'convert', params: { path: 'x.html' } });
  const b = q.enqueue({ capability: 'HTML', operation: 'convert', params: { path: 'x.html' } });
  assert.equal(b.deduplicated, true);
  assert.equal(a.job.id, b.job.id);
  await q.runAll();
  await q.runAll();
  assert.equal(calls, 1);
});

test('retry com backoff em falha transitória; sucesso na 3ª tentativa', async () => {
  let calls = 0;
  const sleeps = [];
  const q = new JobQueue({
    storePath: store(), backoffMs: 10, sleep: async (ms) => { sleeps.push(ms); },
    orchestrator: {
      execute: async () => {
        calls += 1;
        return calls < 3
          ? { ok: false, error: 'timeout', tried: [{ tool: 'DuckDB', error: 'TIMEOUT' }] }
          : { ok: true, tool: 'DuckDB', result: {}, tried: [] };
      },
    },
  });
  q.enqueue({ capability: 'SQL analítico', operation: 'analyze' });
  const summary = await q.runAll();
  assert.equal(summary.completed, 1);
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [10, 20]);
});

test('recusa de gate/sem candidata é terminal (sem retry)', async () => {
  let calls = 0;
  const q = new JobQueue({
    storePath: store(), sleep: noSleep,
    orchestrator: { execute: async () => { calls += 1; return { ok: false, error: 'nenhuma ferramenta executável', tried: [] }; } },
  });
  const { job } = q.enqueue({ capability: 'separação de stems', operation: 'separate' });
  const summary = await q.runAll();
  assert.equal(summary.failed, 1);
  assert.equal(calls, 1);
  assert.equal(q.get(job.id).state, 'FAILED');
});

test('falha de um job não impede os seguintes', async () => {
  const q = new JobQueue({
    storePath: store(), sleep: noSleep, maxAttempts: 1,
    orchestrator: {
      execute: async (cap) => (cap === 'HTML'
        ? { ok: false, error: 'boom', tried: [{ tool: 'MarkItDown', error: 'EXECUTION_FAILED' }] }
        : { ok: true, tool: 'DuckDB', result: {}, tried: [] }),
    },
  });
  q.enqueue({ capability: 'HTML', operation: 'convert' });
  q.enqueue({ capability: 'SQL analítico', operation: 'analyze' });
  const summary = await q.runAll();
  assert.deepEqual(summary, { completed: 1, failed: 1, skipped: 0 });
});

test('recuperação após reinicialização: RUNNING volta à fila e completa', async () => {
  const path = store();
  const q1 = new JobQueue({
    storePath: path, sleep: noSleep,
    orchestrator: { execute: async () => ({ ok: true, tool: 'DuckDB', result: {}, tried: [] }) },
  });
  const { job } = q1.enqueue({ capability: 'SQL analítico', operation: 'analyze' });
  // Simula morte do processo no meio da execução: checkpoint RUNNING.
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  raw.jobs[0].state = 'RUNNING';
  raw.jobs[0].attempts = 1;
  writeFileSync(path, JSON.stringify(raw));
  const q2 = new JobQueue({
    storePath: path, sleep: noSleep,
    orchestrator: { execute: async () => ({ ok: true, tool: 'DuckDB', result: { ok: 1 }, tried: [] }) },
  });
  assert.equal(q2.get(job.id).state, 'QUEUED');
  assert.equal(q2.get(job.id).recovered, 1);
  const summary = await q2.runAll();
  assert.equal(summary.completed, 1);
  assert.equal(q2.get(job.id).state, 'COMPLETED');
});

test('params acima do limite são recusados antes de enfileirar', () => {
  const q = new JobQueue({
    storePath: store(), sleep: noSleep,
    orchestrator: { execute: async () => ({ ok: true, tried: [] }) },
  });
  assert.throws(
    () => q.enqueue({ capability: 'HTML', operation: 'convert', params: { blob: 'x'.repeat(300 * 1024) } }),
    /acima do limite/);
  assert.equal(q.list().length, 0);
});

test('checkpoint persiste em disco a cada transição', async () => {
  const path = store();
  const q = new JobQueue({
    storePath: path, sleep: noSleep,
    orchestrator: { execute: async () => ({ ok: true, tool: 'DuckDB', result: {}, tried: [] }) },
  });
  q.enqueue({ capability: 'SQL analítico', operation: 'analyze' });
  await q.runAll();
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(raw.jobs[0].state, 'COMPLETED');
  assert.deepEqual(raw.jobs[0].checkpoints.map((c) => c.state), ['QUEUED', 'RUNNING', 'COMPLETED']);
});
