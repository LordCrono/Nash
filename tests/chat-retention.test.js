import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";

function createMemory() {
  const data = new Map();
  let queue = Promise.resolve();
  const storage = {
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, structuredClone(value)); },
    async delete(key) { data.delete(key); },
    async list(options = {}) {
      return new Map([...data.entries()]
        .filter(([key]) => !options.prefix || key.startsWith(options.prefix))
        .map(([key, value]) => [key, structuredClone(value)]));
    },
    async setAlarm() {},
    async transaction(callback) {
      const previous = queue;
      let release;
      queue = new Promise(resolve => { release = resolve; });
      await previous;
      try {
        return await callback({
          get: async key => data.get(key),
          put: async (key, value) => data.set(key, structuredClone(value)),
          delete: async key => data.delete(key),
          list: async options => new Map([...data.entries()]
            .filter(([key]) => !options?.prefix || key.startsWith(options.prefix))
            .map(([key, value]) => [key, structuredClone(value)])),
        });
      } finally { release(); }
    },
  };
  const memory = new NashMemory({ storage }, {});
  return { memory, seed(key, value) { data.set(key, structuredClone(value)); }, read(key) { return data.get(key); } };
}

const makeId = index => index.toString(16).padStart(8, "0") + "-1111-4111-8111-111111111111";
const makeChat = (id, index, timestamp = Date.now()) => ({
  id, title: "Chat " + index, updatedAt: new Date(timestamp + index).toISOString(),
  messages: [{ role: "user", content: "Mensagem " + index }],
});

test("chat index repair enforces 60-record retention and preserves malformed records", async () => {
  const { memory, seed, read } = createMemory();
  const prefix = "nash:chat:v1:";
  const ids = Array.from({ length: 61 }, (_, index) => makeId(index + 1));
  for (let index = 0; index < ids.length; index += 1) seed(prefix + ids[index], makeChat(ids[index], index, Date.parse("2026-11-01T00:00:00.000Z")));
  const malformedId = "ffffffff-1111-4111-8111-111111111111";
  seed(prefix + malformedId, { id: malformedId, title: "", messages: "invalid" });
  const response = await memory.fetch(new Request("https://nash-memory.internal/chats"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.chats.length, 60);
  assert.equal(payload.chats[0].id, ids[60]);
  assert.equal(read(prefix + ids[0]), undefined);
  assert.ok(read(prefix + ids[1]));
  assert.ok(read(prefix + malformedId), "malformed records are ignored, not deleted");
});

test("chat listing reconstructs an obsolete index from valid orphan records", async () => {
  const { memory, seed } = createMemory();
  const id = "55555555-5555-4555-8555-555555555555";
  const updatedAt = "2026-11-05T12:30:00.000Z";
  seed("nash:chat:v1:" + id, {
    id, title: "Conversa recuperada", updatedAt,
    messages: [{ role: "user", content: "Registro órfão recuperado" }],
  });
  seed("nash:chats:index:v1", {
    chats: [{ id: "66666666-6666-4666-8666-666666666666", title: "Chat inexistente", updatedAt, messageCount: 1 }],
    updatedAt: "2026-11-05T12:00:00.000Z",
  });
  const listed = await (await memory.fetch(new Request("https://nash-memory.internal/chats"))).json();
  assert.equal(listed.chats.length, 1);
  assert.equal(listed.chats[0].id, id);
  assert.equal(listed.chats[0].title, "Conversa recuperada");
  const restored = await memory.fetch(new Request("https://nash-memory.internal/chats/" + id));
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).messages[0].content, "Registro órfão recuperado");
});

test("concurrent chat writes keep index and retained records consistent", async () => {
  const { memory } = createMemory();
  const ids = Array.from({ length: 61 }, (_, index) => makeId(index + 1));
  const writes = await Promise.all(ids.map((id, index) => memory.fetch(new Request("https://nash-memory.internal/chats/" + id, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, title: "Chat " + index, messages: [{ role: "user", content: "Mensagem " + index }] }),
  }))));
  assert.ok(writes.every(response => response.status === 200));
  const listed = await (await memory.fetch(new Request("https://nash-memory.internal/chats"))).json();
  assert.equal(listed.chats.length, 60);
  const retained = new Set(listed.chats.map(item => item.id));
  assert.equal(retained.size, 60);
  for (const id of ids) {
    const response = await memory.fetch(new Request("https://nash-memory.internal/chats/" + id));
    assert.equal(response.status === 200, retained.has(id), "index and stored chat must agree for " + id);
  }
  const deleteId = listed.chats[0].id;
  const deleted = await memory.fetch(new Request("https://nash-memory.internal/chats/" + deleteId, { method: "DELETE" }));
  assert.equal(deleted.status, 200);
  const afterDelete = await (await memory.fetch(new Request("https://nash-memory.internal/chats"))).json();
  assert.ok(!afterDelete.chats.some(item => item.id === deleteId));
  assert.equal((await memory.fetch(new Request("https://nash-memory.internal/chats/" + deleteId))).status, 404);
});
