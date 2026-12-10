/* FRENTE 1 — SEGURANÇA (OPERAÇÃO SINGULAR) — I1 fail-closed + gate 0.3.
 *
 * Regressão do isolamento do preview + do portão de uso para imagem.
 * Base: branch fix/comfyui-first-png-lcm-fast-path-v1, head f389b39
 * (isolamento: remoção de --var NASH_PUBLIC_PREVIEW:true do workflow).
 * O bypass em código (src/index.js validSession, "if NASH_PUBLIC_PREVIEW
 * return true") foi REMOVIDO aqui; estes testes travam a regressão:
 * nenhuma flag de ambiente concede sessão, e imagem FLUX sem contador
 * é recusada antes de executar.
 *
 * Harness copiado do molde de tests/autonomy/usage-wiring.test.js:
 * NashMemory REAL sobre um Map, atrás do worker.fetch.
 */
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";
import { ASSISTANT_USAGE_KEY } from "../src/autonomy/usage.js";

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

function fluxMock() {
  const calls = [];
  return {
    calls,
    run: async () => { calls.push(1); return { image: "aW1hZ2U=" }; },
  };
}

function postImage(cookie, imageEnv, body = { prompt: "Uma capa de álbum trap gótico.", approvePaidInference: true }) {
  return worker.fetch(req("/api/images/generate", {
    method: "POST",
    headers: { origin: "https://nash.example", ...(cookie ? { cookie } : {}), "content-type": "application/json" },
    body: JSON.stringify(body),
  }), imageEnv);
}

/* --- I1: o bypass de preview não existe mais --- */

test("I1: GET /api/session anônimo → 401 authenticated:false (sem flag)", async () => {
  const response = await worker.fetch(req("/api/session"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { authenticated: false });
});

test("I1: GET /api/session anônimo → 401 MESMO com NASH_PUBLIC_PREVIEW=true no env", async () => {
  const previewEnv = { ...env, NASH_PUBLIC_PREVIEW: "true" };
  const response = await worker.fetch(req("/api/session"), previewEnv);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { authenticated: false });
});

test("I1: rota protegida anônima → 401 mesmo com a flag de preview ligada", async () => {
  const previewEnv = { ...env, NASH_PUBLIC_PREVIEW: "true" };
  const response = await worker.fetch(req("/api/agents"), previewEnv);
  assert.equal(response.status, 401);
});

test("I1: sessão válida do dono continua autenticando com a flag presente", async () => {
  const previewEnv = { ...env, NASH_PUBLIC_PREVIEW: "true" };
  const cookie = await login(previewEnv);
  const response = await worker.fetch(req("/api/session", { headers: { cookie } }), previewEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { authenticated: true });
});

/* --- 0.3: FLUX pelo portão, kind "image" fail-closed --- */

test("0.3: POST /api/images/generate anônimo → 401 (sem sessão, sem flag que salve)", async () => {
  const ai = fluxMock();
  const response = await postImage(null, { ...env, NASH_PUBLIC_PREVIEW: "true", AI: ai });
  assert.equal(response.status, 401);
  assert.equal(ai.calls.length, 0);
});

test("0.3: POST /api/images/generate com cookie inválido → 401, sem chamar o modelo", async () => {
  const ai = fluxMock();
  const response = await postImage("nash_session=lixo.invalido.assinatura", { ...env, AI: ai });
  assert.equal(response.status, 401);
  assert.equal(ai.calls.length, 0);
});

test("0.3: imagem sem NASH_MEMORY → 503 fail-closed, modelo NÃO chamado", async () => {
  const ai = fluxMock();
  const imageEnv = { ...env, AI: ai };
  const cookie = await login(imageEnv);
  const response = await postImage(cookie, imageEnv);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Contador de uso indisponível/);
  assert.equal(ai.calls.length, 0);
});

test("0.3: imagem com contador → 200 e conta 1 no teto diário do NASH", async () => {
  const binding = memoryBinding();
  const ai = fluxMock();
  const imageEnv = { ...env, NASH_MEMORY: binding, AI: ai };
  const cookie = await login(imageEnv);
  const response = await postImage(cookie, imageEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.model, "@cf/black-forest-labs/flux-1-schnell");
  assert.equal(body.dataUri, "data:image/jpeg;base64,aW1hZ2U=");
  assert.equal(ai.calls.length, 1);

  const view = await worker.fetch(req("/api/autonomy/usage", { headers: { cookie } }), imageEnv);
  assert.equal((await view.json()).counts.nash, 1);
  assert.equal(binding.raw(ASSISTANT_USAGE_KEY).counts.nash, 1);
});

test("0.3: imagem no teto diário → 429, modelo NÃO chamado, contador intacto", async () => {
  const binding = memoryBinding();
  binding.seed(ASSISTANT_USAGE_KEY, {
    day: todayUtc(),
    limits: { nash: 1, fashionbat: 60 },
    counts: { nash: 1, fashionbat: 0 },
    pausedAt: { nash: new Date().toISOString(), fashionbat: null },
    version: 1,
    updatedAt: new Date().toISOString(),
  });
  const ai = fluxMock();
  const imageEnv = { ...env, NASH_MEMORY: binding, AI: ai };
  const cookie = await login(imageEnv);
  const response = await postImage(cookie, imageEnv);
  assert.equal(response.status, 429);
  assert.equal(ai.calls.length, 0);
  assert.equal(binding.raw(ASSISTANT_USAGE_KEY).counts.nash, 1);
});
