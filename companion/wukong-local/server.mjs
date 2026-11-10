import { createServer } from "node:http";
import { createSaveManager } from "./save-manager.mjs";
import { pairWithNash, pollNashSignals, sendNashSignal } from "./signaling-client.mjs";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 43127;
const PROTOCOL = "nash-wukong-local-v1";
const MAX_PAIR_BODY = 1024;

function json(response, status, payload, headers = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function corsHeaders(origin, allowedOrigin, privateNetwork = false) {
  if (!origin) return {};
  if (!allowedOrigin || origin !== allowedOrigin) return null;
  return {
    "access-control-allow-origin": allowedOrigin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "300",
    ...(privateNetwork ? { "access-control-allow-private-network": "true" } : {}),
    vary: "Origin",
  };
}

async function readJson(request, maxBytes = MAX_PAIR_BODY) {
  const declared = request.headers["content-length"];
  if (declared !== undefined && (!/^[0-9]+$/.test(declared) || Number(declared) > maxBytes)) {
    return { error: "payload_too_large" };
  }
  let total = 0, raw = "";
  try {
    for await (const chunk of request) {
      total += chunk.length;
      if (total > maxBytes) return { error: "payload_too_large" };
      raw += chunk.toString("utf8");
    }
    return { value: JSON.parse(raw) };
  } catch {
    return { error: "invalid_json" };
  }
}

export function createCompanionServer(options = {}) {
  const allowedOrigin = options.allowedOrigin ?? process.env.NASH_ALLOWED_ORIGIN ?? "";
  const workerOrigin = options.workerOrigin ?? process.env.NASH_WORKER_ORIGIN ?? "";
  let pairedSession = null;
  let saveManager = options.saveManager ?? null;
  let saveManagerError = null;
  if (!saveManager && process.env.NASH_WUKONG_SAVE_ROOT && process.env.NASH_WUKONG_BACKUP_ROOT) {
    try {
      saveManager = createSaveManager({
        saveRoot: process.env.NASH_WUKONG_SAVE_ROOT,
        backupRoot: process.env.NASH_WUKONG_BACKUP_ROOT,
      });
    } catch (error) {
      saveManagerError = typeof error?.message === "string" ? error.message.slice(0, 80) : "save_manager_configuration_invalid";
    }
  }

  return createServer(async (request, response) => {
    const origin = request.headers.origin || "";
    const headers = corsHeaders(
      origin,
      allowedOrigin,
      request.headers["access-control-request-private-network"] === "true",
    );

    if (origin && !headers) {
      json(response, 403, { error: "origin_not_allowed" });
      return;
    }

    if (request.method === "OPTIONS") {
      if (!["GET", "POST"].includes(request.headers["access-control-request-method"])) {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      response.writeHead(204, { "cache-control": "no-store", ...(headers || {}) });
      response.end();
      return;
    }

    if (request.url === "/health") {
      if (request.method !== "GET") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      json(response, 200, {
        status: "online",
        companion: "nash-wukong-local",
        protocol: PROTOCOL,
        ready: false,
        game: null,
        pairing: pairedSession ? "paired" : "not_paired",
        capabilities: { capture: false, input: false, autonomous: false },
        message: "Companion local disponível. Pareamento de sinalização pode ser testado; vídeo e controles ainda não estão disponíveis.",
      }, headers || {});
      return;
    }

    if (request.url === "/pair") {
      if (request.method !== "POST") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      if (!origin || !allowedOrigin || origin !== allowedOrigin) {
        json(response, 403, { error: "origin_not_allowed" }, headers || {});
        return;
      }
      if (!workerOrigin) {
        json(response, 503, { error: "worker_origin_not_configured" }, headers || {});
        return;
      }
      if (pairedSession) {
        json(response, 409, { error: "companion_already_paired" }, headers || {});
        return;
      }
      if (!(request.headers["content-type"] || "").toLowerCase().includes("application/json")) {
        json(response, 415, { error: "content_type_must_be_json" }, headers || {});
        return;
      }
      const body = await readJson(request);
      if (body.error) {
        json(response, body.error === "payload_too_large" ? 413 : 400, { error: body.error }, headers || {});
        return;
      }
      if (!body.value || Object.keys(body.value).sort().join(",") !== "pairingCode,sessionId" ||
          typeof body.value.pairingCode !== "string" || typeof body.value.sessionId !== "string") {
        json(response, 400, { error: "invalid_pairing_request" }, headers || {});
        return;
      }
      try {
        const session = await pairWithNash({
          workerOrigin,
          sessionId: body.value.sessionId,
          pairingCode: body.value.pairingCode,
          fetchImpl: options.fetchImpl ?? fetch,
        });
        pairedSession = session;
        json(response, 201, {
          ok: true,
          paired: true,
          sessionId: session.sessionId,
          expiresAt: session.expiresAt,
          role: "companion",
        }, headers || {});
      } catch (error) {
        json(response, 502, {
          error: typeof error?.message === "string" ? error.message.slice(0, 80) : "pairing_failed",
        }, headers || {});
      }
      return;
    }

    if (request.url === "/messages") {
      if (request.method !== "GET") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      if (!origin || !allowedOrigin || origin !== allowedOrigin) {
        json(response, 403, { error: "origin_not_allowed" }, headers || {});
        return;
      }
      if (!pairedSession) {
        json(response, 409, { error: "companion_not_paired" }, headers || {});
        return;
      }
      try {
        const messages = await pollNashSignals(pairedSession, options.fetchImpl ?? fetch);
        json(response, 200, { messages }, headers || {});
      } catch (error) {
        json(response, 502, { error: typeof error?.message === "string" ? error.message.slice(0, 80) : "poll_failed" }, headers || {});
      }
      return;
    }

    if (request.url === "/signal") {
      if (request.method !== "POST") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      if (!origin || !allowedOrigin || origin !== allowedOrigin) {
        json(response, 403, { error: "origin_not_allowed" }, headers || {});
        return;
      }
      if (!pairedSession) {
        json(response, 409, { error: "companion_not_paired" }, headers || {});
        return;
      }
      if (!(request.headers["content-type"] || "").toLowerCase().includes("application/json")) {
        json(response, 415, { error: "content_type_must_be_json" }, headers || {});
        return;
      }
      const body = await readJson(request, 16384);
      if (body.error) {
        json(response, body.error === "payload_too_large" ? 413 : 400, { error: body.error }, headers || {});
        return;
      }
      try {
        const result = await sendNashSignal(pairedSession, body.value, options.fetchImpl ?? fetch);
        json(response, 202, result, headers || {});
      } catch (error) {
        json(response, 502, { error: typeof error?.message === "string" ? error.message.slice(0, 80) : "send_failed" }, headers || {});
      }
      return;
    }

    if (request.url === "/session") {
      if (request.method !== "GET") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      json(response, 200, pairedSession
        ? { status: "paired", sessionId: pairedSession.sessionId, expiresAt: pairedSession.expiresAt }
        : { status: "not_paired" }, headers || {});
      return;
    }

    if (request.url.startsWith("/save/")) {
      if (!origin || !allowedOrigin || origin !== allowedOrigin) {
        json(response, 403, { error: "origin_not_allowed" }, headers || {});
        return;
      }
      if (!saveManager) {
        json(response, 503, {
          error: "save_manager_not_configured",
          diagnostic: saveManagerError || "Configure NASH_WUKONG_SAVE_ROOT and NASH_WUKONG_BACKUP_ROOT no PC host.",
        }, headers || {});
        return;
      }
      try {
        if (request.url === "/save/status" && request.method === "GET") {
          json(response, 200, { configured: true, operations: ["list", "snapshot", "restore"] }, headers || {});
          return;
        }
        if (request.url === "/save/list" && request.method === "GET") {
          json(response, 200, { snapshots: await saveManager.list() }, headers || {});
          return;
        }
        if (request.url === "/save/snapshot" && request.method === "POST") {
          if (!(request.headers["content-type"] || "").toLowerCase().includes("application/json")) {
            json(response, 415, { error: "content_type_must_be_json" }, headers || {});
            return;
          }
          const body = await readJson(request, 256);
          if (body.error || !body.value || Object.keys(body.value).length !== 0) {
            json(response, 400, { error: body.error || "invalid_snapshot_request" }, headers || {});
            return;
          }
          json(response, 201, { snapshot: await saveManager.snapshot() }, headers || {});
          return;
        }
        if (request.url === "/save/restore" && request.method === "POST") {
          if (!(request.headers["content-type"] || "").toLowerCase().includes("application/json")) {
            json(response, 415, { error: "content_type_must_be_json" }, headers || {});
            return;
          }
          const body = await readJson(request, 256);
          if (body.error || !body.value || Object.keys(body.value).sort().join(",") !== "snapshotId" ||
              typeof body.value.snapshotId !== "string") {
            json(response, 400, { error: body.error || "invalid_restore_request" }, headers || {});
            return;
          }
          json(response, 200, { result: await saveManager.restore(body.value.snapshotId) }, headers || {});
          return;
        }
        json(response, 404, { error: "save_route_not_found" }, headers || {});
      } catch (error) {
        const message = typeof error?.message === "string" ? error.message.slice(0, 80) : "save_operation_failed";
        const status = message === "invalid_snapshot_id" ? 400 : 409;
        json(response, status, { error: message }, headers || {});
      }
      return;
    }

    json(response, 404, { error: "not_found" }, headers || {});
  });
}

export function resolvePort(value = process.env.NASH_WUKONG_PORT) {
  if (value === undefined || value === "") return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("NASH_WUKONG_PORT must be an integer between 1024 and 65535.");
  }
  return port;
}

export function startCompanion(port = resolvePort()) {
  const server = createCompanionServer();
  server.listen(port, HOST, () => {
    const address = server.address();
    process.stdout.write(`NASH Wukong Companion listening on http://${HOST}:${address.port}/health\n`);
  });
  return server;
}

const isMain = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];
if (isMain) {
  try {
    startCompanion();
  } catch (error) {
    process.stderr.write(`NASH Wukong Companion failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
