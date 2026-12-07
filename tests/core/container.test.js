import test from "node:test";
import assert from "node:assert/strict";
import {
  createCoreContainer, replaceCoreProvider, CORE_SLOT_NAMES,
} from "../../src/core/index.js";
import { createFixedModelProvider } from "../../src/core/model-provider.js";
import { createInMemoryMemoryProvider } from "../../src/core/memory-provider.js";
import { createInMemoryStorageProvider } from "../../src/core/storage-provider.js";
import { createStubExecutor } from "../../src/core/execution-runtime.js";
import { createInMemoryTaskScheduler } from "../../src/core/task-scheduler.js";
import { createInMemoryObservability } from "../../src/core/observability.js";

test("container: builds all ten slots with working defaults", async () => {
  const container = createCoreContainer({ env: {} });
  assert.deepEqual([...CORE_SLOT_NAMES].sort(), [
    "agentAdapter", "executionRuntime", "memoryProvider", "modelProvider",
    "observability", "permissionManager", "resourceManager",
    "storageProvider", "taskScheduler", "toolRegistry",
  ].sort());
  assert.equal(container.version, 1);
  assert.equal(container.modelProvider.id, "openrouter");
  assert.equal(container.modelProvider.isConfigured(), false);
  assert.equal(container.agentAdapter.id, "nash");
  assert.equal(container.agentAdapter.persona, "NASH");
  assert.ok(container.toolRegistry.list().length > 20);
  assert.equal(container.permissionManager.classify("core.plan"), "read_only");
  assert.equal(container.resourceManager.plan().version, 1);
  assert.equal(container.observability.summary().total, 0);
  await container.memoryProvider.put("k", { v: 1 });
  assert.deepEqual(await container.memoryProvider.get("k"), { v: 1 });
  const job = await container.taskScheduler.schedule({ title: "T", input: "i" });
  assert.equal(job.status, "queued");
  const stored = await container.storageProvider.putText("x", { name: "x.txt", mimeType: "text/plain" });
  assert.equal((await container.storageProvider.readText(stored.id)).content, "x");
  const result = await container.executionRuntime.execute({ toolId: "core.plan", input: { command: "oi" } });
  assert.equal(result.status, "completed");
});

test("container: env with an R2 binding wires the R2 storage provider", async () => {
  const objects = new Map();
  const bucket = {
    put: async (key, value, options = {}) => {
      const body = value instanceof Uint8Array ? value : new TextEncoder().encode(String(value));
      objects.set(key, { body, size: body.byteLength, etag: '"e"', httpMetadata: options.httpMetadata || {}, customMetadata: options.customMetadata || {}, uploaded: new Date() });
      return { key, etag: '"e"' };
    },
    get: async (key) => objects.get(key) || null,
    list: async () => ({ objects: [...objects.keys()].map(key => ({ key })), truncated: false }),
    delete: async (key) => { objects.delete(key); },
  };
  const container = createCoreContainer({ env: { NASH_R2: bucket } });
  const created = await container.storageProvider.putText("r2", { name: "r2.txt", mimeType: "text/plain" });
  assert.equal((await container.storageProvider.readText(created.id)).content, "r2");
});

test("container: overrides replace any slot and are validated", async () => {
  const fixed = createFixedModelProvider({ text: "fixo", model: "fixed-1" });
  const container = createCoreContainer({ env: {}, overrides: { modelProvider: fixed } });
  assert.equal(container.modelProvider, fixed);
  const reply = await container.agentAdapter.generate({ messages: [{ role: "user", content: "oi" }] });
  assert.equal(reply.text, "fixo");
  assert.throws(
    () => createCoreContainer({ env: {}, overrides: { memoryProvider: { get() {} } } }),
    /métodos ausentes/,
  );
});

test("container: replaceCoreProvider swaps one slot and leaves the original untouched", async () => {
  const container = createCoreContainer({ env: {} });
  const stubRuntime = createStubExecutor(async () => ({ status: "completed", output: { stubbed: true } }));
  const swapped = replaceCoreProvider(container, "executionRuntime", stubRuntime);
  assert.equal(swapped.executionRuntime, stubRuntime);
  assert.notEqual(container.executionRuntime, stubRuntime);
  assert.equal(container.toolRegistry, swapped.toolRegistry);
  const result = await swapped.executionRuntime.execute({ toolId: "demo.x", input: {} });
  assert.deepEqual(result.output, { stubbed: true });
  assert.throws(() => replaceCoreProvider(container, "nope", stubRuntime), /slot desconhecido/);
  assert.throws(() => replaceCoreProvider(container, "memoryProvider", {}), /métodos ausentes/);
});

test("container: end-to-end swap — stub model, memory, storage, runtime all at once", async () => {
  const container = createCoreContainer({
    env: {},
    overrides: {
      modelProvider: createFixedModelProvider({ text: "eco", model: "fixed-1" }),
      memoryProvider: createInMemoryMemoryProvider(),
      storageProvider: createInMemoryStorageProvider(),
      taskScheduler: createInMemoryTaskScheduler(),
      observability: createInMemoryObservability(),
    },
  });
  const reply = await container.agentAdapter.generate({ messages: [{ role: "user", content: "oi" }] });
  assert.equal(reply.text, "eco");
  await container.memoryProvider.put("mission:1", { status: "done" });
  assert.deepEqual(await container.memoryProvider.get("mission:1"), { status: "done" });
  container.observability.event("test.done", { ok: true });
  assert.equal(container.observability.summary().total, 1);
});
