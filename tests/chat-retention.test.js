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
  return {
    memory,
    seed(key, value) { data.set(key, structuredClone(value)); },
    read(key) { return data.get(key); },
  };
}

test("chat index repair enforces 60-record retention without deleting malformed records", async () => {
  const { memory, seed, read } = createMemory();
  const prefix = "nash:chat:v1:";
  const baseTime = Date.parse("2026-11-01T00:00:00.000Z");
  const ids = Array.from({ length: 61 }, (_, index) =>
    (index + 1).toString(16).padStart(8, "0") + "-1111-4111-8111-111111111111");

  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    seed(prefix + id, {
      id,
      title: "Chat " + index,
      updatedAt: new Date(baseTime + index * 1000).toISOString(),
      messages: [{ role: "user", content: "Mensagem " + index }],
    });
  }
  const malformedId = "ffffffff-1111-4111-8111-111111111111";
  seed(prefix + malformedId, { id: malformedId, title: "", messages: "invalid" });

  const response = await memory.fetch(new Request("https://nash-memory.internal/chats"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.chats.length, 60);
  assert.equal(payload.chats[0].id, ids[60]);
  assert.equal(read(prefix + ids[0]), undefined, "oldest valid record must be pruned");
  assert.ok(read(prefix + ids[1]), "newest 60 valid records must remain");
  assert.ok(read(prefix + malformedId), "malformed records are ignored, not deleted");
  const oldest = await memory.fetch(new Request("https://nash-memory.internal/chats/" + ids[0]));
  assert.equal(oldest.status, 404);
});
