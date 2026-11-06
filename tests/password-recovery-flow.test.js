import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";

const origin = "https://nash.example";
const oldPassword = "old-bootstrap-password";
const newPassword = "new-owner-password-with-strong-length";
const recoveryCode = "nash-recovery-code-test-only-0123456789abcdef";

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
    NASH_RECOVERY_CODE: recoveryCode,
    NASH_RECOVERY_VERSION: "1",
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

test("owner recovery resets password, issues a session, preserves memory, and consumes the recovery version", async () => {
  const env = makeEnv();
  const memoryBefore = env.NASH_MEMORY.read("nash:owner-memory:v1");

  const reset = await worker.fetch(request("/api/password/recover", {
    recoveryCode,
    password: newPassword,
    confirmation: newPassword,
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
    recoveryCode,
    password: "another-new-password-long-enough",
    confirmation: "another-new-password-long-enough",
  }), env);
  assert.equal(replay.status, 409);

  assert.deepEqual(env.NASH_MEMORY.read("nash:owner-memory:v1"), memoryBefore);
  const storedPassword = env.NASH_MEMORY.read("nash:owner-password:v1");
  assert.equal(typeof storedPassword.hash, "string");
  assert.notEqual(storedPassword.hash, newPassword);
  assert.equal(storedPassword.recoveryVersion, "1");
});

test("owner recovery rejects cross-origin requests before checking recovery material", async () => {
  const env = makeEnv();
  const response = await worker.fetch(request("/api/password/recover", {
    recoveryCode,
    password: newPassword,
    confirmation: newPassword,
  }, { origin: "https://attacker.example" }), env);
  assert.equal(response.status, 403);
});

test("owner recovery refuses unprovisioned recovery secrets without changing stored password", async () => {
  const env = makeEnv({ NASH_RECOVERY_CODE: "too-short" });
  const response = await worker.fetch(request("/api/password/recover", {
    recoveryCode,
    password: newPassword,
    confirmation: newPassword,
  }), env);
  assert.equal(response.status, 503);
  assert.equal(env.NASH_MEMORY.read("nash:owner-password:v1"), undefined);
});

test("owner can rotate recovery code and version for a later password recovery", async () => {
  const env = makeEnv();
  const first = await worker.fetch(request("/api/password/recover", {
    recoveryCode,
    password: newPassword,
    confirmation: newPassword,
  }), env);
  assert.equal(first.status, 200);

  const rotatedCode = "nash-recovery-code-rotated-test-only-0123456789";
  const rotatedPassword = "second-owner-password-with-strong-length";
  env.NASH_RECOVERY_CODE = rotatedCode;
  env.NASH_RECOVERY_VERSION = "2";
  const second = await worker.fetch(request("/api/password/recover", {
    recoveryCode: rotatedCode,
    password: rotatedPassword,
    confirmation: rotatedPassword,
  }), env);
  assert.equal(second.status, 200);

  const previousLogin = await worker.fetch(request("/api/login", { password: newPassword }), env);
  assert.equal(previousLogin.status, 401);
  const currentLogin = await worker.fetch(request("/api/login", { password: rotatedPassword }), env);
  assert.equal(currentLogin.status, 200);
  assert.equal(env.NASH_MEMORY.read("nash:owner-password:v1").recoveryVersion, "2");
});

test("password hash is excluded from owner backups while personal memory remains exportable", async () => {
  const env = makeEnv();
  const reset = await worker.fetch(request("/api/password/recover", {
    recoveryCode,
    password: newPassword,
    confirmation: newPassword,
  }), env);
  assert.equal(reset.status, 200);

  const backupResponse = await env.NASH_MEMORY.get().fetch("https://nash-memory.internal/backup");
  assert.equal(backupResponse.status, 200);
  const backup = await backupResponse.json();
  assert.ok(backup.records.some(record => record.key === "nash:owner-memory:v1"));
  assert.ok(!backup.records.some(record => record.key === "nash:owner-password:v1"));
});
