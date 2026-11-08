import { createServer } from "node:http";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 43127;
const PROTOCOL = "nash-wukong-local-v1";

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
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "300",
    "access-control-allow-private-network": privateNetwork ? "true" : "false",
    vary: "Origin",
  };
}

export function createCompanionServer(options = {}) {
  const allowedOrigin = options.allowedOrigin ?? process.env.NASH_ALLOWED_ORIGIN ?? "";
  return createServer((request, response) => {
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

    if (request.url !== "/health") {
      json(response, 404, { error: "not_found" }, headers || {});
      return;
    }

    if (request.method === "OPTIONS") {
      if (request.headers["access-control-request-method"] !== "GET") {
        json(response, 405, { error: "method_not_allowed" }, headers || {});
        return;
      }
      response.writeHead(204, {
        "cache-control": "no-store",
        ...(headers || {}),
      });
      response.end();
      return;
    }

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
      capabilities: {
        capture: false,
        input: false,
        autonomous: false,
      },
      message: "Health-only prototype. No game capture or control is available.",
    }, headers || {});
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
    process.stdout.write(`NASH Wukong Companion health-only listening on http://${HOST}:${address.port}/health\n`);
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
