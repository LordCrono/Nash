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

export function redactObservabilityFields(fields = {}) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return {};
  const redacted = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_FIELD_KEY.test(key)) {
      redacted[key] = "[redacted]";
    } else if (typeof value === "string" && containsLikelySecret(value)) {
      redacted[key] = "[redacted]";
    } else if (typeof value === "string" && value.length > 400) {
      redacted[key] = value.slice(0, 400) + "…[truncated]";
    } else {
      redacted[key] = value;
    }
  }
  return redacted;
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
