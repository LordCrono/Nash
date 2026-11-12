// Local-only test Worker. Never use this entrypoint for a deployed NASH service.
import { NashMemory as BaseNashMemory } from "../../src/memory.js";
import { buildTaskFingerprint, buildToolFingerprint } from "../../src/durable-task-policy.js";

export class NashMemory extends BaseNashMemory {
  constructor(ctx, env) {
    super(ctx, env, {
      runBackgroundAgentJob: async ({ input, onStep }) => {
        const inputFingerprint = await buildToolFingerprint("core.plan", { command: input });
        const result = {
          plan: "verified local integration result",
          evidence: "SQLite-backed task recovered after Worker process restart",
        };
        await onStep?.({ stage: "tool_started", toolId: "core.plan", inputFingerprint, status: "running" });
        await onStep?.({ stage: "tool_finished", toolId: "core.plan", inputFingerprint, status: "completed", result });
        return {
          answer: "Recovered and completed: " + input,
          steps: [{ toolId: "core.plan", status: "completed", result }],
          stopped: "final",
        };
      },
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/__test/seed-recovery" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
      if (!Number.isSafeInteger(body?.expectedVersion) || body.expectedVersion < 0) {
        return new Response("Invalid expectedVersion", { status: 400 });
      }
      const now = Date.now();
      const createdAt = new Date(now).toISOString();
      const runningInput = "Recover a task whose lease expired before the Worker process restarted.";
      const queuedInput = "Run a queued task after the Worker process restarted.";
      const runningFingerprint = await buildToolFingerprint("core.plan", { command: runningInput });
      const runningJobId = crypto.randomUUID();
      const runningMissionId = crypto.randomUUID();
      const runningJob = {
        id: runningJobId,
        missionId: runningMissionId,
        fingerprint: await buildTaskFingerprint({
          title: "Expired running task recovery",
          input: runningInput,
          idempotencyKey: "restart-running-" + runningJobId,
        }),
        title: "Expired running task recovery",
        input: runningInput,
        status: "running",
        steps: [{
          stepId: "step-1",
          toolId: "core.plan",
          inputFingerprint: runningFingerprint,
          status: "running",
          startedAt: createdAt,
        }],
        cursor: 0,
        completedResults: [],
        retryCount: 0,
        attempts: 1,
        checkpoint: {
          stage: "tool_started",
          missionId: runningMissionId,
          stepId: "step-1",
          cursor: 0,
          inputFingerprint: runningFingerprint,
          toolId: "core.plan",
          status: "running",
          savedAt: createdAt,
        },
        nextAttemptAt: null,
        retryAt: null,
        revision: null,
        executionId: "stale-execution-" + runningJobId,
        leaseUntil: now - 1000,
        createdAt,
        updatedAt: createdAt,
      };
      const queuedJobId = crypto.randomUUID();
      const queuedJob = {
        id: queuedJobId,
        missionId: crypto.randomUUID(),
        fingerprint: await buildTaskFingerprint({
          title: "Queued task recovery",
          input: queuedInput,
          idempotencyKey: "restart-queued-" + queuedJobId,
        }),
        title: "Queued task recovery",
        input: queuedInput,
        status: "queued",
        steps: [],
        cursor: 0,
        completedResults: [],
        retryCount: 0,
        attempts: 0,
        checkpoint: null,
        nextAttemptAt: null,
        retryAt: null,
        revision: null,
        executionId: null,
        leaseUntil: null,
        createdAt,
        updatedAt: createdAt,
      };
      const blockedJobId = crypto.randomUUID();
      const blockedInput = "Do not retry this blocked task without manual correction.";
      const blockedJob = {
        id: blockedJobId,
        missionId: crypto.randomUUID(),
        fingerprint: await buildTaskFingerprint({
          title: "Blocked quota task",
          input: blockedInput,
          idempotencyKey: "restart-blocked-" + blockedJobId,
        }),
        title: "Blocked quota task",
        input: blockedInput,
        status: "blocked",
        steps: [],
        cursor: 0,
        completedResults: [],
        retryCount: 0,
        attempts: 1,
        checkpoint: { stage: "blocked", reason: "quota" },
        nextAttemptAt: null,
        retryAt: null,
        revision: null,
        executionId: null,
        leaseUntil: null,
        blockedReason: "quota",
        error: "Blocked by quota; manual correction required.",
        createdAt,
        updatedAt: createdAt,
      };
      let outcome;
      try {
        outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get("nash:durable-jobs:v1") || { jobs: [], version: 0, updatedAt: null };
          if (current.version !== body.expectedVersion) return { conflict: true, version: current.version };
          const updatedAt = new Date().toISOString();
          const record = { jobs: [...current.jobs, runningJob, queuedJob, blockedJob], version: current.version + 1, updatedAt };
          await transaction.put("nash:durable-jobs:v1", record);
          return { record, runningJobId, queuedJobId, blockedJobId };
        });
      } catch {
        return new Response("Could not seed integration recovery records", { status: 500 });
      }
      if (outcome.conflict) return new Response(JSON.stringify(outcome), { status: 409 });
      await this.ctx.storage.setAlarm(Date.now() + 300_000);
      const alarmAt = await this.ctx.storage.getAlarm();
      return new Response(JSON.stringify({
        version: outcome.record.version,
        alarmAt,
        runningJobId: outcome.runningJobId,
        queuedJobId: outcome.queuedJobId,
        blockedJobId: outcome.blockedJobId,
      }), { headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/__test/get-alarm" && request.method === "POST") {
      const alarmAt = await this.ctx.storage.getAlarm();
      return new Response(JSON.stringify({ alarmAt }), { headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/__test/run-alarm" && request.method === "POST") {
      await this.alarm();
      const record = await this.ctx.storage.get("nash:durable-jobs:v1") || { jobs: [], version: 0, updatedAt: null };
      return new Response(JSON.stringify(record), { headers: { "content-type": "application/json" } });
    }
    return super.fetch(request);
  }
}

const TOKEN_HEADER = "x-nash-durable-test-token";
const OBJECT_NAME = "nash-durable-sqlite-restart-integration";
const INTERNAL_ORIGIN = "https://nash-memory.internal";

function notFound() {
  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return notFound();
    if (typeof env.NASH_DURABLE_TEST_TOKEN !== "string" ||
        request.headers.get(TOKEN_HEADER) !== env.NASH_DURABLE_TEST_TOKEN) return notFound();
    if (!["/memory", "/jobs", "/__test/seed-recovery", "/__test/get-alarm", "/__test/run-alarm"].includes(url.pathname)) return notFound();
    if (url.pathname === "/memory" && !["GET", "PUT"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname === "/jobs" && !["GET", "POST", "PATCH"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname.startsWith("/__test/") && request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (!env.NASH_MEMORY) return new Response("Durable Object binding missing", { status: 503 });

    const stub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName(OBJECT_NAME));
    const target = new URL(url.pathname, INTERNAL_ORIGIN);
    if (url.pathname === "/jobs" && request.method === "POST" && url.searchParams.get("pauseAfterCreate") === "1") {
      const createdResponse = await stub.fetch(new Request(target, request));
      if (!createdResponse.ok) return createdResponse;
      const created = await createdResponse.clone().json();
      const job = created.jobs?.[created.jobs.length - 1];
      if (!job?.id || !Number.isSafeInteger(created.version)) {
        return new Response("Created task could not be located for safe pause", { status: 500 });
      }
      return stub.fetch(new Request(new URL("/jobs", INTERNAL_ORIGIN), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: created.version, id: job.id, action: "pause" }),
      }));
    }
    return stub.fetch(new Request(target, request));
  },
};
