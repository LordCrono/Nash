import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";

// Contract test: the Durable Object instance is recreated while its storage
// object remains the same, matching Cloudflare's persistent-storage boundary.
// This is not a substitute for a deployed Cloudflare SQLite integration test.
function durableStorageHarness() {
  const records = new Map();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async transaction(callback) {
      const transaction = {
        get: async key => structuredClone(records.get(key)),
        put: async (key, value) => records.set(key, structuredClone(value)),
        delete: async key => records.delete(key),
      };
      return callback(transaction);
    },
  };
  return storage;
}

test("MEMORY survives Durable Object instance recreation through persistent storage", async () => {
  const storage = durableStorageHarness();
  const firstInstance = new NashMemory({ storage }, {});
  const saved = await firstInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "checkpoint-memory-survives-restart" }),
  }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).version, 1);

  // Simulate isolate/object instance recreation without recreating storage.
  const restartedInstance = new NashMemory({ storage }, {});
  const restored = await restartedInstance.fetch(new Request("https://nash.internal/memory"));
  assert.equal(restored.status, 200);
  assert.deepEqual(await restored.json(), await (async () => ({
    content: "checkpoint-memory-survives-restart",
    version: 1,
    updatedAt: (await storage.get("nash:owner-memory:v1")).updatedAt,
  }))());
});

test("MEMORY rejects stale writes after instance recreation", async () => {
  const storage = durableStorageHarness();
  const firstInstance = new NashMemory({ storage }, {});
  const saved = await firstInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "first-version" }),
  }));
  assert.equal(saved.status, 200);

  const restartedInstance = new NashMemory({ storage }, {});
  const staleWrite = await restartedInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "must-not-overwrite" }),
  }));
  assert.equal(staleWrite.status, 409);
  const current = await restartedInstance.fetch(new Request("https://nash.internal/memory"));
  assert.equal((await current.json()).content, "first-version");
});
