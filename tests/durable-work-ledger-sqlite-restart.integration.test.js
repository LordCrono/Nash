import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { buildStableFingerprint } from "../src/durable-task-policy.js";
import test from "node:test";

const enabled = process.env.NASH_DURABLE_WORK_LEDGER_SQLITE_INTEGRATION === "1" ||
  process.env.npm_lifecycle_event === "test:durable-work-ledger-sqlite";
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const wranglerBin = join(repoRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const configPath = join(repoRoot, "tests", "fixtures", "wrangler.durable-work-ledger.jsonc");
const REVISION = "nash-durable-work-ledger-sqlite-revision-v1";
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function findFreePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function redactToken(value, token) {
  return String(value || "").split(token).join("[redacted]");
}

async function stopRuntime(runtime) {
  if (!runtime?.child) return;
  const child = runtime.child;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gracefulExit = once(child, "exit").then(() => true).catch(() => true);
  child.kill("SIGTERM");
  let stopped = await Promise.race([gracefulExit, sleep(10000).then(() => false)]);
  if (!stopped && child.exitCode === null && child.signalCode === null) {
    const forcedExit = once(child, "exit").then(() => true).catch(() => true);
    child.kill("SIGKILL");
    stopped = await Promise.race([forcedExit, sleep(3000).then(() => false)]);
  }
  if (!stopped && child.exitCode === null && child.signalCode === null) {
    throw new Error("Wrangler process did not terminate; refusing to claim a process restart.");
  }
}

async function startRuntime(persistDir, token) {
  await access(wranglerBin).catch(() => {
    throw new Error("Wrangler is not installed. Run npm install --no-package-lock before this integration test.");
  });
  const port = await findFreePort();
  const args = [
    "dev", "--config", configPath, "--local", "--ip", "127.0.0.1", "--port", String(port),
    "--persist-to", persistDir, "--var", "NASH_DURABLE_TEST_TOKEN:" + token, "--log-level", "error",
  ];
  const child = spawn(process.execPath, [wranglerBin, ...args], {
    cwd: dirname(configPath),
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  let spawnError = null;
  child.once("error", error => { spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", chunk => { logs = (logs + chunk.toString()).slice(-12000); });
  }
  const runtime = {
    child,
    baseUrl: "http://127.0.0.1:" + port,
    token,
    get logs() { return redactToken(logs, token); },
  };
  const deadline = Date.now() + 60000;
  let lastError = "server not ready";
  while (Date.now() < deadline) {
    if (spawnError) throw new Error("Wrangler failed to start: " + String(spawnError));
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Wrangler exited before becoming ready. " + runtime.logs);
    }
    try {
      const response = await fetch(runtime.baseUrl + "/__test/get-alarm", {
        method: "POST",
        headers: { "x-nash-durable-test-token": token },
      });
      if (response.ok) return runtime;
      lastError = "HTTP " + response.status;
    } catch (error) {
      lastError = String(error?.message || error);
    }
    await sleep(250);
  }
  const startupError = new Error("Wrangler did not become ready: " + lastError + ". " + runtime.logs);
  if (child.exitCode === null && child.signalCode === null) {
    const forcedExit = once(child, "exit").then(() => true).catch(() => true);
    child.kill("SIGKILL");
    await Promise.race([forcedExit, sleep(3000)]);
  }
  throw startupError;
}

async function waitForJob(runtime, jobId, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "missing";
  while (Date.now() < deadline) {
    const queue = await call(runtime, "/jobs");
    const job = queue.jobs.find(item => item.id === jobId);
    if (!job) throw new Error("Mission disappeared while waiting for its Durable Object alarm.");
    lastStatus = job.status;
    if (["completed", "blocked", "failed", "cancelled"].includes(lastStatus)) return job;
    await sleep(100);
  }
  throw new Error("Scheduled Durable Object alarm did not finish the mission before timeout (last status: " + lastStatus + ").");
}

async function waitForStatus(runtime, jobId, expectedStatus, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "missing";
  while (Date.now() < deadline) {
    const queue = await call(runtime, "/jobs");
    const job = queue.jobs.find(item => item.id === jobId);
    if (!job) throw new Error("Mission disappeared while waiting for recovery.");
    lastStatus = job.status;
    if (lastStatus === expectedStatus) return job;
    if (["completed", "blocked", "failed", "cancelled", "retrying"].includes(lastStatus)) {
      throw new Error("Mission reached unexpected status " + lastStatus + " while waiting for " + expectedStatus + ".");
    }
    await sleep(100);
  }
  throw new Error("Durable Object did not recover the mission before timeout (last status: " + lastStatus + ").");
}

async function waitForAiFailure(runtime, mode, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(runtime.baseUrl + "/__test/ai-state", {
      headers: { "x-nash-durable-test-token": runtime.token },
    });
    if (response.ok) {
      const state = await response.json();
      if (state?.phase === "after-tool-failure" && state.mode === mode) return state;
    }
    await sleep(50);
  }
  throw new Error("The deterministic AI fixture did not reach the post-tool-failure checkpoint for " + mode + ".");
}

async function call(runtime, path, method = "GET", body) {
  const headers = { "x-nash-durable-test-token": runtime.token };
  const init = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(runtime.baseUrl + path, init);
  const raw = await response.text();
  let payload;
  try { payload = JSON.parse(raw); } catch { payload = { raw: raw.slice(0, 1000) }; }
  assert.ok(response.ok, "HTTP " + response.status + " from " + path + ": " + JSON.stringify(payload));
  return payload;
}

test("Work Ledger survives SQLite-backed Worker restart and is reused by a second mission", {
  skip: !enabled,
  timeout: 180000,
}, async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "nash-work-ledger-sqlite-restart-"));
  const persistDir = join(tempRoot, "state");
  const token = randomUUID();
  let runtime;

  try {
    runtime = await startRuntime(persistDir, token);

    const sourceTask = {
      title: "Work Ledger source mission",
      input: "Create a deterministic engineering plan and persist its verified tool result.",
      idempotencyKey: "ledger-source-" + randomUUID(),
      paidInferenceConsent: true,
    };
    const createdSource = await call(runtime, "/jobs", "POST", {
      expectedVersion: 0,
      task: sourceTask,
    });
    const sourceJob = createdSource.jobs.find(job => job.title === "Work Ledger source mission");
    assert.ok(sourceJob, "the source mission was created");
    assert.equal(sourceJob.status, "queued");
    assert.equal(sourceJob.revision, REVISION);
    assert.equal(sourceJob.paidInferenceConsent, true);

    // The idempotency contract must survive a SQLite-backed process restart,
    // and a duplicate must never silently change the original permission/consent.
    const duplicateBeforeRestart = await call(runtime, "/jobs", "POST", {
      expectedVersion: createdSource.version,
      task: sourceTask,
    });
    assert.equal(duplicateBeforeRestart.deduplicated, true);
    assert.equal(duplicateBeforeRestart.existingJobId, sourceJob.id);
    assert.equal(duplicateBeforeRestart.jobs.length, 1);

    const consentConflictBeforeRestart = await fetch(runtime.baseUrl + "/jobs", {
      method: "POST",
      headers: {
        "x-nash-durable-test-token": token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        expectedVersion: createdSource.version,
        task: { ...sourceTask, paidInferenceConsent: false },
      }),
    });
    assert.equal(consentConflictBeforeRestart.status, 409);
    assert.equal((await consentConflictBeforeRestart.json()).existingJobId, sourceJob.id);

    const afterSourceRun = await call(runtime, "/__test/run-alarm", "POST", {});
    const completedSource = afterSourceRun.jobs.find(job => job.id === sourceJob.id);
    assert.equal(completedSource.status, "completed");
    assert.equal(completedSource.steps.length, 1);
    assert.equal(completedSource.steps[0].toolId, "delta.plan");
    assert.equal(completedSource.steps[0].status, "completed");
    assert.equal(completedSource.completedResults[0].verified, true);

    const ledgerBeforeRestart = await call(runtime, "/__test/ledger");
    assert.equal(ledgerBeforeRestart.version, 1);
    assert.equal(ledgerBeforeRestart.records.length, 1);
    const sourceRecord = ledgerBeforeRestart.records[0];
    assert.equal(sourceRecord.toolId, "delta.plan");
    assert.equal(sourceRecord.revision, REVISION);
    assert.equal(sourceRecord.missionId, sourceJob.missionId);
    assert.equal(sourceRecord.stepId, "step-1");
    assert.equal(sourceRecord.status, "verified");
    assert.equal(sourceRecord.evidence.verified, true);
    assert.equal(sourceRecord.fingerprint, completedSource.steps[0].inputFingerprint);

    const createdReuse = await call(runtime, "/jobs?pauseAfterCreate=1", "POST", {
      expectedVersion: afterSourceRun.version,
      task: {
        title: "Work Ledger reuse mission",
        input: "Repeat the same deterministic plan through the verified Work Ledger.",
        idempotencyKey: "ledger-reuse-" + randomUUID(),
        paidInferenceConsent: true,
      },
    });
    const reuseJob = createdReuse.jobs.find(job => job.title === "Work Ledger reuse mission");
    assert.ok(reuseJob, "the second mission was created");
    assert.equal(reuseJob.status, "paused");
    assert.equal(reuseJob.revision, REVISION);
    assert.equal(reuseJob.paidInferenceConsent, true);

    const responseOnlyText = "Resposta textual sem evidência de execução.";
    const createdResponseOnly = await call(runtime, "/jobs", "POST", {
      expectedVersion: createdReuse.version,
      task: {
        title: "Response-only text mission",
        input: "NASH_TEST_RESPONSE_ONLY=" + responseOnlyText,
        idempotencyKey: "response-only-" + randomUUID(),
        paidInferenceConsent: true,
      },
    });
    const responseOnlyJob = createdResponseOnly.jobs.find(job => job.title === "Response-only text mission");
    assert.ok(responseOnlyJob, "the response-only mission was created");
    assert.equal(responseOnlyJob.status, "queued");

    const afterResponseOnlyRun = await call(runtime, "/__test/run-alarm", "POST", {});
    const failedResponseOnly = afterResponseOnlyRun.jobs.find(job => job.id === responseOnlyJob.id);
    assert.equal(failedResponseOnly.status, "failed", "text alone must never complete a mission");
    assert.equal(failedResponseOnly.result, undefined, "unverified text must not be persisted as a completed result");
    assert.deepEqual(failedResponseOnly.steps, []);
    assert.deepEqual(failedResponseOnly.completedResults, []);
    assert.equal(failedResponseOnly.cursor, 0);
    assert.equal(failedResponseOnly.checkpoint.stage, "failed");
    assert.deepEqual(failedResponseOnly.checkpoint.failure, {
      kind: "unverified",
      reason: "execution_unverified",
    });
    assert.equal(failedResponseOnly.checkpoint.resultHash, undefined);
    assert.match(failedResponseOnly.error, /Execução não comprovada/);

    const notificationsAfterFailure = await call(runtime, "/__test/notifications");
    const responseOnlyNotifications = notificationsAfterFailure.items.filter(item => item.jobId === responseOnlyJob.id);
    assert.equal(responseOnlyNotifications.length, 1);
    assert.equal(responseOnlyNotifications[0].type, "task_failed");
    assert.equal(responseOnlyNotifications.some(item => item.type === "task_completed"), false);

    const ledgerAfterResponseOnly = await call(runtime, "/__test/ledger");
    assert.equal(ledgerAfterResponseOnly.version, 1, "a response-only failure must not create a Work Ledger record");
    assert.equal(ledgerAfterResponseOnly.records.length, 1);

    const alarmBeforeRestart = await call(runtime, "/__test/set-alarm", "POST", { delayMs: 300000 });
    assert.ok(Number.isFinite(alarmBeforeRestart.alarmAt));
    await stopRuntime(runtime);
    runtime = await startRuntime(persistDir, token);

    const ledgerAfterRestart = await call(runtime, "/__test/ledger");
    assert.deepEqual(ledgerAfterRestart, ledgerBeforeRestart, "the complete Work Ledger record must survive process restart");
    const restoredAlarm = await call(runtime, "/__test/get-alarm", "POST", {});
    assert.equal(restoredAlarm.alarmAt, alarmBeforeRestart.alarmAt, "the exact SQLite-backed alarm deadline must survive restart");

    const restoredQueue = await call(runtime, "/jobs");
    assert.equal(restoredQueue.jobs.find(job => job.id === sourceJob.id)?.status, "completed");
    assert.equal(restoredQueue.jobs.find(job => job.id === reuseJob.id)?.status, "paused");
    const restoredResponseOnly = restoredQueue.jobs.find(job => job.id === responseOnlyJob.id);
    assert.equal(restoredResponseOnly?.status, "failed");
    assert.equal(restoredResponseOnly?.result, undefined);
    assert.deepEqual(restoredResponseOnly?.steps, []);
    assert.deepEqual(restoredResponseOnly?.completedResults, []);
    assert.equal(restoredResponseOnly?.checkpoint?.stage, "failed");
    assert.deepEqual(restoredResponseOnly?.checkpoint?.failure, {
      kind: "unverified",
      reason: "execution_unverified",
    });

    const notificationsAfterRestart = await call(runtime, "/__test/notifications");
    const restoredResponseOnlyNotifications = notificationsAfterRestart.items.filter(item => item.jobId === responseOnlyJob.id);
    assert.equal(restoredResponseOnlyNotifications.length, 1);
    assert.equal(restoredResponseOnlyNotifications[0].type, "task_failed");
    assert.equal(restoredResponseOnlyNotifications.some(item => item.type === "task_completed"), false);

    const duplicateAfterRestart = await call(runtime, "/jobs", "POST", {
      expectedVersion: restoredQueue.version,
      task: sourceTask,
    });
    assert.equal(duplicateAfterRestart.deduplicated, true);
    assert.equal(duplicateAfterRestart.existingJobId, sourceJob.id);
    assert.equal(duplicateAfterRestart.jobs.length, restoredQueue.jobs.length);

    const consentConflictAfterRestart = await fetch(runtime.baseUrl + "/jobs", {
      method: "POST",
      headers: {
        "x-nash-durable-test-token": token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        expectedVersion: restoredQueue.version,
        task: { ...sourceTask, paidInferenceConsent: false },
      }),
    });
    assert.equal(consentConflictAfterRestart.status, 409);
    assert.equal((await consentConflictAfterRestart.json()).existingJobId, sourceJob.id);

    const resumed = await call(runtime, "/jobs", "PATCH", {
      expectedVersion: restoredQueue.version,
      id: reuseJob.id,
      action: "resume",
    });
    assert.equal(resumed.jobs.find(job => job.id === reuseJob.id)?.status, "queued");

    // Resume through the public queue API and wait for the scheduled Durable Object
    // alarm to execute naturally. Calling /__test/run-alarm here would only test
    // the method directly, not the runtime's persisted alarm delivery.
    const completedReuse = await waitForJob(runtime, reuseJob.id);
    assert.equal(completedReuse.status, "completed");
    assert.equal(completedReuse.steps.length, 1);
    assert.equal(completedReuse.steps[0].toolId, "delta.plan");
    assert.equal(completedReuse.steps[0].status, "completed");
    assert.equal(completedReuse.steps[0].ledgerReused, true);
    assert.equal(completedReuse.steps[0].sourceMissionId, sourceJob.missionId);
    assert.equal(completedReuse.steps[0].sourceStepId, "step-1");
    assert.equal(completedReuse.completedResults[0].ledgerReused, true);
    assert.equal(completedReuse.completedResults[0].sourceMissionId, sourceJob.missionId);
    assert.equal(completedReuse.completedResults[0].sourceStepId, "step-1");
    assert.equal(completedReuse.checkpoint.ledgerReused, true);
    assert.equal(completedReuse.checkpoint.sourceMissionId, sourceJob.missionId);
    assert.equal(completedReuse.checkpoint.sourceStepId, "step-1");
    assert.equal(completedReuse.checkpoint.steps[0].ledgerReused, true);
    assert.equal(completedReuse.checkpoint.steps[0].sourceMissionId, sourceJob.missionId);
    assert.equal(completedReuse.checkpoint.steps[0].sourceStepId, "step-1");

    const ledgerAfterReuse = await call(runtime, "/__test/ledger");
    assert.equal(ledgerAfterReuse.version, 1, "reusing a record must not create a duplicate ledger entry");
    assert.equal(ledgerAfterReuse.records.length, 1);
    assert.equal(ledgerAfterReuse.records[0].missionId, sourceJob.missionId);

    const runInterruptedFailure = async (mode, expectedNetworkCalls) => {
      const queueBeforeCreate = await call(runtime, "/jobs");
      const created = await call(runtime, "/jobs", "POST", {
        expectedVersion: queueBeforeCreate.version,
        task: {
          title: "SQLite restart " + mode + " failure",
          input: "NASH_TEST_FAILURE_MODE=" + mode + " persist this executor failure before recovery.",
          idempotencyKey: "ledger-failure-" + mode + "-" + randomUUID(),
          permissions: ["network.read"],
          paidInferenceConsent: true,
        },
      });
      const failureJob = created.jobs.find(job => job.title === "SQLite restart " + mode + " failure");
      assert.ok(failureJob, "the " + mode + " failure mission was created");
      assert.equal(failureJob.status, "queued");
      assert.deepEqual(failureJob.permissions, ["network.read"]);
      assert.equal(failureJob.paidInferenceConsent, true);

      // The second AI turn is held only after dispatchTool and onStep have persisted
      // tool_finished. Killing Wrangler here simulates interruption before alarm()
      // can convert the saved failure into blocked/retrying.
      void call(runtime, "/__test/run-alarm", "POST", {}).catch(() => null);
      const pausedAfterFailure = await waitForAiFailure(runtime, mode);
      const expectedFailure = mode === "blocked"
        ? { kind: "blocked", reason: "authorization" }
        : { kind: "transient", reason: "temporary_provider_or_network_failure" };
      assert.equal(pausedAfterFailure.status, "failed");
      assert.deepEqual(pausedAfterFailure.failure, expectedFailure);

      await stopRuntime(runtime);
      runtime = await startRuntime(persistDir, token);

      const queueAfterRestart = await call(runtime, "/jobs");
      const interrupted = queueAfterRestart.jobs.find(job => job.id === failureJob.id);
      assert.equal(interrupted.status, "running");
      assert.equal(interrupted.checkpoint.stage, "tool_finished");
      assert.deepEqual(interrupted.checkpoint.failure, expectedFailure);
      assert.deepEqual(interrupted.steps[0].failure, expectedFailure);

      const metricsBeforeRecovery = await call(runtime, "/__test/metrics");
      assert.equal(metricsBeforeRecovery.networkCalls, expectedNetworkCalls);

      await call(runtime, "/__test/expire-lease", "POST", { jobId: failureJob.id });
      const expectedStatus = mode === "blocked" ? "blocked" : "retrying";
      const recovered = await waitForStatus(runtime, failureJob.id, expectedStatus);
      assert.equal(recovered.attempts, 1);
      assert.deepEqual(recovered.checkpoint.failure, expectedFailure);

      if (mode === "blocked") {
        assert.equal(recovered.blockedReason, "authorization");
        assert.equal(recovered.retryCount, 0);
        assert.equal(recovered.checkpoint.stage, "blocked");
      } else {
        assert.equal(recovered.retryCount, 1);
        assert.equal(recovered.checkpoint.stage, "retry_scheduled");
        assert.ok(Date.parse(recovered.nextAttemptAt) > Date.now(), "transient recovery must respect future backoff");
        assert.ok(recovered.retryAt > Date.now(), "numeric retryAt must remain in the future");
      }

      const metricsAfterRecovery = await call(runtime, "/__test/metrics");
      assert.equal(metricsAfterRecovery.networkCalls, expectedNetworkCalls,
        "recovery must classify the persisted failure without replaying the executor");
    };

    await runInterruptedFailure("blocked", 1);
    await runInterruptedFailure("transient", 2);
  } finally {
    try {
      await stopRuntime(runtime);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
});
