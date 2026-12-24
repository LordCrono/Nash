import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  JsonFileStore,
  MemoryStore,
  TaskOrchestrator,
  detectOperationConflict,
  missionActions,
  normalizeMission,
  summarizeMissions,
} from '../src/index.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mission(id, overrides = {}) {
  return {
    id,
    name: `Missão ${id}`,
    objective: `Objetivo ${id}`,
    priority: 'P2',
    responsible: 'teste',
    resources: { branch: `feat/${id}`, files: [`${id}.txt`] },
    ...overrides,
  };
}

test('executa duas missões simultaneamente', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 2 } });
  let active = 0;
  let maxActive = 0;
  const executor = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(30);
    active -= 1;
    return { ok: true };
  };
  await orchestrator.register(mission('a'), { executor });
  await orchestrator.register(mission('b'), { executor });
  const result = await orchestrator.runAvailable();
  assert.equal(maxActive, 2);
  assert.deepEqual(result.map((item) => item.state), ['COMPLETED', 'COMPLETED']);
});

test('executa dez missões respeitando limite de concorrência', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 3, cpu: 10 } });
  let active = 0;
  let maxActive = 0;
  let completed = 0;
  const executor = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(10);
    active -= 1;
    completed += 1;
    return { ok: true };
  };
  for (let index = 0; index < 10; index += 1) {
    await orchestrator.register(mission(`m${index}`), { executor });
  }
  const result = await orchestrator.runAvailable();
  assert.equal(completed, 10);
  assert.equal(maxActive, 3);
  assert.equal(result.filter((item) => item.state === 'COMPLETED').length, 10);
});

test('dependência espera, independente avança e dependente retoma automaticamente', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 2 } });
  const order = [];
  await orchestrator.register(mission('base'), {
    executor: async () => {
      await delay(25);
      order.push('base');
      return true;
    },
  });
  await orchestrator.register(mission('dependente', { dependencies: ['base'] }), {
    executor: async () => {
      order.push('dependente');
      return true;
    },
  });
  await orchestrator.register(mission('independente'), {
    executor: async () => {
      order.push('independente');
      return true;
    },
  });
  const result = await orchestrator.runAvailable();
  assert.ok(order.indexOf('independente') < order.indexOf('base'));
  assert.ok(order.indexOf('base') < order.indexOf('dependente'));
  assert.equal(result.every((item) => item.state === 'COMPLETED'), true);
});

test('falha de uma missão não interrompe as outras e bloqueia só dependentes', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 3 } });
  await orchestrator.register(mission('falha', { maxAttempts: 1 }), {
    executor: async () => {
      throw new Error('falha isolada');
    },
  });
  await orchestrator.register(mission('dependente-da-falha', { dependencies: ['falha'] }), {
    executor: async () => true,
  });
  await orchestrator.register(mission('sobrevivente'), { executor: async () => true });
  const result = await orchestrator.runAvailable();
  const byId = Object.fromEntries(result.map((item) => [item.id, item.state]));
  assert.deepEqual(byId, {
    falha: 'FAILED',
    'dependente-da-falha': 'BLOCKED',
    sobrevivente: 'COMPLETED',
  });
});

test('reinicialização recupera checkpoint e não repete etapa concluída', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nash-operations-'));
  const path = join(directory, 'missions.json');
  const initial = new JsonFileStore(path);
  await initial.save({
    version: 1,
    events: [],
    missions: [
      normalizeMission({
        ...mission('recuperavel', { steps: ['um', 'dois'] }),
        state: 'RUNNING',
        attempts: 1,
        checkpoint: { summary: 'Etapa um concluída.', completedSteps: ['um'], data: { stepResults: { um: 'ok' } } },
      }),
    ],
  });

  let stepOneCalls = 0;
  let stepTwoCalls = 0;
  const orchestrator = new TaskOrchestrator({
    store: new JsonFileStore(path),
    executors: {
      recuperavel: {
        um: async () => {
          stepOneCalls += 1;
          return 'duplicado';
        },
        dois: async () => {
          stepTwoCalls += 1;
          return 'ok';
        },
      },
    },
  });
  assert.deepEqual(await orchestrator.recover(), ['recuperavel']);
  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'COMPLETED');
  assert.equal(stepOneCalls, 0);
  assert.equal(stepTwoCalls, 1);
  const persisted = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(persisted.missions[0].state, 'COMPLETED');
  assert.deepEqual(persisted.missions[0].checkpoint.completedSteps, ['um', 'dois']);
});

test('conflito de arquivo serializa missões e conflito de branch é detectado', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 2, cpu: 10 } });
  let active = 0;
  let maxActive = 0;
  const executor = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(20);
    active -= 1;
    return true;
  };
  await orchestrator.register(
    mission('arquivo-a', { resources: { branch: 'feat/a', files: ['compartilhado.txt'] } }),
    { executor },
  );
  await orchestrator.register(
    mission('arquivo-b', { resources: { branch: 'feat/b', files: ['compartilhado.txt'] } }),
    { executor },
  );
  const result = await orchestrator.runAvailable();
  assert.equal(maxActive, 1);
  assert.equal(result.every((item) => item.state === 'COMPLETED'), true);

  const conflicts = detectOperationConflict(
    normalizeMission(mission('nova', { resources: { branch: 'feat/a', files: ['compartilhado.txt'] } })),
    result.map((item) => ({ ...item, state: 'QUEUED' })),
  );
  assert.ok(conflicts.some((item) => item.type === 'file'));
  assert.ok(conflicts.some((item) => item.type === 'branch'));
});

test('API indisponível usa retry com backoff e conclui sem duplicar etapa', async () => {
  const sleeps = [];
  const orchestrator = new TaskOrchestrator({
    sleep: async (ms) => sleeps.push(ms),
    retry: { baseDelayMs: 10, maxDelayMs: 100 },
  });
  let calls = 0;
  await orchestrator.register(mission('api', { maxAttempts: 3, steps: ['chamar'] }), {
    executor: {
      chamar: async () => {
        calls += 1;
        if (calls < 3) {
          const error = new Error('API indisponível');
          error.code = 'API_UNAVAILABLE';
          throw error;
        }
        return { ok: true };
      },
    },
  });
  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'COMPLETED');
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [10, 20]);
  assert.deepEqual(result.checkpoint.completedSteps, ['chamar']);
});

test('reexecução e registro duplicado são idempotentes', async () => {
  const orchestrator = new TaskOrchestrator();
  let calls = 0;
  const first = await orchestrator.register(mission('unica', { idempotencyKey: 'mesma-operacao' }), {
    executor: async () => {
      calls += 1;
      return true;
    },
  });
  const duplicate = await orchestrator.register(mission('outra', { idempotencyKey: 'mesma-operacao' }), {
    executor: async () => {
      calls += 100;
      return true;
    },
  });
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.mission.id, 'unica');
  await orchestrator.runAvailable();
  await orchestrator.runAvailable();
  assert.equal(calls, 1);
  assert.equal((await orchestrator.list()).length, 1);
});

test('prioridade P0 roda antes de P4 com concorrência um', async () => {
  const orchestrator = new TaskOrchestrator({ limits: { concurrency: 1 } });
  const order = [];
  await orchestrator.register(mission('arsenal', { priority: 'P4' }), {
    executor: async () => order.push('arsenal'),
  });
  await orchestrator.register(mission('resgate', { priority: 'P0' }), {
    executor: async () => order.push('resgate'),
  });
  await orchestrator.runAvailable();
  assert.deepEqual(order, ['resgate', 'arsenal']);
});

test('limite de recursos faz missão aguardar sem bloquear missão menor', async () => {
  const orchestrator = new TaskOrchestrator({
    limits: { concurrency: 3, cpu: 2, memoryMb: 1024, storageMb: 1024, apiUnits: 10 },
  });
  const order = [];
  await orchestrator.register(
    mission('pesada-a', { resources: { branch: 'feat/a', files: ['a'], cpu: 2 } }),
    {
      executor: async () => {
        await delay(25);
        order.push('pesada-a');
      },
    },
  );
  await orchestrator.register(
    mission('pesada-b', { resources: { branch: 'feat/b', files: ['b'], cpu: 2 } }),
    { executor: async () => order.push('pesada-b') },
  );
  await orchestrator.register(
    mission('leve', { resources: { branch: 'feat/c', files: ['c'], cpu: 0 } }),
    { executor: async () => order.push('leve') },
  );
  const result = await orchestrator.runAvailable();
  assert.ok(order.indexOf('leve') < order.indexOf('pesada-b'));
  assert.equal(result.every((item) => item.state === 'COMPLETED'), true);
});

test('executor travado é isolado por heartbeat e missão independente conclui', async () => {
  const orchestrator = new TaskOrchestrator({
    limits: { concurrency: 2 },
    heartbeatTimeoutMs: 20,
    sleep: async () => {},
  });
  await orchestrator.register(mission('travada', { maxAttempts: 1 }), {
    executor: async () => new Promise(() => {}),
  });
  await orchestrator.register(mission('livre'), { executor: async () => true });
  const result = await orchestrator.runAvailable();
  const byId = Object.fromEntries(result.map((item) => [item.id, item]));
  assert.equal(byId.travada.state, 'BLOCKED');
  assert.equal(byId.travada.error.code, 'EXECUTOR_STUCK');
  assert.equal(byId.livre.state, 'COMPLETED');
});

test('pausa cooperativa preserva checkpoint e retomada conclui', async () => {
  const orchestrator = new TaskOrchestrator();
  await orchestrator.register(mission('pausavel', { steps: ['um', 'dois'] }), {
    executor: {
      um: async () => {
        await orchestrator.pause('pausavel');
        return 'ok';
      },
      dois: async () => 'ok',
    },
  });
  let [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'WAITING');
  assert.deepEqual(result.checkpoint.completedSteps, ['um']);
  await orchestrator.resume('pausavel');
  [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'COMPLETED');
  assert.deepEqual(result.checkpoint.completedSteps, ['um', 'dois']);
});

test('cancelamento preserva registro e segredos são redigidos', async () => {
  const store = new MemoryStore();
  const orchestrator = new TaskOrchestrator({ store });
  await orchestrator.register(mission('cancelavel'), {
    executor: async ({ log }) => {
      await log('Authorization: Bearer segredo-super-secreto', { apiKey: 'abc123' });
      await delay(30);
      return { token: 'não-persistir' };
    },
  });
  const running = orchestrator.execute('cancelavel');
  await delay(5);
  const cancelled = await orchestrator.cancel('cancelavel');
  assert.equal(cancelled.state, 'CANCELLED');
  await running;
  const persisted = JSON.stringify(await store.load());
  assert.equal(persisted.includes('segredo-super-secreto'), false);
  assert.equal(persisted.includes('abc123'), false);
  assert.equal(persisted.includes('não-persistir'), false);
  assert.equal((await orchestrator.list()).length, 1);
});

test('executor ausente bloqueia sem simular e painel marca ações pendentes', async () => {
  const orchestrator = new TaskOrchestrator();
  await orchestrator.register(mission('sem-executor'));
  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'BLOCKED');
  assert.match(result.nextAction, /executor real/i);
  const summary = summarizeMissions([result]);
  assert.equal(summary.blocked, 1);
  assert.ok(missionActions(result).every((action) => action.enabled === false));
  assert.ok(missionActions(result).every((action) => action.status === 'pending-backend'));
});
