import test from "node:test";
import assert from "node:assert/strict";
import { createCompanionServer } from "../companion/wukong-local/server.mjs";

async function withServer(run, options = {}) {
  const server = createCompanionServer(options);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    await run(server.address());
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test("health-only companion binds on loopback and reports gameplay capabilities disabled", async () => {
  await withServer(async address => {
    assert.equal(address.address, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.protocol, "nash-wukong-local-v1");
    assert.equal(body.ready, false);
    assert.equal(body.game, null);
    assert.deepEqual(body.capabilities, { capture: false, input: false, autonomous: false });
  });
});

test("companion exposes no capture or control endpoints", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/control/action`, { method: "POST" });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
  });
});

test("health allows the exact configured NASH origin and private-network preflight", async () => {
  const origin = "https://nash.example.workers.dev";
  await withServer(async address => {
    const preflight = await fetch(`http://127.0.0.1:${address.port}/health`, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "GET",
        "access-control-request-private-network": "true",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");

    const response = await fetch(`http://127.0.0.1:${address.port}/health`, { headers: { origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }, { allowedOrigin: origin });
});

test("health rejects a different browser origin", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: { origin: "https://attacker.example" },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
  }, { allowedOrigin: "https://nash.example.workers.dev" });
});

test("companion rejects methods other than GET and OPTIONS on health", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/health`, { method: "POST" });
    assert.equal(response.status, 405);
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  });
});
