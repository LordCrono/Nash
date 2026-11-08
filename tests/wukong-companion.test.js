import test from "node:test";
import assert from "node:assert/strict";
import { createCompanionServer } from "../companion/wukong-local/server.mjs";

async function withServer(run, options = {}) {
  const server = createCompanionServer(options);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try { await run(server.address()); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

const origin = "https://nash.example.workers.dev";
const workerOrigin = "https://nash-worker.example.workers.dev";
const sessionId = "123e4567-e89b-42d3-a456-426614174000";
const pairingCode = "p".repeat(48);

test("health-only companion binds on loopback and reports gameplay disabled", async () => {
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

test("health allows exact origin and private-network preflight", async () => {
  await withServer(async address => {
    const preflight = await fetch(`http://127.0.0.1:${address.port}/health`, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "GET", "access-control-request-private-network": "true" },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");
  }, { allowedOrigin: origin });
});

test("companion rejects a different browser origin", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: { origin: "https://attacker.example" },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
  }, { allowedOrigin: origin });
});

test("companion rejects methods other than GET and OPTIONS on health", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/health`, { method: "POST" });
    assert.equal(response.status, 405);
  });
});

test("local pairing endpoint forwards secret over HTTPS and never returns companion token", async () => {
  let captured;
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.ok, true);
    assert.equal(result.sessionId, sessionId);
    assert.equal("companionToken" in result, false);
    const status = await fetch(`http://127.0.0.1:${address.port}/session`, { headers: { origin } });
    assert.equal((await status.json()).status, "paired");
  }, {
    allowedOrigin: origin,
    workerOrigin,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return Response.json({ ok: true, role: "companion", expiresAt: Date.now() + 60000 }, { status: 201 });
    },
  });
  assert.equal(captured.url, `https://nash-worker.example.workers.dev/api/wukong/signaling/${sessionId}/pair`);
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.body.pairingCode, pairingCode);
  assert.equal(captured.body.companionToken.length >= 40, true);
});

test("local pairing requires exact origin, configured worker and valid request", async () => {
  await withServer(async address => {
    const blocked = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(blocked.status, 403);
    const missing = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(missing.status, 503);
  }, { allowedOrigin: origin });
});

test("pairing endpoint rejects duplicate local pairing and malformed bodies", async () => {
  await withServer(async address => {
    const malformed = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: "{",
    });
    assert.equal(malformed.status, 400);
    const good = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(good.status, 201);
    const duplicate = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(duplicate.status, 409);
  }, {
    allowedOrigin: origin,
    workerOrigin,
    fetchImpl: async () => Response.json({ ok: true, role: "companion", expiresAt: Date.now() + 60000 }, { status: 201 }),
  });
});


test("local signaling relay requires pairing and forwards messages without exposing its token", async () => {
  let calls = [];
  await withServer(async address => {
    const noSession = await fetch(`http://127.0.0.1:${address.port}/messages`, { headers: { origin } });
    assert.equal(noSession.status, 409);
    const paired = await fetch(`http://127.0.0.1:${address.port}/pair`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, pairingCode }),
    });
    assert.equal(paired.status, 201);
    const poll = await fetch(`http://127.0.0.1:${address.port}/messages`, { headers: { origin } });
    assert.equal(poll.status, 200);
    assert.deepEqual((await poll.json()).messages, []);
    const signal = {
      protocol: "nash-wukong-signal-v1", sessionId, from: "companion", sequence: 1,
      sentAt: Date.now(), expiresAt: Date.now() + 10000,
      type: "candidate", payload: { candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host" },
    };
    const sent = await fetch(`http://127.0.0.1:${address.port}/signal`, {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(signal),
    });
    assert.equal(sent.status, 202);
    assert.equal((await sent.json()).sequence, 1);
  }, {
    allowedOrigin: origin, workerOrigin,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).endsWith("/pair")) return Response.json({ ok: true, role: "companion", expiresAt: Date.now() + 60000 }, { status: 201 });
      if (String(url).endsWith("/poll")) return Response.json({ messages: [] });
      return Response.json({ ok: true, sequence: 1 }, { status: 202 });
    },
  });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].options.headers.authorization.startsWith("Bearer "), true);
  assert.equal(calls[2].options.headers.authorization.startsWith("Bearer "), true);
});
