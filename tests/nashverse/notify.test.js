import test from "node:test";
import assert from "node:assert/strict";
import {
  createNotification,
  listNotifications,
  getPreferences,
  setPreferences,
  markNotificationRead,
  normalizeLegacyNotifications,
  handleNotifyRoute,
  NOTIFY_KEY,
  NOTIFY_PREFS_KEY,
  DEDUPE_WINDOW_MS,
  MAX_PER_CATEGORY_PER_HOUR,
} from "../../src/nashverse/notify.js";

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

const T0 = "2026-12-07T08:00:00.000Z";

test("Notify: author + category are stored on every notification", async () => {
  const storage = createStorage();
  const outcome = await createNotification(storage, {
    author: "fashionbat",
    category: "discoveries",
    title: "Três referências encontradas",
    message: "Encontrei três referências de estilo para o projeto.",
    now: T0,
  });
  assert.equal(outcome.delivered, true);
  assert.equal(outcome.notification.author, "fashionbat");
  assert.equal(outcome.notification.category, "discoveries");
  assert.equal(outcome.notification.read, false);
  assert.equal(outcome.notification.createdAt, T0);
  const list = await listNotifications(storage);
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].author, "fashionbat");
  assert.equal(list.items[0].category, "discoveries");
});

test("Notify: a disabled category is not delivered and nothing is stored", async () => {
  const storage = createStorage();
  const prefs = await setPreferences(storage, { discoveries: false });
  assert.equal(prefs.categories.discoveries, false);
  assert.equal(prefs.categories.missions, true);
  const outcome = await createNotification(storage, {
    author: "fashionbat",
    category: "discoveries",
    title: "Referência nova",
    message: "Mais uma referência.",
    now: T0,
  });
  assert.equal(outcome.delivered, false);
  assert.equal(outcome.reason, "category_disabled");
  assert.equal((await listNotifications(storage)).items.length, 0);

  /* Other categories keep flowing. */
  const ok = await createNotification(storage, {
    author: "nash",
    category: "missions",
    title: "Missão concluída",
    message: "Etapas com evidência.",
    now: T0,
  });
  assert.equal(ok.delivered, true);
  assert.equal((await listNotifications(storage)).items.length, 1);
});

test("Notify: identical notifications inside the window are deduped into one record", async () => {
  const storage = createStorage();
  const payload = { author: "nash", category: "updates", title: "Mesmo aviso", message: "Conteúdo idêntico." };
  const first = await createNotification(storage, { ...payload, now: T0 });
  assert.equal(first.delivered, true);
  const second = await createNotification(storage, { ...payload, now: "2026-12-07T08:30:00.000Z" });
  assert.equal(second.delivered, false);
  assert.equal(second.reason, "duplicate");
  assert.equal(second.existingId, first.notification.id);
  assert.equal(second.duplicates, 1);
  const list = await listNotifications(storage);
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].duplicates, 1);
  assert.equal(list.items[0].lastDuplicateAt, "2026-12-07T08:30:00.000Z");

  /* Same text, different category: a different notification, not a duplicate. */
  const other = await createNotification(storage, { ...payload, category: "alerts", now: "2026-12-07T08:31:00.000Z" });
  assert.equal(other.delivered, true);
  assert.equal((await listNotifications(storage)).items.length, 2);
});

test("Notify: the same notification after the dedupe window is delivered again", async () => {
  const storage = createStorage();
  const payload = { author: "duo", category: "updates", title: "Lembrete", message: "Revisão semanal." };
  assert.equal((await createNotification(storage, { ...payload, now: T0 })).delivered, true);
  const later = new Date(Date.parse(T0) + DEDUPE_WINDOW_MS + 1000).toISOString();
  assert.equal((await createNotification(storage, { ...payload, now: later })).delivered, true);
  assert.equal((await listNotifications(storage)).items.length, 2);
});

test("Notify: per-category hourly rate limit refuses the overflow", async () => {
  const storage = createStorage();
  for (let i = 0; i < MAX_PER_CATEGORY_PER_HOUR; i++) {
    const outcome = await createNotification(storage, {
      author: "nash",
      category: "alerts",
      title: `Alerta ${i}`,
      message: `Alerta distinto ${i}.`,
      now: T0,
    });
    assert.equal(outcome.delivered, true);
  }
  const overflow = await createNotification(storage, {
    author: "nash",
    category: "alerts",
    title: "Alerta extra",
    message: "Além do teto.",
    now: T0,
  });
  assert.equal(overflow.delivered, false);
  assert.equal(overflow.reason, "rate_limited");
  assert.equal((await listNotifications(storage)).items.length, MAX_PER_CATEGORY_PER_HOUR);
});

test("Notify: invalid authors, categories and empty fields are refused", async () => {
  const storage = createStorage();
  assert.equal((await createNotification(storage, { author: "bot", category: "updates", title: "t", message: "m", now: T0 })).delivered, false);
  assert.equal((await createNotification(storage, { author: "nash", category: "spam", title: "t", message: "m", now: T0 })).delivered, false);
  assert.equal((await createNotification(storage, { author: "nash", category: "updates", title: " ", message: "m", now: T0 })).delivered, false);
  assert.equal((await listNotifications(storage)).items.length, 0);
  assert.match((await setPreferences(storage, { spam: true })).error, /desconhecida/);
  assert.match((await setPreferences(storage, { updates: "yes" })).error, /true\/false/);
});

test("Notify: preferences default to all categories enabled", async () => {
  const storage = createStorage();
  const prefs = await getPreferences(storage);
  for (const value of Object.values(prefs)) assert.equal(value, true);
  assert.equal(Object.keys(prefs).length, 6);
});

test("Notify: mark-as-read persists and list filters work", async () => {
  const storage = createStorage();
  const a = await createNotification(storage, { author: "nash", category: "missions", title: "A", message: "a", now: T0 });
  await createNotification(storage, { author: "fashionbat", category: "discoveries", title: "B", message: "b", now: T0 });
  const read = await markNotificationRead(storage, a.notification.id);
  assert.equal(read.items.find((item) => item.id === a.notification.id).read, true);
  assert.equal((await listNotifications(storage, { unreadOnly: true })).items.length, 1);
  assert.equal((await listNotifications(storage, { category: "missions" })).items.length, 1);
  assert.match((await markNotificationRead(storage, "missing")).error, /não encontrada/);
});

test("Notify: legacy v1 records read back with retrocompatible author/category defaults", () => {
  const legacy = normalizeLegacyNotifications({
    items: [
      { id: "1", jobId: "j1", type: "task_completed", title: "Tarefa concluída", read: false },
      { id: "2", jobId: "j2", type: "task_failed", title: "Tarefa falhou", author: "fashionbat", category: "missions", read: true },
    ],
  });
  assert.equal(legacy[0].author, "nash");
  assert.equal(legacy[0].category, "updates");
  assert.equal(legacy[0].origin, "legacy-v1");
  assert.equal(legacy[1].author, "fashionbat");
  assert.equal(legacy[1].category, "missions");
  assert.deepEqual(normalizeLegacyNotifications(null), []);
});

test("Notify: route handler covers create/list/prefs/read and rejects unknown routes", async () => {
  const storage = createStorage();
  const created = await handleNotifyRoute(storage, {
    method: "POST",
    path: "/api/notify",
    body: { author: "nash", category: "projects", title: "Projeto atualizado", message: "Novo marco." },
    now: T0,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.notification.category, "projects");

  const listed = await handleNotifyRoute(storage, { method: "GET", path: "/api/notify", body: {} });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.items.length, 1);

  const prefsSet = await handleNotifyRoute(storage, { method: "PUT", path: "/api/notify/prefs", body: { categories: { projects: false } } });
  assert.equal(prefsSet.status, 200);
  assert.equal(prefsSet.body.categories.projects, false);

  const blocked = await handleNotifyRoute(storage, {
    method: "POST",
    path: "/api/notify",
    body: { author: "nash", category: "projects", title: "Outro", message: "Bloqueado pela preferência." },
    now: T0,
  });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.reason, "category_disabled");

  const prefsGet = await handleNotifyRoute(storage, { method: "GET", path: "/api/notify/prefs" });
  assert.equal(prefsGet.body.categories.projects, false);

  const unknown = await handleNotifyRoute(storage, { method: "GET", path: "/api/notify/nope" });
  assert.equal(unknown.status, 404);
  const badMethod = await handleNotifyRoute(storage, { method: "DELETE", path: "/api/notify" });
  assert.equal(badMethod.status, 405);
});

test("Notify: only new keys are written — the v1 notifications key is never touched", async () => {
  const storage = createStorage();
  await createNotification(storage, { author: "nash", category: "updates", title: "T", message: "M", now: T0 });
  await setPreferences(storage, { updates: false });
  assert.deepEqual(storage.keys().sort(), [NOTIFY_KEY, NOTIFY_PREFS_KEY].sort());
  assert.equal(storage.raw("nash:notifications:v1"), undefined);
});
