import test from "node:test";
import assert from "node:assert/strict";
import {
  recordDecision,
  listDecisions,
  getDecision,
  getUserPrefs,
  setUserPrefs,
  handleSharedRoute,
  defaultUserPrefs,
  DECISIONS_KEY,
  USER_PREFS_KEY,
  MAX_DECISIONS,
} from "../../src/nashverse/shared.js";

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
    keys: () => [...values.keys()],
    raw: (key) => values.get(key),
  };
}

const T0 = "2026-12-08T10:00:00.000Z";

test("Shared: recordDecision stores a decision with author, rationale and mission", async () => {
  const storage = createStorage();
  const outcome = await recordDecision(storage, {
    decision: "Usar o LCM fast path para o primeiro PNG",
    author: "duo",
    rationale: "NASH propôs, FashionBat revisou e concordou.",
    missionId: "mission-png-1",
    now: T0,
  });
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.decision.decision, "Usar o LCM fast path para o primeiro PNG");
  assert.equal(outcome.decision.author, "duo");
  assert.equal(outcome.decision.rationale, "NASH propôs, FashionBat revisou e concordou.");
  assert.equal(outcome.decision.missionId, "mission-png-1");
  assert.equal(outcome.decision.createdAt, T0);
  const raw = storage.raw(DECISIONS_KEY);
  assert.equal(raw.decisions.length, 1);
  assert.equal(raw.version, 1);
  const list = await listDecisions(storage);
  assert.equal(list.decisions.length, 1);
  assert.equal(list.decisions[0].id, outcome.decision.id);
});

test("Shared: recordDecision validates author, content and limits", async () => {
  const storage = createStorage();
  assert.match((await recordDecision(storage, { decision: "x", author: "user", now: T0 })).error, /Autor inválido/);
  assert.match((await recordDecision(storage, { decision: "", author: "nash", now: T0 })).error, /Decisão vazia/);
  assert.match((await recordDecision(storage, { decision: "   ", author: "nash", now: T0 })).error, /Decisão vazia/);
  assert.match((await recordDecision(storage, { decision: "x".repeat(1001), author: "nash", now: T0 })).error, /acima do limite/);
  assert.match((await recordDecision(storage, { decision: "x", author: "nash", rationale: "y".repeat(2001), now: T0 })).error, /acima do limite/);
  assert.match((await recordDecision(storage, { decision: "x", author: "nash", missionId: "  ", now: T0 })).error, /missionId inválido/);
  const list = await listDecisions(storage);
  assert.equal(list.decisions.length, 0, "nenhuma decisão inválida foi gravada");
});

test("Shared: listDecisions filters by author and mission, newest first, capped", async () => {
  const storage = createStorage();
  await recordDecision(storage, { decision: "Decisão um", author: "nash", missionId: "m1", now: T0 });
  await recordDecision(storage, { decision: "Decisão dois", author: "fashionbat", missionId: "m1", now: T0 });
  await recordDecision(storage, { decision: "Decisão três", author: "nash", missionId: "m2", now: T0 });

  const all = await listDecisions(storage);
  assert.equal(all.decisions.length, 3);
  assert.equal(all.decisions[0].decision, "Decisão três", "a mais recente vem primeiro");

  const byAuthor = await listDecisions(storage, { author: "nash" });
  assert.equal(byAuthor.decisions.length, 2);
  assert.ok(byAuthor.decisions.every((item) => item.author === "nash"));

  const byMission = await listDecisions(storage, { missionId: "m1" });
  assert.equal(byMission.decisions.length, 2);

  const limited = await listDecisions(storage, { limit: 1 });
  assert.equal(limited.decisions.length, 1);

  const got = await getDecision(storage, all.decisions[1].id);
  assert.equal(got.decision, "Decisão dois");
  assert.equal(await getDecision(storage, "inexistente"), null);
});

test("Shared: decisions are capped at MAX_DECISIONS, oldest dropped", async () => {
  const storage = createStorage();
  for (let i = 0; i < MAX_DECISIONS + 5; i++) {
    await recordDecision(storage, { decision: `Decisão ${i}`, author: "nash", now: T0 });
  }
  const list = await listDecisions(storage, { limit: MAX_DECISIONS });
  assert.equal(list.decisions.length, MAX_DECISIONS);
  assert.equal(list.decisions[0].decision, `Decisão ${MAX_DECISIONS + 4}`);
  assert.equal(list.decisions.some((item) => item.decision === "Decisão 0"), false);
});

test("Shared: user prefs default to duo / pt-BR / notifications on", async () => {
  const storage = createStorage();
  const prefs = await getUserPrefs(storage);
  assert.deepEqual(prefs.prefs, { duoMode: "duo", language: "pt-BR", notificationsEnabled: true });
  assert.deepEqual(defaultUserPrefs(), { duoMode: "duo", language: "pt-BR", notificationsEnabled: true });
});

test("Shared: setUserPrefs merges partial updates and refuses unknown keys and values", async () => {
  const storage = createStorage();
  const updated = await setUserPrefs(storage, { duoMode: "fashionbat" });
  assert.equal(updated.error, undefined);
  assert.deepEqual(updated.prefs, { duoMode: "fashionbat", language: "pt-BR", notificationsEnabled: true });
  const raw = storage.raw(USER_PREFS_KEY);
  assert.equal(raw.prefs.duoMode, "fashionbat");
  assert.equal(raw.version, 1);

  const second = await setUserPrefs(storage, { language: "en", notificationsEnabled: false });
  assert.deepEqual(second.prefs, { duoMode: "fashionbat", language: "en", notificationsEnabled: false });

  assert.match((await setUserPrefs(storage, { duoMode: "trio" })).error, /Modo Duo inválido/);
  assert.match((await setUserPrefs(storage, { language: "fr" })).error, /Idioma inválido/);
  assert.match((await setUserPrefs(storage, { notificationsEnabled: "sim" })).error, /notificationsEnabled inválido/);
  assert.match((await setUserPrefs(storage, { corFavorita: "preto" })).error, /Preferência desconhecida/);
  assert.match((await setUserPrefs(storage, null)).error, /Preferências inválidas/);
  const kept = await getUserPrefs(storage);
  assert.deepEqual(kept.prefs, { duoMode: "fashionbat", language: "en", notificationsEnabled: false });
});

test("Shared: handleSharedRoute covers decisions and prefs", async () => {
  const storage = createStorage();
  const created = await handleSharedRoute(storage, {
    method: "POST", path: "/api/shared/decisions",
    body: { decision: "Priorizar o gerador", author: "nash", rationale: "É a prioridade operacional." },
    now: T0,
  });
  assert.equal(created.status, 201);
  const id = created.body.decision.id;

  const listed = await handleSharedRoute(storage, { method: "GET", path: "/api/shared/decisions", body: { author: "nash" }, now: T0 });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.decisions.length, 1);

  const got = await handleSharedRoute(storage, { method: "GET", path: "/api/shared/decisions/" + id, now: T0 });
  assert.equal(got.status, 200);
  assert.equal(got.body.decision.decision, "Priorizar o gerador");

  const missing = await handleSharedRoute(storage, { method: "GET", path: "/api/shared/decisions/inexistente", now: T0 });
  assert.equal(missing.status, 404);

  const bad = await handleSharedRoute(storage, {
    method: "POST", path: "/api/shared/decisions",
    body: { decision: "x", author: "user" },
    now: T0,
  });
  assert.equal(bad.status, 400);

  const prefsGet = await handleSharedRoute(storage, { method: "GET", path: "/api/shared/prefs", now: T0 });
  assert.equal(prefsGet.status, 200);
  assert.equal(prefsGet.body.prefs.duoMode, "duo");

  const prefsSet = await handleSharedRoute(storage, {
    method: "PUT", path: "/api/shared/prefs",
    body: { prefs: { duoMode: "nash" } },
    now: T0,
  });
  assert.equal(prefsSet.status, 200);
  assert.equal(prefsSet.body.prefs.duoMode, "nash");

  const prefsBad = await handleSharedRoute(storage, {
    method: "PATCH", path: "/api/shared/prefs",
    body: { prefs: { duoMode: "trio" } },
    now: T0,
  });
  assert.equal(prefsBad.status, 400);

  const unknown = await handleSharedRoute(storage, { method: "GET", path: "/api/shared/outra", now: T0 });
  assert.equal(unknown.status, 404);
  const badMethod = await handleSharedRoute(storage, { method: "DELETE", path: "/api/shared/prefs", now: T0 });
  assert.equal(badMethod.status, 405);
});
