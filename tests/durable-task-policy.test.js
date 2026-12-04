import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStableFingerprint,
  stableSerialize,
  buildTaskFingerprint,
  buildToolFingerprint,
  classifyDurableTaskFailure,
  buildRetrySchedule,
  isDurableTaskRetryDue,
  transitionDurableTask,
} from "../src/durable-task-policy.js";

test("stable fingerprints ignore object key order and distinguish task idempotency keys", async () => {
  assert.equal(await buildStableFingerprint({ b: 2, a: 1 }), await buildStableFingerprint({ a: 1, b: 2 }));
  const base = { title: "Analisar o projeto", input: "Auditar a fila" };
  assert.equal(await buildTaskFingerprint(base), await buildTaskFingerprint(base));
  assert.notEqual(
    await buildTaskFingerprint({ ...base, idempotencyKey: "repeat-0001" }),
    await buildTaskFingerprint({ ...base, idempotencyKey: "repeat-0002" }),
  );
});

test("tool fingerprints include the exact tool and normalized input", async () => {
  assert.equal(await buildToolFingerprint("core.plan", { b: 2, a: 1 }), await buildToolFingerprint("core.plan", { a: 1, b: 2 }));
  assert.notEqual(await buildToolFingerprint("core.plan", { a: 1 }), await buildToolFingerprint("delta.plan", { a: 1 }));
});

test("credentials, authorization and quota failures are blocked, never retried", () => {
  assert.deepEqual(classifyDurableTaskFailure(Object.assign(new Error("Unauthorized"), { status: 401 })), { kind: "blocked", reason: "authorization" });
  assert.deepEqual(classifyDurableTaskFailure(Object.assign(new Error("Forbidden"), { status: 403 })), { kind: "blocked", reason: "authorization" });
  assert.deepEqual(classifyDurableTaskFailure(Object.assign(new Error("Daily free allocation exhausted"), { status: 429 })), { kind: "blocked", reason: "quota" });
  assert.deepEqual(classifyDurableTaskFailure(new Error("Workers AI binding unavailable")), { kind: "blocked", reason: "configuration" });
});

test("only explicit transient network/provider failures are retryable", () => {
  assert.equal(classifyDurableTaskFailure(Object.assign(new Error("Upstream unavailable"), { status: 503 })).kind, "transient");
  assert.equal(classifyDurableTaskFailure(Object.assign(new Error("Gateway timeout"), { status: 504 })).kind, "transient");
  assert.equal(classifyDurableTaskFailure(new Error("ECONNRESET")).kind, "transient");
  assert.equal(classifyDurableTaskFailure(new Error("Unexpected TypeError in task handler")).kind, "permanent");
});

test("lease loss and unverified execution never schedule retries", () => {
  assert.equal(classifyDurableTaskFailure(new Error("NASH_BACKGROUND_LEASE_LOST: stale worker")).kind, "lease_lost");
  assert.equal(classifyDurableTaskFailure(new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: incomplete")).kind, "unverified");
});

test("retry schedule uses bounded exponential delays and stops after three retries", () => {
  const now = 1_800_000_000_000;
  assert.equal(buildRetrySchedule(0, now).retryAt, now + 5000);
  assert.equal(buildRetrySchedule(1, now).retryAt, now + 30000);
  assert.equal(buildRetrySchedule(2, now).retryAt, now + 120000);
  assert.equal(buildRetrySchedule(3, now).retry, false);
});

test("retry due checks honor ISO nextAttemptAt and legacy retryAt", () => {
  const now = 1_800_000_000_000;
  assert.equal(isDurableTaskRetryDue({ status: "retrying", nextAttemptAt: new Date(now + 1000).toISOString() }, now), false);
  assert.equal(isDurableTaskRetryDue({ status: "retrying", retryAt: now - 1 }, now), true);
  assert.equal(isDurableTaskRetryDue({ status: "blocked", retryAt: now - 1 }, now), false);
});

test("pause, resume, retry and cancel transitions preserve checkpoint state", () => {
  const job = { id: "job-1", status: "running", checkpoint: { stage: "tool_finished" }, cursor: 1, completedResults: [{ stepId: "step-1" }] };
  const paused = transitionDurableTask(job, "pause", 1000);
  assert.equal(paused.job.status, "paused");
  assert.equal(paused.job.checkpoint.stage, "paused");
  assert.equal(paused.job.cursor, 1);
  const resumed = transitionDurableTask(paused.job, "resume", 2000);
  assert.equal(resumed.job.status, "queued");
  assert.equal(resumed.job.cursor, 1);
  assert.equal(resumed.job.completedResults.length, 1);
  const blocked = transitionDurableTask({ ...job, status: "blocked" }, "resume", 3000);
  assert.equal(blocked.job.status, "queued");
  const cancelled = transitionDurableTask(job, "cancel", 4000);
  assert.equal(cancelled.job.status, "cancelled");
  assert.equal(transitionDurableTask(cancelled.job, "resume").ok, false);
});


test("explicit provider classifications distinguish blocked configuration, quota and transient outages", () => {
  assert.equal(classifyDurableTaskFailure(new Error("NASH_BACKGROUND_BLOCKED_CONFIGURATION: no provider configured")).kind, "blocked");
  assert.equal(classifyDurableTaskFailure(new Error("NASH_BACKGROUND_BLOCKED_QUOTA: quota exhausted")).reason, "quota");
  assert.equal(classifyDurableTaskFailure(Object.assign(new Error("NASH_BACKGROUND_TRANSIENT: HTTP 503"), { retryable: true })).kind, "transient");
  assert.equal(classifyDurableTaskFailure(new Error("No authorized inference fallback; openrouter HTTP 503")).kind, "transient");
  assert.equal(classifyDurableTaskFailure(Object.assign(new Error("Payment required"), { status: 402 })).reason, "quota");
});


test("stable serialization allows shared acyclic references but rejects actual cycles", async () => {
  const shared = { nested: { b: 2, a: 1 }, value: 1 };
  const graph = { first: shared, second: shared, list: [shared, shared] };
  const expanded = {
    first: { nested: { a: 1, b: 2 }, value: 1 },
    second: { nested: { a: 1, b: 2 }, value: 1 },
    list: [
      { nested: { a: 1, b: 2 }, value: 1 },
      { nested: { a: 1, b: 2 }, value: 1 },
    ],
  };
  assert.equal(stableSerialize(graph), stableSerialize(expanded));
  assert.equal(await buildStableFingerprint(graph), await buildStableFingerprint(expanded));
  const circular = {};
  circular.self = circular;
  assert.throws(() => stableSerialize(circular), /estrutura circular/i);
});


test("pause and resume preserve the current retry budget and checkpoint progress", () => {
  const job = {
    id: "job-1", status: "running", retryCount: 2, attempts: 4,
    checkpoint: { stage: "tool_finished" }, cursor: 1,
    completedResults: [{ stepId: "step-1" }],
  };
  const paused = transitionDurableTask(job, "pause", 1000);
  const resumed = transitionDurableTask(paused.job, "resume", 2000);
  assert.equal(resumed.job.status, "queued");
  assert.equal(resumed.job.cursor, 1);
  assert.equal(resumed.job.completedResults.length, 1);
  assert.equal(resumed.job.retryCount, 2);
  assert.equal(resumed.job.attempts, 4);
});

test("resuming a blocked task clears the active block and starts a fresh retry budget", () => {
  const blocked = transitionDurableTask({
    id: "job-blocked", status: "blocked", retryCount: 3, attempts: 7,
    blockedReason: "quota", error: "quota exhausted",
    checkpoint: { stage: "blocked", reason: "quota" },
  }, "resume", 3000);
  assert.equal(blocked.job.status, "queued");
  assert.equal(blocked.job.retryCount, 0);
  assert.equal(blocked.job.attempts, 7);
  assert.equal(blocked.job.blockedReason, null);
  assert.equal(blocked.job.error, null);
  assert.equal(blocked.job.checkpoint.previousBlockedReason, "quota");
  assert.equal(blocked.job.checkpoint.previousRetryCount, 3);
  assert.equal(blocked.job.checkpoint.retryBudgetReset, true);
});

test("manual retry after exhaustion resets only the retry budget, not lifetime attempts", () => {
  const retried = transitionDurableTask({
    id: "job-failed", status: "failed", retryCount: 3, attempts: 9,
    blockedReason: null, error: "maximum transient retries reached",
    checkpoint: { stage: "failed" },
  }, "retry", 4000);
  assert.equal(retried.job.status, "queued");
  assert.equal(retried.job.retryCount, 0);
  assert.equal(retried.job.attempts, 9);
  assert.equal(retried.job.blockedReason, null);
  assert.equal(retried.job.checkpoint.previousRetryCount, 3);
  assert.equal(retried.job.checkpoint.retryBudgetReset, true);
});
