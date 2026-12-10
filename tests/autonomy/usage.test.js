/* FASE 5 — Lote E: contador diário de chamadas por assistente.
 *
 * Prova exigida pelo plano: contador incrementa e é lido de volta; no
 * teto, a resposta é a mensagem honesta sem nenhuma chamada de modelo (o
 * teste conta as chamadas do mock de IA: zero); virada de dia zera;
 * atomicidade via fake transacional (transações serializadas +
 * copy-on-write com rollback, mesmo contrato do DO real).
 *
 * O fake simples (get/put + transaction que delega direto) é o molde de
 * tests/nashverse/notify.test.js. O fake transacional abaixo é o mesmo
 * molde com serialização real: sem ele, incrementos paralelos perderiam
 * atualizações e a atomicidade não seria testável.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  ASSISTANT_USAGE_KEY,
  DEFAULT_DAILY_LIMITS,
  attemptModelCall,
  buildPausedMessage,
  checkUsage,
  getUsage,
  recordModelCall,
  setDailyLimits,
  shouldCountModelCall,
} from "../../src/autonomy/usage.js";

/* Fake simples, molde nashverse (sem serialização — igual ao usado nos
 * testes de Notify/NPC Life/Social). */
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

/* Fake transacional: transações executam em fila (serializadas, como o DO
 * real) sobre um snapshot copy-on-write; se o callback lançar, nada é
 * commitado (rollback). É isto que torna o incremento atômico testável. */
function createTransactionalStorage() {
  const values = new Map();
  let queue = Promise.resolve();
  const api = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
    transaction: (callback) => {
      const run = queue.then(async () => {
        const snapshot = new Map(
          [...values].map(([key, value]) => [key, structuredClone(value)]),
        );
        const txStore = {
          get: async (key) => snapshot.get(key),
          put: async (key, value) => { snapshot.set(key, structuredClone(value)); },
        };
        const result = await callback(txStore);
        for (const [key, value] of snapshot) values.set(key, value);
        return result;
      });
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    raw: (key) => values.get(key),
  };
  return api;
}

const DAY1 = "2026-12-08T10:00:00.000Z";
const DAY2 = "2026-12-09T10:00:00.000Z";

test("usage: incremento é lido de volta e o saldo restante é honesto", async () => {
  const storage = createStorage();
  const first = await recordModelCall(storage, "nash", { now: DAY1 });
  assert.equal(first.counted, true);
  assert.equal(first.count, 1);
  assert.equal(first.limit, DEFAULT_DAILY_LIMITS.nash);
  assert.equal(first.remaining, DEFAULT_DAILY_LIMITS.nash - 1);

  await recordModelCall(storage, "nash", { now: DAY1 });
  await recordModelCall(storage, "fashionbat", { now: DAY1 });

  const view = await getUsage(storage, { now: DAY1 });
  assert.equal(view.day, "2026-12-08");
  assert.equal(view.counts.nash, 2);
  assert.equal(view.counts.fashionbat, 1);
  assert.equal(view.remaining.nash, DEFAULT_DAILY_LIMITS.nash - 2);
  assert.equal(view.remaining.fashionbat, DEFAULT_DAILY_LIMITS.fashionbat - 1);
  assert.equal(view.paused.nash, false);
  assert.equal(view.paused.fashionbat, false);

  /* O registro persiste na chave do DO, com versionamento otimista. */
  const raw = storage.raw(ASSISTANT_USAGE_KEY);
  assert.equal(raw.counts.nash, 2);
  assert.equal(raw.version, 3);
});

test("usage: consulta não incrementa e não cria registro", async () => {
  const storage = createStorage();
  const check = await checkUsage(storage, "nash", { now: DAY1 });
  assert.equal(check.allowed, true);
  assert.equal(check.count, 0);
  assert.equal(check.remaining, DEFAULT_DAILY_LIMITS.nash);
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);
});

test("usage: chamadas de imagem FLUX contam (I1 / HUNK 4 — fail-closed)", async () => {
  assert.equal(shouldCountModelCall("image"), true);
  assert.equal(shouldCountModelCall("text"), true);
  assert.equal(shouldCountModelCall(undefined), true);

  const storage = createStorage();
  const outcome = await recordModelCall(storage, "nash", { now: DAY1, kind: "image" });
  assert.equal(outcome.counted, true);
  assert.equal(outcome.count, 1);
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.nash, 1);

  /* O portão deixa a imagem passar, chama o modelo UMA vez e conta. */
  let modelCalls = 0;
  const gated = await attemptModelCall(storage, "nash", async () => {
    modelCalls += 1;
    return "png-ok";
  }, { now: DAY1, kind: "image" });
  assert.equal(modelCalls, 1);
  assert.equal(gated.allowed, true);
  assert.equal(gated.counted, true);
  assert.equal(gated.result, "png-ok");
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.nash, 2);
});

test("usage: storage indisponível recusa fail-closed sem chamar o modelo", async () => {
  const throwing = {
    get: async () => { throw new Error("DO fora do ar"); },
    put: async () => { throw new Error("DO fora do ar"); },
    transaction: async () => { throw new Error("DO fora do ar"); },
  };
  let modelCalls = 0;
  const gated = await attemptModelCall(throwing, "nash", async () => {
    modelCalls += 1;
    return "nunca-deveria-existir";
  }, { now: DAY1, kind: "image" });
  assert.equal(modelCalls, 0);
  assert.equal(gated.allowed, false);
  assert.equal(gated.counted, false);
  assert.match(gated.error, /Contador de uso indisponível/);
});

test("usage: no teto, a recusa é honesta e o mock de IA é chamado ZERO vezes", async () => {
  const storage = createStorage();
  const set = await setDailyLimits(storage, { nash: 2, fashionbat: 1 }, { now: DAY1 });
  assert.equal(set.updated, true);

  assert.equal((await recordModelCall(storage, "nash", { now: DAY1 })).counted, true);
  const second = await recordModelCall(storage, "nash", { now: DAY1 });
  assert.equal(second.counted, true);
  assert.equal(second.count, 2);
  assert.equal(second.remaining, 0);

  /* Incremento direto além do teto é recusado — nunca ultrapassa. */
  const over = await recordModelCall(storage, "nash", { now: DAY1 });
  assert.equal(over.counted, false);
  assert.equal(over.reason, "limit_reached");
  assert.match(over.message, /teto diário de 2 chamadas/);
  assert.match(over.message, /Nenhuma chamada extra foi feita/);
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.nash, 2);

  /* O portão: zero chamadas ao mock, mensagem honesta com os números. */
  let modelCalls = 0;
  const gated = await attemptModelCall(storage, "nash", async () => {
    modelCalls += 1;
    return "nunca-deveria-existir";
  }, { now: DAY1 });
  assert.equal(modelCalls, 0);
  assert.equal(gated.allowed, false);
  assert.equal(gated.counted, false);
  assert.equal(gated.reason, "limit_reached");
  assert.equal(gated.result, undefined);
  assert.match(gated.message, /NASH atingiu o teto diário de 2 chamadas de modelo \(2\/2 hoje, 2026-12-08\)/);
  assert.match(gated.message, /O contador zera à meia-noite \(UTC\)/);
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.nash, 2);

  /* A outra assistente tem teto próprio e independente. */
  const fb = await checkUsage(storage, "fashionbat", { now: DAY1 });
  assert.equal(fb.allowed, true);
  assert.equal(fb.limit, 1);
  const fbView = await getUsage(storage, { now: DAY1 });
  assert.equal(fbView.paused.nash, true);
  assert.equal(fbView.paused.fashionbat, false);
  assert.equal(typeof fbView.pausedAt.nash, "string");
  assert.equal(fbView.pausedAt.fashionbat, null);
});

test("usage: attemptModelCall conta a chamada concluída e devolve o resultado intacto", async () => {
  const storage = createStorage();
  let modelCalls = 0;
  const gated = await attemptModelCall(storage, "fashionbat", async () => {
    modelCalls += 1;
    return { text: "resposta real" };
  }, { now: DAY1 });
  assert.equal(modelCalls, 1);
  assert.equal(gated.allowed, true);
  assert.equal(gated.counted, true);
  assert.deepEqual(gated.result, { text: "resposta real" });
  assert.equal(gated.count, 1);
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.fashionbat, 1);
});

test("usage: erro do modelo propaga e não é contado", async () => {
  const storage = createStorage();
  await assert.rejects(
    () => attemptModelCall(storage, "nash", async () => { throw new Error("provedor fora do ar"); }, { now: DAY1 }),
    /provedor fora do ar/,
  );
  assert.equal((await getUsage(storage, { now: DAY1 })).counts.nash, 0);
});

test("usage: virada de dia zera os contadores e limpa a pausa, preservando os tetos", async () => {
  const storage = createStorage();
  await setDailyLimits(storage, { nash: 1 }, { now: DAY1 });
  await recordModelCall(storage, "nash", { now: DAY1 });
  assert.equal((await getUsage(storage, { now: DAY1 })).paused.nash, true);

  /* Leitura no dia seguinte já mostra zero, sem escrever nada. */
  const nextDay = await getUsage(storage, { now: DAY2 });
  assert.equal(nextDay.day, "2026-12-09");
  assert.equal(nextDay.counts.nash, 0);
  assert.equal(nextDay.paused.nash, false);
  assert.equal(nextDay.pausedAt.nash, null);
  assert.equal(nextDay.limits.nash, 1);

  /* E o primeiro incremento do dia novo grava o registro do dia novo. */
  const first = await recordModelCall(storage, "nash", { now: DAY2 });
  assert.equal(first.counted, true);
  assert.equal(first.count, 1);
  assert.equal(first.day, "2026-12-09");
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY).day, "2026-12-09");
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY).counts.nash, 1);
});

test("usage: atomicidade — 50 incrementos paralelos, nenhum perdido", async () => {
  const storage = createTransactionalStorage();
  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      recordModelCall(storage, "nash", { now: DAY1 })),
  );
  assert.equal(results.filter((r) => r.counted).length, 50);
  assert.deepEqual(
    results.map((r) => r.count).sort((a, b) => a - b),
    Array.from({ length: 50 }, (_, i) => i + 1),
  );
  const view = await getUsage(storage, { now: DAY1 });
  assert.equal(view.counts.nash, 50);
  assert.equal(view.remaining.nash, DEFAULT_DAILY_LIMITS.nash - 50);
});

test("usage: rollback — transação que lança não deixa escrita parcial", async () => {
  const storage = createTransactionalStorage();
  await recordModelCall(storage, "nash", { now: DAY1 });
  const before = storage.raw(ASSISTANT_USAGE_KEY);
  await assert.rejects(
    () => storage.transaction(async (tx) => {
      await tx.put(ASSISTANT_USAGE_KEY, { ...before, counts: { nash: 999, fashionbat: 0 } });
      throw new Error("falha no meio da transação");
    }),
    /falha no meio da transação/,
  );
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY).counts.nash, 1);
});

test("usage: módulo funciona sem transaction (fallback get/put, molde nashverse)", async () => {
  const values = new Map();
  const storage = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
  };
  const outcome = await recordModelCall(storage, "nash", { now: DAY1 });
  assert.equal(outcome.counted, true);
  assert.equal(outcome.count, 1);
});

test("usage: assistente desconhecido é recusado sem contar e sem chamar o modelo", async () => {
  const storage = createStorage();
  const outcome = await recordModelCall(storage, "gpt", { now: DAY1 });
  assert.equal(outcome.counted, false);
  assert.match(outcome.error, /Assistente desconhecido/);
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);

  let modelCalls = 0;
  const gated = await attemptModelCall(storage, "gpt", async () => {
    modelCalls += 1;
    return "x";
  }, { now: DAY1 });
  assert.equal(modelCalls, 0);
  assert.equal(gated.allowed, false);
});

test("usage: setDailyLimits valida tudo antes de escrever", async () => {
  const storage = createStorage();
  for (const bad of [
    { gpt: 10 },
    { nash: 0 },
    { nash: -5 },
    { nash: 1.5 },
    { nash: "100" },
    {},
  ]) {
    const outcome = await setDailyLimits(storage, bad, { now: DAY1 });
    assert.equal(outcome.updated, false, JSON.stringify(bad));
  }
  assert.equal(storage.raw(ASSISTANT_USAGE_KEY), undefined);

  const ok = await setDailyLimits(storage, { fashionbat: 30 }, { now: DAY1 });
  assert.equal(ok.updated, true);
  assert.equal(ok.limits.fashionbat, 30);
  assert.equal(ok.limits.nash, DEFAULT_DAILY_LIMITS.nash);

  /* Teto novo abaixo do uso atual pausa imediatamente. */
  await recordModelCall(storage, "fashionbat", { now: DAY1 });
  const lowered = await setDailyLimits(storage, { fashionbat: 1 }, { now: DAY1 });
  assert.equal(lowered.paused.fashionbat, true);
  assert.equal(lowered.counts.fashionbat, 1);
});

test("usage: mensagem de pausa carrega os números reais do dia", async () => {
  const storage = createStorage();
  await setDailyLimits(storage, { fashionbat: 3 }, { now: DAY1 });
  await recordModelCall(storage, "fashionbat", { now: DAY1 });
  await recordModelCall(storage, "fashionbat", { now: DAY1 });
  await recordModelCall(storage, "fashionbat", { now: DAY1 });
  const view = await getUsage(storage, { now: DAY1 });
  const message = buildPausedMessage("fashionbat", view);
  assert.match(message, /FashionBat atingiu o teto diário de 3 chamadas de modelo \(3\/3 hoje, 2026-12-08\)/);
  assert.match(message, /Nenhuma chamada extra foi feita/);
  assert.match(message, /zera à meia-noite \(UTC\)/);
});
