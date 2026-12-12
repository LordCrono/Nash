import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../../src/memory.js";
import { createDurableObjectTaskScheduler } from "../../src/core/task-scheduler.js";
import { createCoreContainer } from "../../src/core/index.js";

// Real NashMemory + persistent-storage boundary: the Durable Object instance
// is recreated while storage remains, matching Cloudflare's restart model.
// This is stronger than a stub queue, but still not a deployed-Worker proof.
function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  const storage = {
    alarmAt: null,
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async setAlarm(timestamp) { storage.alarmAt = timestamp; },
    async deleteAlarm() { storage.alarmAt = null; },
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

function durableBinding(storage, dependencies = {}) {
  let instance = new NashMemory({ storage }, {}, dependencies);
  return {
    binding: {
      idFromName: () => "nash-owner-memory",
      get: () => ({ fetch: (input, init) => instance.fetch(new Request(input, init)) }),
    },
    recreate() {
      instance = new NashMemory({ storage }, {}, dependencies);
      return instance;
    },
    get instance() { return instance; },
  };
}

test("durable scheduler: CORE container wires NashMemory and survives instance recreation", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const container = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.equal(container.taskScheduler.durable, true);

  const job = await container.taskScheduler.schedule({
    title: "Missão CORE",
    input: "Persistir antes de executar",
    permissions: ["repository.read"],
    idempotencyKey: "core-durable-1",
  });
  assert.equal(job.status, "queued");
  assert.deepEqual(job.permissions, ["repository.read"]);
  assert.ok(storage.alarmAt > Date.now());
  assert.ok(storage.alarmAt <= Date.now() + 1500);

  durable.recreate();
  const restartedContainer = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.deepEqual(await restartedContainer.taskScheduler.get(job.id), job);
  assert.deepEqual((await restartedContainer.taskScheduler.list()).map(item => item.id), [job.id]);
  assert.deepEqual((await restartedContainer.taskScheduler.due()).map(item => item.id), [job.id]);
});

test("durable scheduler: idempotency deduplicates and conflicts are explicit", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });
  const first = await scheduler.schedule({
    title: "Uma vez",
    input: "Não duplicar",
    idempotencyKey: "same-mission-1",
  });
  const duplicate = await scheduler.schedule({
    title: "Uma vez",
    input: "Não duplicar",
    idempotencyKey: "same-mission-1",
  });
  assert.equal(duplicate.id, first.id);
  assert.equal((await scheduler.list()).length, 1);

  await assert.rejects(
    () => scheduler.schedule({
      title: "Uma vez",
      input: "Não duplicar",
      permissions: ["network.read"],
      idempotencyKey: "same-mission-1",
    }),
    /permissões ou consentimento/,
  );
  await assert.rejects(
    () => scheduler.schedule({
      title: "Uma vez",
      input: "Não duplicar",
      runAt: new Date(Date.now() + 60_000).toISOString(),
      idempotencyKey: "same-mission-1",
    }),
    /horário de execução diferente/,
  );
});

test("durable scheduler: future runAt is stored, alarmed and not executed early", async () => {
  const storage = durableStorageHarness();
  let executions = 0;
  const durable = durableBinding(storage, {
    runBackgroundAgentJob: async () => {
      executions += 1;
      return { status: "completed", result: "não deveria executar ainda" };
    },
  });
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });
  const runAt = Date.now() + 60_000;
  const job = await scheduler.schedule({
    title: "Depois",
    input: "Executar no horário",
    runAt: new Date(runAt).toISOString(),
    idempotencyKey: "future-run-1",
  });

  assert.equal(job.runAt, new Date(runAt).toISOString());
  assert.equal(storage.alarmAt, runAt);
  assert.deepEqual(await scheduler.due(Date.now()), []);
  assert.deepEqual((await scheduler.due(runAt)).map(item => item.id), [job.id]);

  await durable.instance.alarm();
  assert.equal(executions, 0);
  assert.equal((await scheduler.get(job.id)).status, "queued");
  assert.equal(storage.alarmAt, runAt);
});

test("durable scheduler: pause/resume/cancel use durable transitions", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });
  const job = await scheduler.schedule({ title: "Controlar", input: "Pausar e retomar" });

  assert.equal((await scheduler.pause(job.id)).job.status, "paused");
  assert.deepEqual(await scheduler.due(), []);
  assert.equal((await scheduler.resume(job.id)).job.status, "queued");
  assert.equal((await scheduler.cancel(job.id)).job.status, "cancelled");
  assert.equal((await scheduler.cancel(job.id)).ok, false);
  assert.equal((await scheduler.pause("missing")).ok, false);
});

test("durable scheduler: fail then retry applies policy delay without losing permissions", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });
  const job = await scheduler.schedule({
    title: "Falhar e repetir",
    input: "Registrar erro",
    permissions: ["library.read"],
  });

  const failed = await scheduler.fail(job.id, "falha transitória de teste");
  assert.equal(failed.ok, true);
  assert.equal(failed.job.status, "failed");
  assert.equal(failed.job.error, "falha transitória de teste");
  assert.equal(failed.job.attempts, 1);

  const beforeRetry = Date.now();
  const retried = await scheduler.retry(job.id);
  assert.equal(retried.ok, true);
  assert.equal(retried.job.status, "retrying");
  assert.equal(retried.job.retryCount, 1);
  assert.deepEqual(retried.job.permissions, ["library.read"]);
  assert.ok(Date.parse(retried.job.nextAttemptAt) >= beforeRetry + 4000);
  assert.ok(Date.parse(retried.job.nextAttemptAt) <= beforeRetry + 6000);
  assert.deepEqual(await scheduler.due(beforeRetry + 4000), []);
  assert.deepEqual(
    (await scheduler.due(Date.parse(retried.job.nextAttemptAt))).map(item => item.id),
    [job.id],
  );
});

test("durable scheduler: concurrent schedules resolve optimistic version conflicts", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });

  const jobs = await Promise.all([
    scheduler.schedule({ title: "A", input: "primeira", idempotencyKey: "concurrent-a" }),
    scheduler.schedule({ title: "B", input: "segunda", idempotencyKey: "concurrent-b" }),
    scheduler.schedule({ title: "C", input: "terceira", idempotencyKey: "concurrent-c" }),
  ]);
  assert.equal(new Set(jobs.map(job => job.id)).size, 3);
  assert.equal((await scheduler.list()).length, 3);
});

test("durable scheduler: invalid permissions and recurring interval are not faked", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const scheduler = createDurableObjectTaskScheduler({ memoryBinding: durable.binding });

  await assert.rejects(
    () => scheduler.schedule({ title: "X", input: "y", permissions: ["admin.all"] }),
    /permissions inválidas/,
  );
  await assert.rejects(
    () => scheduler.schedule({ title: "X", input: "y", intervalMs: 60_000 }),
    /armazenamento de schedules/,
  );
  assert.deepEqual(await scheduler.list(), []);
});
