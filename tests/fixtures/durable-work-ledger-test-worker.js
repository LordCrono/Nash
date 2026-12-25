// Local-only Worker for proving Work Ledger persistence and failure recovery across a SQLite-backed restart.
// This fixture never calls external providers or uses paid inference.
import { NashMemory as BaseNashMemory } from "../../src/memory.js";

const REVISION = "nash-durable-work-ledger-sqlite-revision-v1";
const DELTA_INPUT = {
  mode: "direct",
  objective: "Create a deterministic plan to verify durable Work Ledger persistence.",
};
const INTERNAL_ORIGIN = "https://nash-work-ledger.internal";
const TOKEN_HEADER = "x-nash-durable-test-token";
const OBJECT_NAME = "nash-durable-work-ledger-sqlite-integration";
const JOBS_KEY = "nash:durable-jobs:v1";
const WORK_LEDGER_KEY = "nash:durable-work-ledger:v1";
const NOTIFICATIONS_KEY = "nash:notifications:v1";
const TEST_NETWORK_CALLS_KEY = "nash:test-network-call-count:v1";
const TEST_AI_STATE_KEY = "nash:test-ai-state:v1";

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function notFound() {
  return new Response("Not found", { status: 404 });
}

export class NashMemory extends BaseNashMemory {
  constructor(ctx, env) {
    const privateService = {
      async fetch(rawUrl) {
        const url = new URL(rawUrl);
        const mode = url.pathname.slice(1);
        await ctx.storage.transaction(async transaction => {
          const count = Number(await transaction.get(TEST_NETWORK_CALLS_KEY)) || 0;
          await transaction.put(TEST_NETWORK_CALLS_KEY, count + 1);
        });
        if (mode === "blocked") return new Response("test-only authorization failure", { status: 403 });
        if (mode === "transient") return new Response("test-only temporary upstream failure", { status: 503 });
        return new Response("test fixture rejected unknown failure mode", { status: 400 });
      },
    };

    super(ctx, {
      ...env,
      CF_VERSION_METADATA: { id: REVISION },
      NASH_BUILD_REVISION: REVISION,
      NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "nash-test.internal",
      NASH_PRIVATE_SERVICE: privateService,
      AI: {
        async run(_model, options) {
          const messages = Array.isArray(options?.messages) ? options.messages : [];
          const responseOnlyMessage = messages.find(message =>
            message?.role === "user" &&
            typeof message.content === "string" &&
            message.content.startsWith("NASH_TEST_RESPONSE_ONLY=")
          );
          if (responseOnlyMessage) {
            const answer = responseOnlyMessage.content.slice("NASH_TEST_RESPONSE_ONLY=".length).trim();
            return { response: JSON.stringify({ action: "final", answer: answer || "Resposta textual local verificada." }) };
          }
          const taskMessage = messages.find(message =>
            message?.role === "user" &&
            typeof message.content === "string" &&
            message.content.startsWith("NASH_TEST_FAILURE_MODE=")
          );
          const modeMatch = taskMessage?.content.match(/^NASH_TEST_FAILURE_MODE=(blocked|transient)\b/);
          if (modeMatch) {
            const mode = modeMatch[1];
            const toolResultMessage = messages.find(message =>
              message?.role === "user" &&
              typeof message.content === "string" &&
              message.content.startsWith("RESULTADO DA FERRAMENTA network.fetch ")
            );
            if (!toolResultMessage) {
              return {
                response: JSON.stringify({
                  action: "tool",
                  toolId: "network.fetch",
                  input: { url: "https://nash-test.internal/" + mode },
                }),
              };
            }

            const separator = toolResultMessage.content.indexOf("\n");
            const rawResult = separator >= 0 ? toolResultMessage.content.slice(separator + 1) : "";
            let toolResult = null;
            try { toolResult = JSON.parse(rawResult); } catch {}
            await ctx.storage.put(TEST_AI_STATE_KEY, {
              phase: "after-tool-failure",
              mode,
              status: toolResult?.status || null,
              failure: toolResult?.failure || null,
            });
            // Keep alarm() in flight after tool_finished has been durably saved.
            // The integration test terminates this Worker process at this point.
            return new Promise(() => {});
          }

          const hasToolResult = messages.some(message =>
            message?.role === "user" &&
            typeof message.content === "string" &&
            message.content.startsWith("RESULTADO DA FERRAMENTA ")
          );
          return {
            response: JSON.stringify(hasToolResult
              ? { action: "final", answer: "Plano determinístico verificado pelo executor local." }
              : { action: "tool", toolId: "delta.plan", input: DELTA_INPUT }),
          };
        },
      },
    });
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/__test/run-alarm" && request.method === "POST") {
      await this.alarm();
      return json(await this.ctx.storage.get(JOBS_KEY) || {
        jobs: [], version: 0, updatedAt: null,
      });
    }

    if (url.pathname === "/__test/ledger" && request.method === "GET") {
      return json(await this.ctx.storage.get(WORK_LEDGER_KEY) || {
        records: [], version: 0, updatedAt: null,
      });
    }

    if (url.pathname === "/__test/notifications" && request.method === "GET") {
      return json(await this.ctx.storage.get(NOTIFICATIONS_KEY) || {
        items: [], version: 0, updatedAt: null,
      });
    }

    if (url.pathname === "/__test/metrics" && request.method === "GET") {
      return json({ networkCalls: Number(await this.ctx.storage.get(TEST_NETWORK_CALLS_KEY)) || 0 });
    }

    if (url.pathname === "/__test/ai-state" && request.method === "GET") {
      return json(await this.ctx.storage.get(TEST_AI_STATE_KEY) || null);
    }

    if (url.pathname === "/__test/expire-lease" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      if (typeof body?.jobId !== "string" || !body.jobId.trim()) {
        return json({ error: "jobId is required" }, 400);
      }
      const expired = await this.ctx.storage.transaction(async transaction => {
        const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
        const target = record.jobs.find(job => job.id === body.jobId);
        if (!target || target.status !== "running" || target.checkpoint?.stage !== "tool_finished") return false;
        const updatedAt = new Date().toISOString();
        const jobs = record.jobs.map(job => job.id === body.jobId
          ? { ...job, leaseUntil: Date.now() - 1, updatedAt }
          : job);
        await transaction.put(JOBS_KEY, { ...record, jobs, version: (record.version || 0) + 1, updatedAt });
        return true;
      });
      if (!expired) return json({ error: "Only a running mission with a persisted tool_finished checkpoint can be expired." }, 409);
      await this.ctx.storage.setAlarm(Date.now() + 1);
      return json({ ok: true });
    }

    if (url.pathname === "/__test/get-alarm" && request.method === "POST") {
      return json({ alarmAt: await this.ctx.storage.getAlarm() });
    }

    if (url.pathname === "/__test/set-alarm" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      if (!Number.isSafeInteger(body?.delayMs) || body.delayMs < 1000 || body.delayMs > 600000) {
        return json({ error: "delayMs must be between 1000 and 600000" }, 400);
      }
      const alarmAt = Date.now() + body.delayMs;
      await this.ctx.storage.setAlarm(alarmAt);
      return json({ alarmAt });
    }

    return super.fetch(request);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return notFound();
    if (typeof env.NASH_DURABLE_TEST_TOKEN !== "string" ||
        request.headers.get(TOKEN_HEADER) !== env.NASH_DURABLE_TEST_TOKEN) return notFound();

    const allowed = new Set([
      "/jobs",
      "/__test/run-alarm",
      "/__test/ledger",
      "/__test/notifications",
      "/__test/metrics",
      "/__test/expire-lease",
      "/__test/get-alarm",
      "/__test/set-alarm",
      "/__test/ai-state",
    ]);
    if (!allowed.has(url.pathname)) return notFound();

    if (url.pathname === "/jobs" && !["GET", "POST", "PATCH"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    const testGetPaths = new Set(["/__test/ledger", "/__test/notifications", "/__test/metrics"]);
    if (testGetPaths.has(url.pathname) && request.method !== "GET") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname.startsWith("/__test/") && !testGetPaths.has(url.pathname) &&
        url.pathname !== "/__test/ai-state" && request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (!env.NASH_MEMORY) return new Response("Durable Object binding missing", { status: 503 });

    const stub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName(OBJECT_NAME));
    const target = new URL(url.pathname, INTERNAL_ORIGIN);

    if (url.pathname === "/jobs" && request.method === "POST" &&
        url.searchParams.get("pauseAfterCreate") === "1") {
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
