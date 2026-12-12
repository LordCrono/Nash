/* NASH90s F4 — Contract 4: Memory Provider.
 *
 * A Memory Provider is a simple async key/value store for durable NASH
 * state (notes, checkpoints, queues). All methods are async because the
 * production backends (Durable Object storage, KV) are async; an in-memory
 * provider is just the same contract with no I/O.
 *
 * Contract (MEMORY_PROVIDER_CONTRACT):
 *   get(key) -> Promise<value | null> — value is JSON-cloned on the way
 *     out; missing keys return null, never throw.
 *   put(key, value) -> Promise<void> — value must be JSON-serializable.
 *   delete(key) -> Promise<boolean> — true when a key existed.
 *   list(prefix = "") -> Promise<string[]> — keys starting with prefix,
 *     in insertion order.
 *   Keys are non-empty strings, at most 512 chars.
 *
 * Providers:
 *   createInMemoryMemoryProvider() — Map-backed, working, no I/O.
 *   createKvMemoryProvider(namespace) — adapts any Cloudflare KV-like
 *     binding ({ get, put, delete, list }) storing values as JSON text.
 *   createDurableObjectMemoryProvider({ memoryBinding }) — production
 *     adapter over NashMemory's internal /core-memory route. Keys are
 *     namespaced inside the DO and cannot overwrite owner memory, jobs,
 *     notes, tokens or any other NashMemory record.
 */

import { assertContract } from "./contracts.js";

export const MEMORY_PROVIDER_CONTRACT = "nash-memory-provider";
export const MEMORY_PROVIDER_VERSION = 1;
export const MEMORY_PROVIDER_METHODS = Object.freeze(["get", "put", "delete", "list"]);

export function assertMemoryProvider(provider) {
  assertContract(provider, MEMORY_PROVIDER_METHODS, MEMORY_PROVIDER_CONTRACT);
  return true;
}

function validateKey(key) {
  if (typeof key !== "string" || !key.trim() || key.length > 512) {
    throw new TypeError("Memory Provider: chave inválida — esperado string não vazia de até 512 caracteres.");
  }
  return key;
}

function cloneJson(value) {
  if (value === undefined) throw new TypeError("Memory Provider: valor undefined não pode ser armazenado.");
  return JSON.parse(JSON.stringify(value));
}

export function createInMemoryMemoryProvider() {
  const store = new Map();
  const provider = {
    contract: MEMORY_PROVIDER_CONTRACT,
    version: MEMORY_PROVIDER_VERSION,
    async get(key) {
      validateKey(key);
      return store.has(key) ? cloneJson(store.get(key)) : null;
    },
    async put(key, value) {
      validateKey(key);
      store.set(key, cloneJson(value));
    },
    async delete(key) {
      validateKey(key);
      return store.delete(key);
    },
    async list(prefix = "") {
      if (typeof prefix !== "string") throw new TypeError("Memory Provider: prefix inválido.");
      return [...store.keys()].filter(key => key.startsWith(prefix));
    },
  };
  assertMemoryProvider(provider);
  return provider;
}

export function createKvMemoryProvider(namespace) {
  if (!namespace || typeof namespace.get !== "function" || typeof namespace.put !== "function" ||
      typeof namespace.delete !== "function" || typeof namespace.list !== "function") {
    throw new TypeError("Memory Provider: namespace KV inválido — esperado { get, put, delete, list }.");
  }
  const provider = {
    contract: MEMORY_PROVIDER_CONTRACT,
    version: MEMORY_PROVIDER_VERSION,
    async get(key) {
      validateKey(key);
      const raw = await namespace.get(key, "text");
      if (raw === null || raw === undefined) return null;
      return JSON.parse(raw);
    },
    async put(key, value) {
      validateKey(key);
      await namespace.put(key, JSON.stringify(cloneJson(value)));
    },
    async delete(key) {
      validateKey(key);
      const existed = (await namespace.get(key, "text")) !== null;
      await namespace.delete(key);
      return existed;
    },
    async list(prefix = "") {
      if (typeof prefix !== "string") throw new TypeError("Memory Provider: prefix inválido.");
      const page = await namespace.list({ prefix });
      return (page?.keys || []).map(entry => entry.name);
    },
  };
  assertMemoryProvider(provider);
  return provider;
}


const CORE_MEMORY_URL = "https://nash-memory.internal/core-memory";

/**
 * Durable CORE memory backed by NashMemory. This is deliberately a small,
 * bounded key/value surface for CORE context/checkpoints — not a second
 * general database and not a place for credentials (the DO rejects values
 * that look like secrets).
 */
export function createDurableObjectMemoryProvider({ memoryBinding, memoryStub } = {}) {
  if (!memoryStub && !(memoryBinding && typeof memoryBinding.idFromName === "function" &&
      typeof memoryBinding.get === "function")) {
    throw new TypeError("Memory Provider durável exige o binding NASH_MEMORY ou um stub do Durable Object.");
  }

  function resolveStub() {
    const stub = memoryStub || memoryBinding.get(memoryBinding.idFromName("nash-owner-memory"));
    if (!stub || typeof stub.fetch !== "function") {
      throw new Error("Memory Provider durável: stub do Durable Object indisponível.");
    }
    return stub;
  }

  async function request(path, init) {
    const response = await resolveStub().fetch(CORE_MEMORY_URL + path, init);
    const record = await response.json().catch(() => null);
    if (!response.ok || !record || typeof record !== "object") {
      throw new Error(record?.error || "Memory Provider durável: memória persistente indisponível.");
    }
    return record;
  }

  const provider = {
    contract: MEMORY_PROVIDER_CONTRACT,
    version: MEMORY_PROVIDER_VERSION,
    durable: true,
    async get(key) {
      validateKey(key);
      const record = await request("?key=" + encodeURIComponent(key));
      return record.value === null || record.value === undefined ? null : cloneJson(record.value);
    },
    async put(key, value) {
      validateKey(key);
      await request("", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, value: cloneJson(value) }),
      });
    },
    async delete(key) {
      validateKey(key);
      const record = await request("", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      });
      return record.deleted === true;
    },
    async list(prefix = "") {
      if (typeof prefix !== "string" || prefix.length > 512) {
        throw new TypeError("Memory Provider: prefix inválido.");
      }
      const record = await request("?prefix=" + encodeURIComponent(prefix));
      return Array.isArray(record.keys) ? [...record.keys] : [];
    },
  };
  assertMemoryProvider(provider);
  return provider;
}
