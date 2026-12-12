/* NASH90s F4 — Contract 9: Observability.
 *
 * Observability records what happened — events and errors — with timestamps
 * and without secrets. The existing code logs ad-hoc via console.warn/error
 * in src/index.js; this contract gives those log points one replaceable
 * shape. Nothing here sends data anywhere: providers only record locally
 * (memory) or to the console. Secret redaction reuses the same patterns the
 * command channel already uses (src/command-channel.js).
 *
 * Contract (OBSERVABILITY_CONTRACT):
 *   event(name, fields = {}) -> recorded event { ts, level: "info", name, fields }
 *   error(name, err, fields = {}) -> recorded event { ts, level: "error",
 *     name, fields: { ..., error: "<message, truncated, redacted>" } }
 *   getEvents(filter = {}) -> event[] — filter by { level, name, since }.
 *   summary() -> { total, byLevel, byName, oldestTs, newestTs }
 *   clear() -> void
 *   Providers may return Promises for these methods; callers that need the
 *   durable result must await them. The Durable Object provider persists a
 *   bounded, redacted CORE event trail in NashMemory, separate from the
 *   tool-run execution/checkpoint records it must not evict.
 *   Field keys matching /secret|password|token|api[_-]?key|credential|authorization/i
 *   are stored as "[redacted]"; long token-like values are redacted too.
 */

import { assertContract } from "./contracts.js";
import { containsLikelySecret } from "../command-channel.js";

export const OBSERVABILITY_CONTRACT = "nash-observability";
export const OBSERVABILITY_VERSION = 1;
export const OBSERVABILITY_METHODS = Object.freeze(["event", "error", "getEvents", "summary", "clear"]);

export function assertObservability(observability) {
  assertContract(observability, OBSERVABILITY_METHODS, OBSERVABILITY_CONTRACT);
  return true;
}

const SENSITIVE_FIELD_KEY = /(?:secret|password|passwd|credential|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization|private[_-]?key)/i;

function redactValue(value, depth = 0) {
  if (typeof value === "string") {
    if (containsLikelySecret(value)) return "[redacted]";
    return value.length > 400 ? value.slice(0, 400) + "…[truncated]" : value;
  }
  if (Array.isArray(value)) {
    if (depth >= 4) return "[truncated]";
    return value.slice(0, 32).map(item => redactValue(item, depth + 1));
  }
  if (value && typeof value === "object") {
    if (depth >= 4) return "[truncated]";
    const redacted = {};
    for (const [key, item] of Object.entries(value).slice(0, 64)) {
      redacted[key] = SENSITIVE_FIELD_KEY.test(key) ? "[redacted]" : redactValue(item, depth + 1);
    }
    return redacted;
  }
  return value;
}

export function redactObservabilityFields(fields = {}) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return {};
  return redactValue(fields);
}

function summarize(events) {
  const byLevel = {};
  const byName = {};
  for (const item of events) {
    byLevel[item.level] = (byLevel[item.level] || 0) + 1;
    byName[item.name] = (byName[item.name] || 0) + 1;
  }
  return {
    total: events.length,
    byLevel,
    byName,
    oldestTs: events[0]?.ts || null,
    newestTs: events.at(-1)?.ts || null,
  };
}

/** In-memory provider: keeps the last maxEvents records, oldest dropped. */
export function createInMemoryObservability({ maxEvents = 500 } = {}) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1) {
    throw new TypeError("Observability: maxEvents inválido — esperado inteiro positivo.");
  }
  let events = [];
  const record = (level, name, fields) => {
    if (typeof name !== "string" || !name.trim()) throw new TypeError("Observability: name inválido.");
    const entry = { ts: new Date().toISOString(), level, name, fields: redactObservabilityFields(fields) };
    events.push(entry);
    if (events.length > maxEvents) events = events.slice(-maxEvents);
    return { ...entry, fields: { ...entry.fields } };
  };
  const observability = {
    contract: OBSERVABILITY_CONTRACT,
    version: OBSERVABILITY_VERSION,
    event(name, fields = {}) {
      return record("info", name, fields);
    },
    error(name, err, fields = {}) {
      const message = String(err?.message || err || "erro desconhecido").slice(0, 400);
      return record("error", name, { ...fields, error: containsLikelySecret(message) ? "[redacted]" : message });
    },
    getEvents({ level, name, since } = {}) {
      return events
        .filter(item => (level === undefined || item.level === level) &&
          (name === undefined || item.name === name) &&
          (since === undefined || item.ts >= since))
        .map(item => ({ ...item, fields: { ...item.fields } }));
    },
    summary() {
      return summarize(events);
    },
    clear() {
      events = [];
    },
  };
  assertObservability(observability);
  return observability;
}

/** Console provider: mirrors the existing console.warn/error logging in
 *  src/index.js, while still counting events for summary(). */
export function createConsoleObservability({ logger = console } = {}) {
  let events = [];
  const observability = {
    contract: OBSERVABILITY_CONTRACT,
    version: OBSERVABILITY_VERSION,
    event(name, fields = {}) {
      const entry = { ts: new Date().toISOString(), level: "info", name, fields: redactObservabilityFields(fields) };
      events.push(entry);
      logger.log("NASH event:", name, entry.fields);
      return { ...entry, fields: { ...entry.fields } };
    },
    error(name, err, fields = {}) {
      const message = String(err?.message || err || "erro desconhecido").slice(0, 400);
      const entry = { ts: new Date().toISOString(), level: "error", name, fields: redactObservabilityFields({ ...fields, error: message }) };
      events.push(entry);
      logger.error("NASH error:", name, entry.fields);
      return { ...entry, fields: { ...entry.fields } };
    },
    getEvents({ level, name, since } = {}) {
      return events
        .filter(item => (level === undefined || item.level === level) &&
          (name === undefined || item.name === name) &&
          (since === undefined || item.ts >= since))
        .map(item => ({ ...item, fields: { ...item.fields } }));
    },
    summary() {
      return summarize(events);
    },
    clear() {
      events = [];
    },
  };
  assertObservability(observability);
  return observability;
}


const CORE_OBSERVABILITY_URL = "https://nash-memory.internal/core-observability";

/** Durable CORE observability backed by NashMemory's internal route.
 *  Events are redacted before transport and again validated by the DO;
 *  retention is bounded there, and the record is included in backup. */
export function createDurableObjectObservability({ memoryBinding, memoryStub, maxEvents = 500 } = {}) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || maxEvents > 500) {
    throw new TypeError("Observability: maxEvents inválido — esperado inteiro entre 1 e 500.");
  }
  if (!memoryStub && !(memoryBinding && typeof memoryBinding.idFromName === "function" &&
      typeof memoryBinding.get === "function")) {
    throw new TypeError("Observability durável exige o binding NASH_MEMORY ou um stub do Durable Object.");
  }
  function resolveStub() {
    const stub = memoryStub || memoryBinding.get(memoryBinding.idFromName("nash-owner-memory"));
    if (!stub || typeof stub.fetch !== "function") {
      throw new Error("Observability durável: stub do Durable Object indisponível.");
    }
    return stub;
  }
  async function request(init) {
    const response = await resolveStub().fetch(CORE_OBSERVABILITY_URL, init);
    const record = await response.json().catch(() => null);
    if (!response.ok || !record || !Array.isArray(record.events)) {
      throw new Error(record?.error || "Observability durável indisponível.");
    }
    return record;
  }
  async function record(level, name, fields) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 160) {
      throw new TypeError("Observability: name inválido.");
    }
    const entry = {
      ts: new Date().toISOString(),
      level,
      name: name.trim(),
      fields: redactObservabilityFields(fields),
    };
    const stored = await request({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ event: entry, maxEvents }),
    });
    return stored.event || entry;
  }
  const observability = {
    contract: OBSERVABILITY_CONTRACT,
    version: OBSERVABILITY_VERSION,
    durable: true,
    event(name, fields = {}) {
      return record("info", name, fields);
    },
    error(name, err, fields = {}) {
      const message = String(err?.message || err || "erro desconhecido").slice(0, 400);
      return record("error", name, {
        ...fields,
        error: containsLikelySecret(message) ? "[redacted]" : message,
      });
    },
    async getEvents({ level, name, since } = {}) {
      const record = await request();
      return record.events
        .filter(item => (level === undefined || item.level === level) &&
          (name === undefined || item.name === name) &&
          (since === undefined || item.ts >= since))
        .map(item => ({ ...item, fields: { ...item.fields } }));
    },
    async summary() {
      const record = await request();
      return summarize(record.events);
    },
    async clear() {
      await request({ method: "DELETE" });
    },
  };
  assertObservability(observability);
  return observability;
}
