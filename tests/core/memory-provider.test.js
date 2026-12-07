import test from "node:test";
import assert from "node:assert/strict";
import {
  createInMemoryMemoryProvider, createKvMemoryProvider,
  assertMemoryProvider, MEMORY_PROVIDER_CONTRACT,
} from "../../src/core/memory-provider.js";

test("memory-provider: in-memory round trip with JSON cloning", async () => {
  const provider = createInMemoryMemoryProvider();
  assert.equal(provider.contract, MEMORY_PROVIDER_CONTRACT);
  assert.equal(await provider.get("missing"), null);
  const value = { a: 1, nested: { b: [1, 2] } };
  await provider.put("k1", value);
  value.nested.b.push(3);
  const read = await provider.get("k1");
  assert.deepEqual(read, { a: 1, nested: { b: [1, 2] } });
  read.nested.b.push(99);
  assert.deepEqual(await provider.get("k1"), { a: 1, nested: { b: [1, 2] } });
  assert.equal(await provider.delete("k1"), true);
  assert.equal(await provider.delete("k1"), false);
  assert.equal(await provider.get("k1"), null);
});

test("memory-provider: list filters by prefix in insertion order", async () => {
  const provider = createInMemoryMemoryProvider();
  await provider.put("notes:a", 1);
  await provider.put("notes:b", 2);
  await provider.put("jobs:a", 3);
  assert.deepEqual(await provider.list("notes:"), ["notes:a", "notes:b"]);
  assert.deepEqual(await provider.list(), ["notes:a", "notes:b", "jobs:a"]);
  assert.deepEqual(await provider.list("zzz"), []);
});

test("memory-provider: invalid keys and values throw", async () => {
  const provider = createInMemoryMemoryProvider();
  await assert.rejects(() => provider.put("", 1), /chave inválida/);
  await assert.rejects(() => provider.put("k", undefined), /undefined não pode ser armazenado/);
  await assert.rejects(() => provider.get(42), /chave inválida/);
});

test("memory-provider: KV adapter stores JSON text in a KV-like namespace", async () => {
  const raw = new Map();
  const namespace = {
    get: async (key) => (raw.has(key) ? raw.get(key) : null),
    put: async (key, value) => { raw.set(key, value); },
    delete: async (key) => { raw.delete(key); },
    list: async ({ prefix }) => ({ keys: [...raw.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }),
  };
  const provider = createKvMemoryProvider(namespace);
  await provider.put("cfg:theme", { dark: true });
  assert.equal(raw.get("cfg:theme"), JSON.stringify({ dark: true }));
  assert.deepEqual(await provider.get("cfg:theme"), { dark: true });
  assert.deepEqual(await provider.list("cfg:"), ["cfg:theme"]);
  assert.equal(await provider.delete("cfg:theme"), true);
  assert.equal(await provider.get("cfg:theme"), null);
});

test("memory-provider: KV adapter rejects a namespace missing methods", () => {
  assert.throws(() => createKvMemoryProvider({ get() {}, put() {} }), /namespace KV inválido/);
});

test("memory-provider: replaceability — a stub satisfies the contract", async () => {
  const store = new Map();
  const stub = {
    get: async (k) => (store.has(k) ? store.get(k) : null),
    put: async (k, v) => { store.set(k, v); },
    delete: async (k) => store.delete(k),
    list: async (p = "") => [...store.keys()].filter(k => k.startsWith(p)),
  };
  assert.equal(assertMemoryProvider(stub), true);
  await stub.put("x", 5);
  assert.equal(await stub.get("x"), 5);
  assert.throws(() => assertMemoryProvider({ get() {}, put() {} }), /métodos ausentes: delete, list/);
});
