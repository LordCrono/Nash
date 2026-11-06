import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";

const origin = "https://nash.example";
const oldPassword = "old-bootstrap-password";
const newPassword = "new-owner-password-with-strong-length";

function createMemoryBinding() {
  const data = new Map([["nash:owner-memory:v1", {
    content: "Memória do proprietário deve permanecer intacta.",
    version: 7,
    updatedAt: "2026-11-06T00:00:00.000Z",
  }]]);
  const storage = {
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, structuredClone(value)); },
    async delete(key) { data.delete(key); },
    async list() { return new Map([...data].map(([key, value]) => [key, structuredClone(value)])); },
    async transaction(callback) {
      return callback({
        get: async key => data.get(key),
        put: async (key, value) => data.set(key, structuredClone(value)),
        delete: async key => data.delete(key),
        list: async () => new Map([...data].map(([key, value]) => [key, structuredClone(value)])),
      });
    },
  };
  const instance = new NashMemory({ storage }, {});
  return {
    idFromName(name) { return name; },
    get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; },
    read(key) { return data.get(key); },
  };
}

function makeEnv(overrides = {}) {
  return {
    NASH_LOGIN_PASSWORD: oldPassword,
    NASH_SESSION_SECRET: "test-session-secret-that-is-longer-than-thirty-two-characters",
    RESEND_API_KEY: "re_test_key",
    NASH_OWNER_EMAIL: "owner@example.com",
    NASH_FROM_EMAIL: "NASH <security@example.com>",
    NASH_MEMORY: createMemoryBinding(),
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    ...overrides,
  };
}

function request(path, body, headers = {}) {
  return new Request(origin + path, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function withEmailDelivery(callback) {
  const originalFetch = globalThis.fetch;
  let deliveredCode = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    if (url === "https://api.resend.com/emails") {
      const message = JSON.parse(init.body);
      assert.deepEqual(message.to, ["owner@example.com"]);
      deliveredCode = message.html.match(/letter-spacing:7px'>(\d{8})</)?.[1] || null;
      assert.ok(deliveredCode, "email must contain an eight-digit code");
      return new Response(JSON.stringify({ id: "email-test-id" }), { status: 200 });
    }
    return originalFetch(input, init);
  };
  try { await callback(() => deliveredCode); }
  finally { globalThis.fetch = originalFetch; }
}

test("email recovery sends a one-time code, resets password, issues a session, and preserves owner memory", async () => {
  const env = makeEnv();
  const memoryBefore = env.NASH_MEMORY.read("nash:owner-memory:v1");
  await withEmailDelivery(async getCode => {
    const sent = await worker.fetch(request("/api/password/recovery/request", {}), env);
    assert.equal(sent.status, 200);
    assert.equal((await sent.json()).sent, true);
    const code = getCode();
    const reset = await worker.fetch(request("/api/password/recover", {
      emailCode: code, password: newPassword, confirmation: newPassword,
    }), env);
    assert.equal(reset.status, 200);
    assert.deepEqual(await reset.json(), { authenticated: true, passwordReset: true });
    const cookie = reset.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Strict/);
    const session = await worker.fetch(new Request(origin + "/api/session", {
      headers: { cookie: cookie.split(";")[0] },
    }), env);
    assert.equal(session.status, 200);
    assert.deepEqual(await session.json(), { authenticated: true });
    const oldLogin = await worker.fetch(request("/api/login", { password: oldPassword }), env);
    assert.equal(oldLogin.status, 401);
    const newLogin = await worker.fetch(request("/api/login", { password: newPassword }), env);
    assert.equal(newLogin.status, 200);
    const replay = await worker.fetch(request("/api/password/recover", {
      emailCode: code, password: "another-new-password-long-enough", confirmation: "another-new-password-long-enough",
    }), env);
    assert.equal(replay.status, 401);
    assert.deepEqual(env.NASH_MEMORY.read("nash:owner-memory:v1"), memoryBefore);
    const storedPassword = env.NASH_MEMORY.read("nash:owner-password:v1");
    assert.equal(typeof storedPassword.hash, "string");
    assert.notEqual(storedPassword.hash, newPassword);
  });
});

test("email recovery rejects cross-origin requests and missing mail configuration", async () => {
  const env = makeEnv();
  const crossOrigin = await worker.fetch(request("/api/password/recovery/request", {}, { origin: "https://attacker.example" }), env);
  assert.equal(crossOrigin.status, 403);
  const unconfigured = await worker.fetch(request("/api/password/recovery/request", {}), makeEnv({ RESEND_API_KEY: "" }));
  assert.equal(unconfigured.status, 503);
});

test("email recovery limits wrong-code attempts and consumes the code after five failures", async () => {
  const env = makeEnv();
  await withEmailDelivery(async getCode => {
    const sent = await worker.fetch(request("/api/password/recovery/request", {}), env);
    assert.equal(sent.status, 200);
    const code = getCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await worker.fetch(request("/api/password/recover", {
        emailCode: "00000000", password: newPassword, confirmation: newPassword,
      }), env);
      assert.equal(wrong.status, attempt === 4 ? 429 : 401);
    }
    const correctAfterLock = await worker.fetch(request("/api/password/recover", {
      emailCode: code, password: newPassword, confirmation: newPassword,
    }), env);
    assert.equal(correctAfterLock.status, 401);
  });
});

test("password hash is excluded from owner backups while personal memory remains exportable", async () => {
  const env = makeEnv();
  await withEmailDelivery(async getCode => {
    const sent = await worker.fetch(request("/api/password/recovery/request", {}), env);
    assert.equal(sent.status, 200);
    const reset = await worker.fetch(request("/api/password/recover", {
      emailCode: getCode(), password: newPassword, confirmation: newPassword,
    }), env);
    assert.equal(reset.status, 200);
    const backupResponse = await env.NASH_MEMORY.get().fetch("https://nash-memory.internal/backup");
    assert.equal(backupResponse.status, 200);
    const backup = await backupResponse.json();
    assert.ok(backup.records.some(record => record.key === "nash:owner-memory:v1"));
    assert.ok(!backup.records.some(record => record.key === "nash:owner-password:v1"));
    assert.ok(!backup.records.some(record => record.key === "nash:owner-recovery-code:v1"));
  });
});
