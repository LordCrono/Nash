// Local-only test Worker. Never use this entrypoint for a deployed NASH service.
import { NashMemory } from "../../src/memory.js";

export { NashMemory };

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
    if (!["/memory", "/jobs"].includes(url.pathname)) return notFound();
    if (url.pathname === "/memory" && !["GET", "PUT"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname === "/jobs" && !["GET", "POST", "PATCH"].includes(request.method)) {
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
