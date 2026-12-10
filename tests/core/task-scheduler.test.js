import test from "node:test";
import assert from "node:assert/strict";
import {
  createInMemoryTaskScheduler, assertTaskScheduler, TASK_SCHEDULER_CONTRACT,
} from "../../src/core/task-scheduler.js";

const fixedNow = (iso) => () => Date.parse(iso);

test("task-scheduler: schedule/list/get round trip with fingerprint", async () => {
  const scheduler = createInMemoryTaskScheduler({ now: fixedNow("2026-12-07T05:00:00.000Z") });
  assert.equal(scheduler.contract, TASK_SCHEDULER_CONTRACT);
  const job = await scheduler.schedule({ title: "Estudar", input: "ler docs" });
  assert.equal(job.status, "queued");
  assert.ok(job.id);
  assert.match(job.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(job.runAt, "2026-12-07T05:00:00.000Z");
  assert.equal(job.retryCount, 0);
  assert.deepEqual(scheduler.get(job.id), job);
  assert.equal(scheduler.list().length, 1);
  assert.equal(scheduler.get("missing"), null);
});

test("task-scheduler: due returns only jobs whose time arrived", async () => {
  const scheduler = createInMemoryTaskScheduler({ now: fixedNow("2026-12-07T05:00:00.000Z") });
  const nowJob = await scheduler.schedule({ title: "Agora", input: "a" });
  const laterJob = await scheduler.schedule({ title: "Depois", input: "b", runAt: "2026-12-07T06:00:00.000Z" });
  const due = scheduler.due(Date.parse("2026-12-07T05:30:00.000Z"));
  assert.deepEqual(due.map(job => job.id), [nowJob.id]);
  assert.notEqual(laterJob.id, nowJob.id);
});

test("task-scheduler: cancel/pause/resume follow the durable-task policy", async () => {
  const scheduler = createInMemoryTaskScheduler({ now: fixedNow("2026-12-07T05:00:00.000Z") });
  const job = await scheduler.schedule({ title: "T", input: "i" });
  const paused = scheduler.pause(job.id);
  assert.equal(paused.ok, true);
  assert.equal(paused.job.status, "paused");
  const resumed = scheduler.resume(job.id);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.job.status, "queued");
  const cancelled = scheduler.cancel(job.id);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.job.status, "cancelled");
  assert.equal(scheduler.cancel(job.id).ok, false);
  assert.equal(scheduler.pause("missing").ok, false);
});

test("task-scheduler: fail → retry applies the policy delay, then the job is due", async () => {
  let clock = Date.parse("2026-12-07T05:00:00.000Z");
  const scheduler = createInMemoryTaskScheduler({ now: () => clock });
  const job = await scheduler.schedule({ title: "T", input: "i" });
  // Retry from queued is rejected by the durable-task policy.
  assert.equal(scheduler.retry(job.id).ok, false);
  const failed = scheduler.fail(job.id, "quota esgotada");
  assert.equal(failed.ok, true);
  assert.equal(failed.job.status, "failed");
  assert.equal(failed.job.error, "quota esgotada");
  const retried = scheduler.retry(job.id);
  assert.equal(retried.ok, true);
  assert.equal(retried.job.status, "retrying");
  assert.equal(retried.job.retryCount, 1);
  // First policy delay is 5s; not due before it, due after it.
  assert.deepEqual(scheduler.due(clock + 4000), []);
  clock += 6000;
  assert.deepEqual(scheduler.due(clock).map(item => item.id), [job.id]);
});

test("task-scheduler: schedule validates title/input/runAt", async () => {
  const scheduler = createInMemoryTaskScheduler();
  await assert.rejects(() => scheduler.schedule({ title: "", input: "x" }), /title inválido/);
  await assert.rejects(() => scheduler.schedule({ title: "x".repeat(121), input: "x" }), /title inválido/);
  await assert.rejects(() => scheduler.schedule({ title: "t", input: "" }), /input inválido/);
  await assert.rejects(() => scheduler.schedule({ title: "t", input: "x", runAt: "not-a-date" }), /runAt inválido/);
  await assert.rejects(() => scheduler.schedule({ title: "t", input: "x", intervalMs: -5 }), /intervalMs inválido/);
});

test("task-scheduler: replaceability — a stub satisfies the contract", () => {
  const stub = {
    schedule: async () => ({}), list: () => [], get: () => null,
    cancel: () => ({ ok: true }), pause: () => ({ ok: true }), resume: () => ({ ok: true }),
    fail: () => ({ ok: true }), retry: () => ({ ok: true }), due: () => [],
  };
  assert.equal(assertTaskScheduler(stub), true);
  assert.throws(() => assertTaskScheduler({ list: () => [] }), /métodos ausentes/);
});
