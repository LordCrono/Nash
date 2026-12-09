/* FASE 5 — Lote E (fiação da autonomia): mount da rota de uso no DO +
 * forward no Worker + portão de uso em runNashAgent.
 *
 * Harness copiado do molde de tests/nashverse/hub-routes.test.js: um
 * NashMemory REAL sobre um Map, atrás do worker.fetch — o teste prova o
 * caminho inteiro (Worker -> stub -> DO real -> módulo de uso), não um
 * fake da rota.
 */
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../src/index.js";
import { NashMemory } from "../../src/memory.js";
import { ASSISTANT_USAGE_KEY, DEFAULT_DAILY_LIMITS } from "../../src/autonomy/usage.js";

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
};
const req = (path, options = {}) => new Request("https://nash.example" + path, options);
const todayUtc = () => new Date().toISOString().slice(0, 10);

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

function makeAiMock() {
  const calls = [];
  return {
    calls,
    run: async (model, opts) => {
      calls.push({ model, messages: opts.messages });
      return { response: "Olá! Tudo bem por aqui." };
    },
  };
}

async function postCommand(cookie, memoryEnv, body, ai) {
  return worker.fetch(req("/api/command", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { ...memoryEnv, AI: ai });
}

/* --- Mount no DO + forward no Worker --- */

test("usage wiring: GET /api/autonomy/usage atravessa o forward até o DO real", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const response = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.day, todayUtc());
  assert.equal(body.counts.nash, 0);
  assert.equal(body.counts.fashionbat, 0);
  assert.equal(body.limits.nash, DEFAULT_DAILY_LIMITS.nash);
  assert.equal(body.paused.nash, false);
});

test("usage wiring: POST record + GET check passam pelo forward e persistem no DO", async () => {
  const { binding, memoryEnv } = setup();
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };
  const recorded = await worker.fetch(req("/api/autonomy/usage/record", {
    method: "POST", headers, body: JSON.stringify({ assistant: "fashionbat" }),
  }), memoryEnv);
  assert.equal(recorded.status, 200);
  assert.equal((await recorded.json()).counted, true);

  const check = await worker.fetch(req("/api/autonomy/usage/check?assistant=fashionbat", { headers: { cookie } }), memoryEnv);
  assert.equal(check.status, 200);
  const checkBody = await check.json();
  assert.equal(checkBody.allowed, true);
  assert.equal(checkBody.count, 1);

  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal((await view.json()).counts.fashionbat, 1);
  /* O registro vive no DO, sob a chave do módulo. */
  assert.equal(binding.raw(ASSISTANT_USAGE_KEY).counts.fashionbat, 1);
});

test("usage wiring: PUT limits pelo forward edita o teto e o check reflete", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };
  const set = await worker.fetch(req("/api/autonomy/usage/limits", {
    method: "PUT", headers, body: JSON.stringify({ limits: { nash: 5 } }),
  }), memoryEnv);
  assert.equal(set.status, 200);
  const setBody = await set.json();
  assert.equal(setBody.updated, true);
  assert.equal(setBody.limits.nash, 5);
  assert.equal(setBody.limits.fashionbat, DEFAULT_DAILY_LIMITS.fashionbat);
});

test("usage wiring: guardas do bloco Nashverse valem para /api/autonomy/usage*", async () => {
  const { memoryEnv } = setup();
  /* Sem sessão: 401 na leitura e na escrita. */
  const noSession = await worker.fetch(req("/api/autonomy/usage"), memoryEnv);
  assert.equal(noSession.status, 401);
  const noSessionWrite = await worker.fetch(req("/api/autonomy/usage/record", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ assistant: "nash" }),
  }), memoryEnv);
  assert.equal(noSessionWrite.status, 401);

  /* Com sessão mas sem origin na escrita: 403 (sameOrigin). */
  const cookie = await login();
  const noOrigin = await worker.fetch(req("/api/autonomy/usage/record", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ assistant: "nash" }),
  }), memoryEnv);
  assert.equal(noOrigin.status, 403);
});

test("usage wiring: seção desconhecida continua 404 no DO (allowlist não abriu tudo)", async () => {
  const { binding } = setup();
  const stub = binding.get();
  const response = await stub.fetch("https://nash-memory.internal/nashverse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ section: "bogus", method: "GET", path: "/api/bogus" }),
  });
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /Seção do Nashverse desconhecida/);
});

/* --- Portão em runNashAgent (gateModelCall) --- */

test("usage gate: chamada de chat conta 1 no DO para a persona do turno (nash)", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const ai = makeAiMock();
  const response = await postCommand(cookie, memoryEnv, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }], mode: "nash",
  }, ai);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reply, "Olá! Tudo bem por aqui.");
  assert.equal(ai.calls.length, 1);

  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  const body = await view.json();
  assert.equal(body.counts.nash, 1);
  assert.equal(body.counts.fashionbat, 0);
});

test("usage gate: mode fashionbat conta para a FashionBat, não para o NASH", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const ai = makeAiMock();
  const response = await postCommand(cookie, memoryEnv, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }], mode: "fashionbat",
  }, ai);
  assert.equal(response.status, 200);
  assert.equal(ai.calls.length, 1);

  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  const body = await view.json();
  assert.equal(body.counts.fashionbat, 1);
  assert.equal(body.counts.nash, 0);
});

test("usage gate: no teto, a resposta é a mensagem honesta e o modelo NÃO é chamado", async () => {
  const { binding, memoryEnv } = setup();
  /* Teto 1 já atingido hoje: check devolve allowed false. */
  binding.seed(ASSISTANT_USAGE_KEY, {
    day: todayUtc(),
    limits: { nash: 1, fashionbat: 60 },
    counts: { nash: 1, fashionbat: 0 },
    pausedAt: { nash: new Date().toISOString(), fashionbat: null },
    version: 1,
    updatedAt: new Date().toISOString(),
  });
  const cookie = await login();
  const ai = makeAiMock();
  const response = await postCommand(cookie, memoryEnv, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }], mode: "nash",
  }, ai);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.match(body.reply, /teto diário de 1 chamadas de modelo \(1\/1 hoje/);
  assert.match(body.reply, /Nenhuma chamada extra foi feita/);
  assert.equal(ai.calls.length, 0);

  /* Nada foi contado além do teto. */
  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal((await view.json()).counts.nash, 1);
});

test("usage gate: erro do modelo propaga e NÃO é contado", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const ai = {
    calls: [],
    run: async () => { throw new Error("Workers AI indisponível"); },
  };
  const response = await postCommand(cookie, memoryEnv, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }],
  }, ai);
  /* Sem fallback configurado, o chat responde 503 — e o contador fica em 0. */
  assert.equal(response.status, 503);
  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal((await view.json()).counts.nash, 0);
});

test("usage gate: sem NASH_MEMORY o chat continua sem contar (degradação honesta)", async () => {
  const cookie = await login();
  const ai = makeAiMock();
  const response = await worker.fetch(req("/api/command", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ command: "Oi", messages: [{ role: "user", content: "Oi" }] }),
  }), { ...env, AI: ai });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reply, "Olá! Tudo bem por aqui.");
  assert.equal(ai.calls.length, 1);
});

test("usage gate: DO fora do ar no check não derruba o chat (fail-open, sem contar)", async () => {
  const { binding } = setup();
  const cookie = await login();
  const realStub = binding.get();
  const downBinding = {
    idFromName: (name) => name,
    get: () => ({
      fetch: async (input, init) => {
        if (String(input).includes("/nashverse")) throw new Error("DO down");
        return realStub.fetch(input, init);
      },
    }),
  };
  const ai = makeAiMock();
  const response = await postCommand(cookie, { ...env, NASH_MEMORY: downBinding }, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }],
  }, ai);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reply, "Olá! Tudo bem por aqui.");
  assert.equal(ai.calls.length, 1);
  /* Sem DO não há onde contar: o registro de uso nem existe. */
  assert.equal(binding.raw(ASSISTANT_USAGE_KEY), undefined);
});

/* --- Portão no caminho swarm direto (sem Workers AI) --- */

async function postSwarmDirect(cookie, memoryEnv, body) {
  /* Sem binding AI: o handler cai no caminho swarm direto. */
  return worker.fetch(req("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { ...memoryEnv, OPENAI_API_KEY: "test-openai-api-key" });
}

test("usage gate: swarm direto sem Workers AI conta 1 no DO e responde", async () => {
  const { memoryEnv } = setup();
  const cookie = await login();
  const requested = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return new Response(JSON.stringify({
      output: [{ content: [{ type: "output_text", text: "Análise do OpenAI." }] }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await postSwarmDirect(cookie, memoryEnv, {
      provider: "swarm", agents: ["openai"], approveExternalAgents: true,
      messages: [{ role: "user", content: "Oi" }],
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.reply, /Análise do OpenAI/);
    assert.equal(body.provider, "swarm");
    assert.equal(requested.length, 1);
    assert.match(requested[0], /api\.openai\.com/);
  } finally {
    globalThis.fetch = originalFetch;
  }
  /* Uma invocação do turno conta como UMA chamada, não uma por agente. */
  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal((await view.json()).counts.nash, 1);
});

test("usage gate: swarm direto no teto devolve a pausa honesta e NÃO chama o provedor", async () => {
  const { binding, memoryEnv } = setup();
  binding.seed(ASSISTANT_USAGE_KEY, {
    day: todayUtc(),
    limits: { nash: 1, fashionbat: 60 },
    counts: { nash: 1, fashionbat: 0 },
    pausedAt: { nash: new Date().toISOString(), fashionbat: null },
    version: 1,
    updatedAt: new Date().toISOString(),
  });
  const cookie = await login();
  const requested = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return new Response(JSON.stringify({
      output: [{ content: [{ type: "output_text", text: "Não deveria executar." }] }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await postSwarmDirect(cookie, memoryEnv, {
      provider: "swarm", agents: ["openai"], approveExternalAgents: true,
      messages: [{ role: "user", content: "Oi" }],
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.reply, /teto diário de 1 chamadas de modelo \(1\/1 hoje/);
    assert.match(body.reply, /Nenhuma chamada extra foi feita/);
    assert.equal(requested.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), memoryEnv);
  assert.equal((await view.json()).counts.nash, 1);
});
