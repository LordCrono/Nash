import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../../src/memory.js";
import { createCoreContainer } from "../../src/core/index.js";
import { createDurableObjectObservability } from "../../src/core/observability.js";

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
    get instance() { return instance; },
  };
}

test("durable observability: events survive DO recreation, redact nested secrets and summarize", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const container = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.equal(container.observability.durable, true);

  await container.observability.event("mission.created", {
    missionId: "mission-1",
    nested: { apiKey: "should-not-persist", note: "ok" },
  });
  await container.observability.error("mission.failed", new Error("password: hunter2hunter2"), {
    missionId: "mission-1",
  });

  durable.recreate();
  const restarted = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  const events = await restarted.observability.getEvents();
  assert.equal(events.length, 2);
  assert.equal(events[0].fields.nested.apiKey, "[redacted]");
  assert.equal(events[0].fields.nested.note, "ok");
  assert.equal(events[1].fields.error, "[redacted]");
  assert.deepEqual(await restarted.observability.summary(), {
    total: 2,
    byLevel: { info: 1, error: 1 },
    byName: { "mission.created": 1, "mission.failed": 1 },
    oldestTs: events[0].ts,
    newestTs: events[1].ts,
  });
  assert.equal(JSON.stringify([...storage.records.values()]).includes("hunter2"), false);
});

test("durable observability: retention, clear and validated backup inclusion", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const observability = createDurableObjectObservability({
    memoryBinding: durable.binding,
    maxEvents: 3,
  });

  for (const name of ["a", "b", "c", "d"]) await observability.event(name);
  assert.deepEqual((await observability.getEvents()).map(event => event.name), ["b", "c", "d"]);

  const exported = await durable.instance.fetch(new Request("https://nash.internal/backup"));
  const backup = await exported.json();
  assert.ok(backup.records.some(record => record.key === "nash:core-observability:v1"));

  const restoredStorage = durableStorageHarness();
  const restored = durableBinding(restoredStorage);
  const restore = await restored.instance.fetch(new Request("https://nash.internal/backup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(backup),
  }));
  assert.equal(restore.status, 200);
  const restoredObservability = createDurableObjectObservability({ memoryBinding: restored.binding });
  assert.deepEqual(
    (await restoredObservability.getEvents()).map(event => event.name),
    ["b", "c", "d"],
  );

  await restoredObservability.clear();
  assert.deepEqual(await restoredObservability.getEvents(), []);
  assert.equal((await restoredObservability.summary()).total, 0);
});

test("durable observability: concurrent appends are serialized by the DO transaction", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const observability = createDurableObjectObservability({ memoryBinding: durable.binding });

  await Promise.all([
    observability.event("parallel.a"),
    observability.event("parallel.b"),
    observability.event("parallel.c"),
  ]);
  assert.deepEqual(
    (await observability.getEvents()).map(event => event.name).sort(),
    ["parallel.a", "parallel.b", "parallel.c"],
  );
});
