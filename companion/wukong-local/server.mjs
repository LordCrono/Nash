import { createServer } from "node:http";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 43127;
const PROTOCOL = "nash-wukong-local-v1";

function json(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

export function createCompanionServer() {
  return createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/health") {
      json(response, 404, { error: "not_found" });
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
    });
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
