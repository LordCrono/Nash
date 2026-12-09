/* FASE 5 — Lote B (APK backend): mount da rota de status no DO +
 * forward no Worker. O bridge nasce OFFLINE e honesto: sem host
 * provisionado, /api/apk/status devolve available:false e abrir
 * sessão devolve 501 — nunca um host ou sessão fingidos.
 *
 * Harness copiado do molde de tests/nashverse/hub-routes.test.js: um
 * NashMemory REAL sobre um Map, atrás do worker.fetch — o teste prova
 * o caminho inteiro (Worker -> stub -> DO real -> módulo APK).
 */
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../src/index.js";
import { NashMemory } from "../../src/memory.js";
import { APK_SESSIONS_KEY } from "../../src/nashverse/apk.js";

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
};
const req = (path, options = {}) => new Request("https://nash.example" + path, options);

function memoryBinding() {
  const data = new Map();
  let transactionQueue = Promise.resolve();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async delete(key) { return data.delete(key); },
      async list() { return new Map([...data.entries()].map(([key, value]) => [key, structuredClone(value)])); },
      async setAlarm() {},
      async transaction(callback) {
        const previous = transactionQueue;
        let release;
        transactionQueue = new Promise(resolve => { release = resolve; });
        await previous;
        try {
          return await callback({
            get: async key => data.get(key),
            put: async (key, value) => data.set(key, structuredClone(value)),
            delete: async key => data.delete(key),
            list: async () => new Map([...data.entries()].map(([key, value]) => [key, structuredClone(value)])),
          });
        } finally { release(); }
      },
    },
  }, {});
  return {
    idFromName(name) { return name; },
    get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; },
    seed(key, value) { data.set(key, structuredClone(value)); },
    raw(key) { return data.get(key); },
  };
}

async function login(loginEnv = env) {
  const response = await worker.fetch(req("/api/login", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), loginEnv);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

function setup() {
  const binding = memoryBinding();
  return { binding, memoryEnv: { ...env, NASH_MEMORY: binding } };
}

test("apk: GET /api/apk/status devolve offline honesto (available false, sem_ambiente)", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/apk/status", { headers: { cookie } }), memoryEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.available, false);
  assert.equal(body.runtime, "sem_ambiente");
  assert.equal(typeof body.reason, "string");
  assert.match(body.reason, /Nenhum runtime APK provisionado/);
  assert.equal(body.sessions, 0);
});

test("apk: GET /api/apk/status exige sessão (401 sem cookie)", async () => {
  const { memoryEnv } = setup();
  const response = await worker.fetch(req("/api/apk/status"), memoryEnv);
  assert.equal(response.status, 401);
});

test("apk: GET /api/apk/sessions lista vazia honesta quando não há runtime", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/apk/sessions", { headers: { cookie } }), memoryEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sessions: [] });
});

test("apk: POST /api/apk/sessions devolve 501 e NÃO persiste sessão fingida", async () => {
  const { binding, memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/apk/sessions", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ device: "pixel-8" }),
  }), memoryEnv);
  assert.equal(response.status, 501);
  assert.match((await response.json()).error, /Nenhum runtime APK provisionado/);
  assert.equal(binding.raw(APK_SESSIONS_KEY), undefined);
  const list = await worker.fetch(req("/api/apk/sessions", { headers: { cookie } }), memoryEnv);
  assert.deepEqual(await list.json(), { sessions: [] });
});

test("apk: rota APK desconhecida devolve 404 no DO", async () => {
  const { binding } = setup();
  const stub = binding.get();
  const response = await stub.fetch("https://nash-memory.internal/nashverse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ section: "apk", method: "GET", path: "/api/apk/inexistente" }),
  });
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /Rota APK desconhecida/);
});

test("apk: sessão persistida (legado/futuro) aparece no status e na lista", async () => {
  const { binding, memoryEnv } = setup();
  const cookie = await login();
  /* Semeia uma sessão como um runtime futuro faria — o status continua
   * offline (o runtime é o que falta), mas a contagem reflete o registro. */
  binding.seed(APK_SESSIONS_KEY, {
    sessions: [{ id: "sess-1", runtime: "kvm-runner", status: "stopped", createdAt: new Date().toISOString() }],
    version: 1,
    updatedAt: new Date().toISOString(),
  });
  const status = await worker.fetch(req("/api/apk/status", { headers: { cookie } }), memoryEnv);
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.available, false);
  assert.equal(statusBody.sessions, 1);
  const list = await worker.fetch(req("/api/apk/sessions", { headers: { cookie } }), memoryEnv);
  assert.equal((await list.json()).sessions.length, 1);
});
