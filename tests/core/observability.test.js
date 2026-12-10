import test from "node:test";
import assert from "node:assert/strict";
import {
  createInMemoryObservability, createConsoleObservability, redactObservabilityFields,
  assertObservability, OBSERVABILITY_CONTRACT,
} from "../../src/core/observability.js";

test("observability: in-memory records events and errors with timestamps", () => {
  const obs = createInMemoryObservability();
  assert.equal(obs.contract, OBSERVABILITY_CONTRACT);
  const event = obs.event("tool.completed", { toolId: "core.plan", ms: 12 });
  assert.equal(event.level, "info");
  assert.equal(event.name, "tool.completed");
  assert.deepEqual(event.fields, { toolId: "core.plan", ms: 12 });
  assert.ok(event.ts);
  const err = obs.error("tool.failed", new Error("boom"), { toolId: "x" });
  assert.equal(err.level, "error");
  assert.equal(err.fields.error, "boom");
  assert.equal(obs.getEvents().length, 2);
  assert.equal(obs.getEvents({ level: "error" }).length, 1);
  assert.equal(obs.getEvents({ name: "tool.completed" }).length, 1);
  const summary = obs.summary();
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byLevel, { info: 1, error: 1 });
  assert.deepEqual(summary.byName, { "tool.completed": 1, "tool.failed": 1 });
  assert.ok(summary.oldestTs);
  assert.ok(summary.newestTs);
  obs.clear();
  assert.equal(obs.getEvents().length, 0);
  assert.equal(obs.summary().total, 0);
});

test("observability: secret fields and token-like values are redacted", () => {
  const obs = createInMemoryObservability();
  const event = obs.event("login", { apiKey: "sk-abcdefghijklmnop", password: "hunter2", note: "ok" });
  assert.equal(event.fields.apiKey, "[redacted]");
  assert.equal(event.fields.password, "[redacted]");
  assert.equal(event.fields.note, "ok");
  const tokenEvent = obs.event("call", { header: "Authorization: Bearer sk-abcdefghijklmnop" });
  assert.equal(tokenEvent.fields.header, "[redacted]");
  assert.deepEqual(redactObservabilityFields(null), {});
  assert.deepEqual(redactObservabilityFields({ a: 1 }), { a: 1 });
});

test("observability: maxEvents drops the oldest records", () => {
  const obs = createInMemoryObservability({ maxEvents: 3 });
  obs.event("a"); obs.event("b"); obs.event("c"); obs.event("d");
  assert.deepEqual(obs.getEvents().map(item => item.name), ["b", "c", "d"]);
  assert.throws(() => createInMemoryObservability({ maxEvents: 0 }), /maxEvents inválido/);
  assert.throws(() => obs.event(""), /name inválido/);
});

test("observability: console provider logs and still counts", () => {
  const lines = [];
  const logger = { log: (...args) => lines.push(["log", ...args]), error: (...args) => lines.push(["error", ...args]) };
  const obs = createConsoleObservability({ logger });
  obs.event("hello", { x: 1 });
  obs.error("bad", new Error("e1"));
  assert.equal(lines.length, 2);
  assert.equal(lines[0][0], "log");
  assert.equal(lines[1][0], "error");
  assert.equal(obs.summary().total, 2);
  assert.equal(obs.summary().byLevel.info, 1);
  assert.equal(obs.summary().byLevel.error, 1);
});

test("observability: replaceability — a stub satisfies the contract", () => {
  const stub = {
    event: () => ({}), error: () => ({}), getEvents: () => [],
    summary: () => ({ total: 0, byLevel: {}, byName: {}, oldestTs: null, newestTs: null }),
    clear: () => {},
  };
  assert.equal(assertObservability(stub), true);
  assert.throws(() => assertObservability({ event() {} }), /métodos ausentes/);
});
