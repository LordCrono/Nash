import test from "node:test";
import assert from "node:assert/strict";
import { getHubState, handleHubRoute, DEFAULT_HUB_MODULES, HUB_PATH } from "../../src/nashverse/hub.js";
import { createNotification } from "../../src/nashverse/notify.js";
import { createPost } from "../../src/nashverse/social.js";
import { recordDecision } from "../../src/nashverse/shared.js";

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

test("Hub: agrega os seis módulos em uma única chamada", async () => {
  const storage = createStorage();
  await createNotification(storage, { author: "nash", category: "updates", title: "Oi", message: "Teste", now: T0 });
  await createPost(storage, { author: "nash", content: "Post do hub", originMissionId: "m1", now: T0 });
  await recordDecision(storage, { decision: "Usar o hub", author: "nash", now: T0 });
  const state = await getHubState(storage, { now: T0 });
  assert.deepEqual(Object.keys(state).sort(), ["agents", "decisions", "lifeRoom", "notifications", "posts", "prefs"]);
  assert.equal(state.agents.agents.length, 2);
  assert.deepEqual(state.agents.agents.map((agent) => agent.id), ["nash", "fashionbat"]);
  assert.equal(state.notifications.items.length, 1);
  assert.equal(state.notifications.items[0].title, "Oi");
  assert.equal(state.posts.length, 1);
  assert.equal(state.posts[0].content, "Post do hub");
  assert.deepEqual(Object.keys(state.lifeRoom.npcs).sort(), ["fashionbat", "nash"]);
  assert.equal(state.lifeRoom.recentEvents.length, 0);
  assert.equal(state.decisions.decisions.length, 1);
  assert.equal(state.decisions.decisions[0].decision, "Usar o hub");
  assert.equal(typeof state.prefs.prefs, "object");
});

test("Hub: não persiste nada próprio (sem chave de hub no storage)", async () => {
  const storage = createStorage();
  await getHubState(storage, { now: T0 });
  assert.ok(storage.keys().every((key) => !key.includes("hub")), `chaves: ${storage.keys().join(", ")}`);
  assert.ok(storage.keys().some((key) => key.startsWith("nash:agents:")), "o seed do registry continua sendo do módulo");
});

test("Hub: troca por stub — notify vazio devolve notifications vazias sem erro", async () => {
  const storage = createStorage();
  const modules = {
    ...DEFAULT_HUB_MODULES,
    notify: async () => ({ items: [], version: 0, updatedAt: null }),
  };
  const state = await getHubState(storage, { now: T0, modules });
  assert.deepEqual(state.notifications.items, []);
  assert.equal(state.agents.agents.length, 2);
});

test("Hub: troca por stub — social stub devolve os posts do stub", async () => {
  const storage = createStorage();
  const stubPosts = [{ id: "stub-1", author: "nash", content: "Do stub" }];
  const modules = { ...DEFAULT_HUB_MODULES, social: async () => stubPosts };
  const state = await getHubState(storage, { now: T0, modules });
  assert.deepEqual(state.posts, stubPosts);
});

test("Hub: submódulo que lança propaga o erro com o nome do submódulo", async () => {
  const storage = createStorage();
  const modules = {
    ...DEFAULT_HUB_MODULES,
    registry: async () => { throw new Error("banco fora"); },
  };
  await assert.rejects(() => getHubState(storage, { now: T0, modules }), /Hub: falha em registry: banco fora/);
});

test("Hub: submódulo ausente é rejeitado com o nome dele", async () => {
  const storage = createStorage();
  const modules = { ...DEFAULT_HUB_MODULES, life: undefined };
  await assert.rejects(() => getHubState(storage, { now: T0, modules }), /Hub: submódulo ausente: life/);
});

test("Hub: handleHubRoute só aceita GET /api/hub", async () => {
  const storage = createStorage();
  const get = await handleHubRoute(storage, { method: "GET", path: "/api/hub", now: T0 });
  assert.equal(get.status, 200);
  assert.equal(get.body.agents.agents.length, 2);
  const post = await handleHubRoute(storage, { method: "POST", path: "/api/hub", now: T0 });
  assert.equal(post.status, 405);
  const other = await handleHubRoute(storage, { method: "GET", path: "/api/hub/extra", now: T0 });
  assert.equal(other.status, 404);
  assert.equal(HUB_PATH, "/api/hub");
});
