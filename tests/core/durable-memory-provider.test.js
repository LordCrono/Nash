import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../../src/memory.js";
import { createDurableObjectMemoryProvider } from "../../src/core/memory-provider.js";
import { createCoreContainer } from "../../src/core/index.js";

function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  return {
    records,
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async setAlarm() {},
    async deleteAlarm() {},
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const transaction = {
          get: async key => structuredClone(records.get(key)),
          put: async (key, value) => records.set(key, structuredClone(value)),
          delete: async key => records.delete(key),
          list: async () => new Map([...records].map(([key, value]) => [key, structuredClone(value)])),
        };
        return callback(transaction);
      });
      transactionTail = run.catch(() => {});
      return run;
    },
  };
}

function durableBinding(storage) {
  let instance = new NashMemory({ storage }, {});
  return {
    binding: {
      idFromName: () => "nash-owner-memory",
      get: () => ({ fetch: (input, init) => instance.fetch(new Request(input, init)) }),
    },
    recreate() { instance = new NashMemory({ storage }, {}); },
  };
}

test("durable memory: CORE container persists context across DO recreation", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const container = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.equal(container.memoryProvider.durable, true);

  await container.memoryProvider.put("mission:core-1", {
    objective: "integrar CORE",
    checkpoint: { stage: "scheduler", status: "completed" },
  });
  await container.memoryProvider.put("mission:core-2", { objective: "memória" });
  await container.memoryProvider.put("preference:language", "pt-BR");

  durable.recreate();
  const restarted = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.deepEqual(await restarted.memoryProvider.get("mission:core-1"), {
    objective: "integrar CORE",
    checkpoint: { stage: "scheduler", status: "completed" },
  });
  assert.deepEqual(await restarted.memoryProvider.list("mission:"), ["mission:core-1", "mission:core-2"]);
  assert.equal(await restarted.memoryProvider.get("missing"), null);
  assert.equal(await restarted.memoryProvider.delete("mission:core-2"), true);
  assert.equal(await restarted.memoryProvider.delete("mission:core-2"), false);
});

test("durable memory: CORE keys are namespaced and cannot overwrite NashMemory records", async () => {
  const storage = durableStorageHarness();
  await storage.put("nash:owner-memory:v1", { content: "owner", version: 7 });
  await storage.put("nash:durable-jobs:v1", { jobs: [], version: 3 });
  const durable = durableBinding(storage);
  const provider = createDurableObjectMemoryProvider({ memoryBinding: durable.binding });

  await provider.put("nash:owner-memory:v1", { content: "core-only" });
  await provider.put("nash:durable-jobs:v1", { jobs: ["core-only"] });

  assert.deepEqual(await storage.get("nash:owner-memory:v1"), { content: "owner", version: 7 });
  assert.deepEqual(await storage.get("nash:durable-jobs:v1"), { jobs: [], version: 3 });
  assert.deepEqual(await provider.get("nash:owner-memory:v1"), { content: "core-only" });
  assert.ok(storage.records.has("nash:core-memory:v1"));
});

test("durable memory: secrets and oversized values are rejected without mutation", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const provider = createDurableObjectMemoryProvider({ memoryBinding: durable.binding });

  await provider.put("safe", { status: "ok" });
  await assert.rejects(
    () => provider.put("unsafe", { note: "api_key=sk-1234567890abcdefghijklmnopqrstuv" }),
    /não aceita credenciais/,
  );
  await assert.rejects(
    () => provider.put("large", { text: "x".repeat(40_000) }),
    /acima do limite/,
  );
  assert.deepEqual(await provider.list(), ["safe"]);
  assert.deepEqual(await provider.get("safe"), { status: "ok" });
});

test("durable memory: concurrent writes are serialized by the DO transaction", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const provider = createDurableObjectMemoryProvider({ memoryBinding: durable.binding });

  await Promise.all([
    provider.put("parallel:a", 1),
    provider.put("parallel:b", 2),
    provider.put("parallel:c", 3),
  ]);
  assert.deepEqual(await provider.list("parallel:"), ["parallel:a", "parallel:b", "parallel:c"]);
  assert.equal(await provider.get("parallel:b"), 2);
});
