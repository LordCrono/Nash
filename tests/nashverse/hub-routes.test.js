import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../src/index.js";
import { NashMemory } from "../../src/memory.js";

// F5 lote C — rotas do hub montadas no Worker (mesmo bloco Nashverse de
// /api/notify, mesmos guardas: configured + validSession + sameOrigin
// nas escritas + rate limit). Harness copiado do molde de
// tests/memory-notes-search.test.js: um NashMemory real sobre um Map.

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  AI: { async run() { return { response: "Olá! Estou funcionando." }; } },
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
    async alarm() { return instance.alarm(); },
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
  return { memoryEnv: { ...env, NASH_MEMORY: binding } };
}

test("hub routes: GET /api/agents lists the seeded Duo agents", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/agents", { headers: { cookie } }), memoryEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.agents.length, 2);
  assert.deepEqual(body.agents.map((agent) => agent.id), ["nash", "fashionbat"]);
  assert.equal(body.agents[0].dailyQuota, 100);
  assert.ok(Array.isArray(body.agents[0].allowlist) && body.agents[0].allowlist.length > 0);
});

test("hub routes: /api/agents requires a session and refuses cross-origin writes", async () => {
  const { memoryEnv } = setup();
  const anon = await worker.fetch(req("/api/agents"), memoryEnv);
  assert.equal(anon.status, 401);
  const anonPost = await worker.fetch(req("/api/agents", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ id: "scout", name: "Scout" }),
  }), memoryEnv);
  assert.equal(anonPost.status, 401);

  const cookie = await login();
  const evil = await worker.fetch(req("/api/agents", {
    method: "POST",
    headers: { origin: "https://evil.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ id: "scout", name: "Scout" }),
  }), memoryEnv);
  assert.equal(evil.status, 403);
});

test("hub routes: register, read, update and delete an agent end to end", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const created = await worker.fetch(req("/api/agents", {
    method: "POST", headers,
    body: JSON.stringify({ id: "scout", name: "Scout", allowlist: ["network.fetch"], dailyQuota: 10 }),
  }), memoryEnv);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).agent.id, "scout");

  const duplicate = await worker.fetch(req("/api/agents", {
    method: "POST", headers,
    body: JSON.stringify({ id: "scout", name: "Scout 2" }),
  }), memoryEnv);
  assert.equal(duplicate.status, 409);

  const got = await worker.fetch(req("/api/agents/scout", { headers: { cookie } }), memoryEnv);
  assert.equal(got.status, 200);
  assert.equal((await got.json()).agent.dailyQuota, 10);

  const patched = await worker.fetch(req("/api/agents/scout", {
    method: "PATCH", headers,
    body: JSON.stringify({ dailyQuota: 5, enabled: false }),
  }), memoryEnv);
  assert.equal(patched.status, 200);
  const patchedBody = await patched.json();
  assert.equal(patchedBody.agent.dailyQuota, 5);
  assert.equal(patchedBody.agent.enabled, false);

  const deleted = await worker.fetch(req("/api/agents/scout", { method: "DELETE", headers }), memoryEnv);
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).removed, true);

  const gone = await worker.fetch(req("/api/agents/scout", { headers: { cookie } }), memoryEnv);
  assert.equal(gone.status, 404);

  // Agente seed é permanente: DELETE é recusado.
  const deleteSeed = await worker.fetch(req("/api/agents/nash", { method: "DELETE", headers }), memoryEnv);
  assert.equal(deleteSeed.status, 400);
  const stillThere = await worker.fetch(req("/api/agents/nash", { headers: { cookie } }), memoryEnv);
  assert.equal(stillThere.status, 200);
});

test("hub routes: /api/shared/prefs reads defaults and stores updates", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const anon = await worker.fetch(req("/api/shared/prefs"), memoryEnv);
  assert.equal(anon.status, 401);

  const read = await worker.fetch(req("/api/shared/prefs", { headers: { cookie } }), memoryEnv);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).prefs, { duoMode: "duo", language: "pt-BR", notificationsEnabled: true });

  const updated = await worker.fetch(req("/api/shared/prefs", {
    method: "PUT", headers,
    body: JSON.stringify({ prefs: { duoMode: "nash", language: "en" } }),
  }), memoryEnv);
  assert.equal(updated.status, 200);
  assert.deepEqual((await updated.json()).prefs, { duoMode: "nash", language: "en", notificationsEnabled: true });

  const bad = await worker.fetch(req("/api/shared/prefs", {
    method: "PUT", headers,
    body: JSON.stringify({ prefs: { duoMode: "trio" } }),
  }), memoryEnv);
  assert.equal(bad.status, 400);
});

test("hub routes: /api/shared/decisions records and filters by author", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const created = await worker.fetch(req("/api/shared/decisions", {
    method: "POST", headers,
    body: JSON.stringify({ decision: "Priorizar o gerador", author: "duo", rationale: "É a prioridade operacional." }),
  }), memoryEnv);
  assert.equal(created.status, 201);
  const id = (await created.json()).decision.id;
  assert.ok(id);

  const hers = await worker.fetch(req("/api/shared/decisions", {
    method: "POST", headers,
    body: JSON.stringify({ decision: "Revisar o estilo", author: "fashionbat" }),
  }), memoryEnv);
  assert.equal(hers.status, 201);

  const all = await worker.fetch(req("/api/shared/decisions", { headers: { cookie } }), memoryEnv);
  assert.equal((await all.json()).decisions.length, 2);

  const filtered = await worker.fetch(req("/api/shared/decisions?author=fashionbat", { headers: { cookie } }), memoryEnv);
  assert.equal(filtered.status, 200);
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.decisions.length, 1);
  assert.equal(filteredBody.decisions[0].author, "fashionbat");

  const got = await worker.fetch(req("/api/shared/decisions/" + id, { headers: { cookie } }), memoryEnv);
  assert.equal(got.status, 200);
  assert.equal((await got.json()).decision.decision, "Priorizar o gerador");

  const missing = await worker.fetch(req("/api/shared/decisions/inexistente", { headers: { cookie } }), memoryEnv);
  assert.equal(missing.status, 404);

  const bad = await worker.fetch(req("/api/shared/decisions", {
    method: "POST", headers,
    body: JSON.stringify({ decision: "x", author: "user" }),
  }), memoryEnv);
  assert.equal(bad.status, 400);
});

test("hub routes: GET /api/hub agrega agentes, notificações, posts, life-room, decisões e prefs", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const headers = { cookie, origin: "https://nash.example", "content-type": "application/json" };
  const created = await worker.fetch(req("/api/notify", {
    method: "POST", headers,
    body: JSON.stringify({ author: "nash", category: "updates", title: "Hub", message: "Agregado" }),
  }), memoryEnv);
  assert.equal(created.status, 201);
  const response = await worker.fetch(req("/api/hub", { headers: { cookie } }), memoryEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ["agents", "decisions", "lifeRoom", "notifications", "posts", "prefs"]);
  assert.equal(body.agents.agents.length, 2);
  assert.equal(body.notifications.items.length, 1);
  assert.equal(body.posts.length, 0);
  assert.equal(body.decisions.decisions.length, 0);
  assert.equal(typeof body.prefs.prefs, "object");
});

test("hub routes: POST /api/hub é recusado (hub não tem escrita própria)", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/hub", {
    method: "POST", headers: { cookie, origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({}),
  }), memoryEnv);
  assert.equal(response.status, 405);
});
