// Local-only Worker for proving Work Ledger persistence across a SQLite-backed restart.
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
const WORK_LEDGER_KEY = "nash:durable-work-ledger:v1";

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
    super(ctx, {
      ...env,
      CF_VERSION_METADATA: { id: REVISION },
      NASH_BUILD_REVISION: REVISION,
      AI: {
        async run(_model, options) {
          const messages = Array.isArray(options?.messages) ? options.messages : [];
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
      return json(await this.ctx.storage.get("nash:durable-jobs:v1") || {
        jobs: [], version: 0, updatedAt: null,
      });
    }

    if (url.pathname === "/__test/ledger" && request.method === "GET") {
      return json(await this.ctx.storage.get(WORK_LEDGER_KEY) || {
        records: [], version: 0, updatedAt: null,
      });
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

    const allowed = new Set(["/jobs", "/__test/run-alarm", "/__test/ledger", "/__test/get-alarm", "/__test/set-alarm"]);
    if (!allowed.has(url.pathname)) return notFound();

    if (url.pathname === "/jobs" && !["GET", "POST", "PATCH"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname === "/__test/ledger" && request.method !== "GET") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname.startsWith("/__test/") && url.pathname !== "/__test/ledger" && request.method !== "POST") {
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
