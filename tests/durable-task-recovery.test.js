/* F7 — testes de recuperação da fila durável (ver
 * ~/workspace/nash90s/f7-release/F7-MATRIX.md §5). Rodados e verificados
 * no clone 2026-12-09: 3/3 passando (suíte 1037/1037). Uma correção no
 * rascunho: o teste 3 esperava attempts === 2, mas o contrato
 * estabelecido (tests/worker.test.js:1742) é que `attempts` conta
 * tentativas que terminaram em falha — 1 falha + 1 retry OK = 1.
 *
 * O harness `durableStorageHarness` é cópia fiel do de
 * tests/memory-durable-restart.test.js (não exportado de lá). O padrão
 * do executor que completa (`delta.plan` + onStep + steps com evidência)
 * é o mesmo do teste "alarm persists per-step evidence…" daquele arquivo.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";
import { buildToolFingerprint } from "../src/durable-task-policy.js";

function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async deleteAlarm() {},
    async setAlarm() {},
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const transaction = {
          get: async key => structuredClone(records.get(key)),
          put: async (key, value) => records.set(key, structuredClone(value)),
          delete: async key => records.delete(key),
          list: async () => new Map([...records].map(([key, value]) => [key, structuredClone(value)])),
        };
        return callback(transaction);
      });
      transactionTail = run.catch(() => {});
      return run;
    },
  };
  return storage;
}

/* Executor que completa: 1 etapa determinística delta.plan com evidência
 * (mesmo padrão do teste de evidência por etapa existente). */
async function succeedingExecutor({ onStep }) {
  const inputFingerprint = await buildToolFingerprint("delta.plan", { mode: "direct", objective: "Concluir a tarefa recuperada" });
  const result = { plan: "Plano determinístico da tarefa recuperada" };
  await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint, status: "running" });
  await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint, status: "completed", result });
  return {
    answer: "Tarefa recuperada e concluída.",
    steps: [{ toolId: "delta.plan", status: "completed", result: { status: "completed", output: result } }],
    stopped: "final",
  };
}

function baseJob(overrides = {}) {
  const now = Date.now();
  const id = overrides.id || "ffffffff-ffff-4fff-8fff-ffffffffffff";
  return {
    id,
    missionId: id,
    title: "Recuperação F7",
    input: "Concluir após recuperação da fila.",
    status: "queued",
    attempts: 0,
    retryCount: 0,
    steps: [],
    cursor: 0,
    completedResults: [],
    checkpoint: null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    ...overrides,
  };
}

async function readJob(storage) {
  return (await storage.get("nash:durable-jobs:v1")).jobs[0];
}

test("alarm reclaims a running job whose lease expired and completes it", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [baseJob({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      status: "running",
      executionId: "execution-old",
      leaseUntil: now - 1000,
      checkpoint: { stage: "started", missionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cursor: 0, startedAt: new Date(now - 60000).toISOString() },
    })],
  });
  const instance = new NashMemory({ storage }, {}, { runBackgroundAgentJob: succeedingExecutor });
  await instance.alarm();
  const job = await readJob(storage);
  assert.equal(job.status, "completed");
  assert.equal(job.executionId, null);
  assert.equal(job.leaseUntil, null);
  assert.equal(job.error, null);
  assert.equal(job.checkpoint.status, "completed");
  assert.equal(job.steps[0].status, "completed");
});

test("alarm records a permanent executor failure with reason and schedules no retry", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [baseJob({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => { throw new TypeError("Unexpected TypeError in task handler"); },
  });
  await instance.alarm();
  const job = await readJob(storage);
  assert.equal(job.status, "failed");
  assert.equal(job.attempts, 1);
  assert.equal(job.retryCount, 0);
  assert.equal(job.retryAt, null);
  assert.equal(job.nextAttemptAt, null);
  assert.equal(job.checkpoint.stage, "failed");
  assert.deepEqual(job.checkpoint.failure, { kind: "permanent", reason: "non_retryable_execution_failure" });
  assert.match(job.error, /Falha não recuperável/);
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items[0].type, "task_failed");
  assert.equal(notifications.items[0].jobId, job.id);
});

test("alarm retries a transient failure and completes the job on the next due cycle", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [baseJob({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" })],
  });
  const failing = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => { throw Object.assign(new Error("Upstream temporarily unavailable"), { status: 503 }); },
  });
  await failing.alarm();
  const afterFailure = await readJob(storage);
  assert.equal(afterFailure.status, "retrying");
  assert.equal(afterFailure.retryCount, 1);
  assert.ok(Date.parse(afterFailure.nextAttemptAt) > Date.now());
  // Simula o vencimento do backoff (5 s) sem esperar de verdade: o
  // relógio do teste avança o registro, o alarme só lê o prazo.
  const record = await storage.get("nash:durable-jobs:v1");
  record.jobs[0].nextAttemptAt = new Date(Date.now() - 1000).toISOString();
  record.jobs[0].retryAt = Date.now() - 1000;
  await storage.put("nash:durable-jobs:v1", record);
  // Segunda instância = recriação do DO, mesmo armazenamento.
  const succeeding = new NashMemory({ storage }, {}, { runBackgroundAgentJob: succeedingExecutor });
  await succeeding.alarm();
  const job = await readJob(storage);
  assert.equal(job.status, "completed");
  assert.equal(job.retryCount, 1);
  // `attempts` conta tentativas que TERMINARAM em falha, não execuções
  // totais: 1 falha transitória + 1 retry bem-sucedido = 1. Contrato
  // estabelecido em tests/worker.test.js ("durable task runner records
  // a retry and completes on the next attempt", attempts === 1 após o
  // retry). O rascunho original esperava 2 — divergência do rascunho,
  // não do código (src/memory.js:907 só incrementa no caminho de falha).
  assert.equal(job.attempts, 1);
  assert.equal(job.error, null);
  assert.equal(job.checkpoint.status, "completed");
});
