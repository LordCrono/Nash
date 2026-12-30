import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  JsonFileStore,
  MemoryStore,
  ResourceLockManager,
  TaskOrchestrator,
  normalizeMission,
  redact,
} from '../src/index.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mission = (id, overrides = {}) => ({
  id,
  name: id,
  objective: `Objetivo ${id}`,
  priority: 'P2',
  resources: { branch: `feat/${id}`, files: [`${id}.txt`] },
  ...overrides,
});

test('timeout coloca executor em quarentena sem retry nem próxima etapa', async () => {
  const orchestrator = new TaskOrchestrator({
    heartbeatTimeoutMs: 20,
    quarantineGraceMs: 10,
    sleep: async () => {},
  });
  let secondStepCalls = 0;
  await orchestrator.register(mission('zombie', { maxAttempts: 3, steps: ['lenta', 'seguinte'] }), {
    executor: {
      lenta: async () => {
        await delay(100);
        return 'tarde';
      },
      seguinte: async () => {
        secondStepCalls += 1;
        return 'não deveria rodar';
      },
    },
  });
  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.error.code, 'EXECUTOR_STUCK');
  assert.equal(result.attempts, 1);
  await delay(130);
  const settled = await orchestrator.get('zombie');
  assert.equal(secondStepCalls, 0);
  assert.deepEqual(settled.checkpoint.completedSteps, []);
  assert.match(settled.nextAction, /retomar explicitamente/i);
});

test('missão BLOCKED retoma automaticamente quando executor é registrado', async () => {
  const orchestrator = new TaskOrchestrator();
  await orchestrator.register(mission('retomavel'));
  let [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'BLOCKED');
  await orchestrator.register(mission('retomavel'), { executor: async () => true });
  [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'COMPLETED');
});

test('init concorrente não perde missões', async () => {
  let loads = 0;
  const store = {
    async load() {
      loads += 1;
      await delay(20);
      return { version: 1, missions: [], events: [] };
    },
    async save(state) {
      return state;
    },
  };
  const orchestrator = new TaskOrchestrator({ store });
  await Promise.all([
    orchestrator.register(mission('a'), { executor: async () => true }),
    orchestrator.register(mission('b'), { executor: async () => true }),
  ]);
  assert.equal(loads, 1);
  assert.equal((await orchestrator.list()).length, 2);
});

test('falha transitória de persistência não envenena saves seguintes', async () => {
  let failures = 1;
  const store = new MemoryStore();
  const originalSave = store.save.bind(store);
  store.save = async (state) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('disco temporariamente indisponível');
    }
    return originalSave(state);
  };
  const orchestrator = new TaskOrchestrator({ store });
  await assert.rejects(() => orchestrator.register(mission('persistente'), { executor: async () => true }));
  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'COMPLETED');
  assert.equal((await orchestrator.summary()).persistenceError, null);
});

test('stop sem drenagem devolve missão à espera sem consumir retry', async () => {
  const orchestrator = new TaskOrchestrator({ sleep: async () => {} });
  let calls = 0;
  await orchestrator.register(mission('paravel', { maxAttempts: 3 }), {
    executor: async ({ signal }) => {
      calls += 1;
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    },
  });
  const running = orchestrator.execute('paravel');
  await delay(10);
  const summary = await orchestrator.stop({ drain: false });
  await running;
  const result = await orchestrator.get('paravel');
  assert.equal(calls, 1);
  assert.equal(result.state, 'WAITING');
  assert.equal(result.attempts, 0);
  assert.equal(summary.failed, 0);
});

test('recover não toca missão ativa no mesmo processo', async () => {
  const orchestrator = new TaskOrchestrator();
  await orchestrator.register(mission('ativa'), {
    executor: async () => {
      await delay(40);
      return true;
    },
  });
  const running = orchestrator.execute('ativa');
  await delay(10);
  assert.deepEqual(await orchestrator.recover({ force: true }), []);
  assert.equal((await running).state, 'COMPLETED');
});

test('execute direto respeita concorrência e limites inválidos são rejeitados', async () => {
  assert.throws(() => new TaskOrchestrator({ limits: { concurrency: Number.NaN } }), /concurrency/);
  assert.throws(() => new TaskOrchestrator({ limits: { concurrency: 0 } }), /concurrency/);
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 1, cpu: 10 } });
  let active = 0;
  let maxActive = 0;
  const executor = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(20);
    active -= 1;
    return true;
  };
  for (const id of ['a', 'b', 'c']) await orchestrator.register(mission(id), { executor });
  await Promise.all([orchestrator.execute('a'), orchestrator.execute('b'), orchestrator.execute('c')]);
  assert.equal(maxActive, 1);
});

test('redação cobre variantes comuns e estado vivo', async () => {
  const samples = [
    'sk-abc123',
    'https://example.test/?access_token=abc123',
    'Authorization: Basic abc123',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature',
    'postgres://user:password123@localhost/db',
  ];
  for (const sample of samples) assert.equal(redact(sample).includes('abc123'), false);
  assert.equal(redact(samples[4]).includes('password123'), false);
  assert.deepEqual(redact({ auth: 'x', sessionId: 'y', pwd: 'z' }), {
    auth: '[REDACTED]',
    sessionId: '[REDACTED]',
    pwd: '[REDACTED]',
  });

  const orchestrator = new TaskOrchestrator();
  await orchestrator.register(mission('segredo'), { executor: async () => true });
  await orchestrator.checkpoint('segredo', { summary: 'Bearer segredo-vivo' });
  assert.equal((await orchestrator.get('segredo')).checkpoint.summary.includes('segredo-vivo'), false);
});

test('JsonFileStore serializa saves, valida estado e recusa sobrescrita externa', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nash-store-'));
  const path = join(directory, 'missions.json');
  const store = new JsonFileStore(path);
  await store.load();
  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      store.save({ version: 1, updatedAt: null, note: `v${index}`, missions: [], events: [] }),
    ),
  );
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'v19');

  await writeFile(path, JSON.stringify({ version: 1, note: 'externo', missions: [], events: [] }));
  await assert.rejects(
    () => store.save({ version: 1, note: 'sobrescrever', missions: [], events: [] }),
    /mudou fora desta instância/,
  );
  await assert.rejects(async () => {
    const invalid = new JsonFileStore(join(directory, 'invalid.json'));
    await writeFile(invalid.path, 'null');
    await invalid.load();
  }, /objeto JSON/);
});

test('locks reconhecem glob e reaquisição não encurta TTL', () => {
  let now = 1000;
  const locks = new ResourceLockManager({ now: () => now });
  assert.equal(locks.tryAcquire('a', ['file:operations/**'], { ttlMs: 1000 }).acquired, true);
  assert.equal(locks.tryAcquire('b', ['file:operations/src/x.js']).acquired, false);
  assert.equal(locks.tryAcquire('a', ['file:operations/**'], { ttlMs: 10 }).acquired, true);
  now += 100;
  assert.equal(locks.tryAcquire('b', ['file:operations/src/x.js']).acquired, false);
  assert.throws(() => locks.tryAcquire('a', ['file:x'], { ttlMs: 0 }), /ttlMs/);
});

test('modelo rejeita prioridade herdada, estado importado e duplicidades', async () => {
  assert.throws(() => normalizeMission(mission('x', { priority: 'toString' })), /Prioridade inválida/);
  assert.throws(() => normalizeMission(mission('x', { steps: ['a', 'a'] })), /etapas duplicadas/);
  const orchestrator = new TaskOrchestrator();
  await assert.rejects(() => orchestrator.register(mission('pronta', { state: 'COMPLETED' })), /estado inicial/);
});
