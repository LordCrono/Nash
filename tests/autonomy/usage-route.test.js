/* FASE 5 — Lote E: rota DO do contador de uso por assistente.
 *
 * Prova o handler puro handleUsageRoute (mesmo molde de
 * tests/nashverse/notify.test.js): cada rota responde com o status e o
 * corpo certos, sem o Worker entrypoint e sem tocar no DO real.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { handleUsageRoute } from "../../src/autonomy/usage-route.js";
import { ASSISTANT_USAGE_KEY, DEFAULT_DAILY_LIMITS } from "../../src/autonomy/usage.js";

/* Fake simples, molde nashverse. */
function createStorage() {
  const values = new Map();
  const store = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
  };
  return {
    get: store.get,
    put: store.put,
    transaction: async (callback) => callback(store),
    raw: (key) => values.get(key),
  };
}

const DAY1 = "2026-12-08T10:00:00.000Z";

test("usage-route: GET /api/autonomy/usage devolve a visão do dia vazio", async () => {
  const storage = createStorage();
  const outcome = await handleUsageRoute(storage, { method: "GET", path: "/api/autonomy/usage", now: DAY1 });
  assert.equal(outcome.status, 200);
  assert.equal(outcome.body.day, "2026-12-08");
  assert.equal(outcome.body.counts.nash, 0);
  assert.equal(outcome.body.counts.fashionbat, 0);
  assert.equal(outcome.body.limits.nash, DEFAULT_DAILY_LIMITS.nash);
  assert.equal(outcome.body.limits.fashionbat, DEFAULT_DAILY_LIMITS.fashionbat);
  assert.equal(outcome.body.paused.nash, false);
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);
});

test("usage-route: POST record incrementa e a visão reflete", async () => {
  const storage = createStorage();
  const recorded = await handleUsageRoute(storage, {
    method: "POST",
    path: "/api/autonomy/usage/record",
    body: { assistant: "fashionbat" },
    now: DAY1,
  });
  assert.equal(recorded.status, 200);
  assert.equal(recorded.body.counted, true);
  assert.equal(recorded.body.count, 1);
  assert.equal(recorded.body.assistant, "fashionbat");

  const view = await handleUsageRoute(storage, { method: "GET", path: "/api/autonomy/usage", now: DAY1 });
  assert.equal(view.body.counts.fashionbat, 1);
  assert.equal(view.body.counts.nash, 0);
  assert.equal(view.body.remaining.fashionbat, DEFAULT_DAILY_LIMITS.fashionbat - 1);
});

test("usage-route: record de assistente desconhecido é 400 e não escreve", async () => {
  const storage = createStorage();
  const outcome = await handleUsageRoute(storage, {
    method: "POST",
    path: "/api/autonomy/usage/record",
    body: { assistant: "gpt" },
    now: DAY1,
  });
  assert.equal(outcome.status, 400);
  assert.match(outcome.body.error, /Assistente desconhecido/);
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);
});

test("usage-route: record com kind image não conta (200, counted false)", async () => {
  const storage = createStorage();
  const outcome = await handleUsageRoute(storage, {
    method: "POST",
    path: "/api/autonomy/usage/record",
    body: { assistant: "nash", kind: "image" },
    now: DAY1,
  });
  assert.equal(outcome.status, 200);
  assert.equal(outcome.body.counted, false);
  assert.equal(outcome.body.reason, "image_not_counted");
  const view = await handleUsageRoute(storage, { method: "GET", path: "/api/autonomy/usage", now: DAY1 });
  assert.equal(view.body.counts.nash, 0);
});

test("usage-route: check no teto devolve allowed false com a mensagem honesta", async () => {
  const storage = createStorage();
  const set = await handleUsageRoute(storage, {
    method: "PUT",
    path: "/api/autonomy/usage/limits",
    body: { limits: { nash: 1 } },
    now: DAY1,
  });
  assert.equal(set.status, 200);
  assert.equal(set.body.updated, true);

  const recorded = await handleUsageRoute(storage, {
    method: "POST",
    path: "/api/autonomy/usage/record",
    body: { assistant: "nash" },
    now: DAY1,
  });
  assert.equal(recorded.body.counted, true);

  /* Incremento além do teto: 200 com counted:false (recusa é resultado). */
  const over = await handleUsageRoute(storage, {
    method: "POST",
    path: "/api/autonomy/usage/record",
    body: { assistant: "nash" },
    now: DAY1,
  });
  assert.equal(over.status, 200);
  assert.equal(over.body.counted, false);
  assert.equal(over.body.reason, "limit_reached");
  assert.match(over.body.message, /teto diário de 1 chamada/);

  /* Check via GET (query vira body no mount, molde notify). */
  const check = await handleUsageRoute(storage, {
    method: "GET",
    path: "/api/autonomy/usage/check",
    body: { assistant: "nash" },
    now: DAY1,
  });
  assert.equal(check.status, 200);
  assert.equal(check.body.allowed, false);
  assert.equal(check.body.paused, true);
  assert.match(check.body.message, /NASH atingiu o teto diário de 1 chamadas de modelo \(1\/1 hoje, 2026-12-08\)/);
});

test("usage-route: PUT limits valida antes de escrever; assistente inválido é 400", async () => {
  const storage = createStorage();
  for (const bad of [{ limits: { nash: 0 } }, { limits: { gpt: 10 } }, { limits: {} }, {}]) {
    const outcome = await handleUsageRoute(storage, {
      method: "PUT",
      path: "/api/autonomy/usage/limits",
      body: bad,
      now: DAY1,
    });
    assert.equal(outcome.status, 400, JSON.stringify(bad));
  }
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);

  const ok = await handleUsageRoute(storage, {
    method: "PATCH",
    path: "/api/autonomy/usage/limits",
    body: { limits: { fashionbat: 30 } },
    now: DAY1,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.limits.fashionbat, 30);
  assert.equal(ok.body.limits.nash, DEFAULT_DAILY_LIMITS.nash);
});

test("usage-route: rota desconhecida é 404 e método errado é 405", async () => {
  const storage = createStorage();
  const unknown = await handleUsageRoute(storage, { method: "GET", path: "/api/autonomy/usage/xyz", now: DAY1 });
  assert.equal(unknown.status, 404);
  const wrongMethod = await handleUsageRoute(storage, {
    method: "GET",
    path: "/api/autonomy/usage/record",
    body: { assistant: "nash" },
    now: DAY1,
  });
  assert.equal(wrongMethod.status, 405);
  const postOnView = await handleUsageRoute(storage, { method: "POST", path: "/api/autonomy/usage", now: DAY1 });
  assert.equal(postOnView.status, 405);
});

test("usage-route: barra final é tolerada", async () => {
  const storage = createStorage();
  const outcome = await handleUsageRoute(storage, { method: "GET", path: "/api/autonomy/usage/", now: DAY1 });
  assert.equal(outcome.status, 200);
  assert.equal(outcome.body.day, "2026-12-08");
});
