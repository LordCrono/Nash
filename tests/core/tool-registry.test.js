import test from "node:test";
import assert from "node:assert/strict";
import {
  createStaticToolRegistry, assertToolRegistry, TOOL_REGISTRY_CONTRACT,
} from "../../src/core/tool-registry.js";

test("tool-registry: seeded from the existing catalog (no env = mostly blocked)", () => {
  const registry = createStaticToolRegistry({ env: {} });
  assert.equal(registry.contract, TOOL_REGISTRY_CONTRACT);
  const counts = registry.counts();
  assert.equal(counts.total, registry.list().length);
  assert.ok(counts.total > 20);
  assert.equal(counts.available + counts.configuredUnverified + counts.blocked, counts.total);
  const plan = registry.get("core.plan");
  assert.equal(plan.name, "Planejamento de comandos");
  assert.equal(registry.isAvailable("core.plan"), true);
  assert.equal(registry.isDispatchable("core.plan"), true);
  assert.equal(registry.isAvailable("image.generate"), false);
  assert.equal(registry.get("nope.nothing"), null);
});

test("tool-registry: env-gated availability follows buildToolRegistry", () => {
  const registry = createStaticToolRegistry({ env: { NASH_R2: { put() {}, get() {}, list() {}, delete() {} } } });
  assert.equal(registry.isAvailable("library.list"), true);
  assert.equal(registry.get("library.list").availability, "available");
});

test("tool-registry: register adds and replaces tools", () => {
  const registry = createStaticToolRegistry({ env: {}, tools: [] });
  const stored = registry.register({ id: "demo.echo", name: "Eco", category: "test", availability: "available", dispatch: "connected" });
  assert.equal(stored.id, "demo.echo");
  assert.equal(registry.isAvailable("demo.echo"), true);
  assert.equal(registry.isDispatchable("demo.echo"), true);
  registry.register({ id: "demo.echo", name: "Eco 2", category: "test", availability: "blocked" });
  assert.equal(registry.get("demo.echo").name, "Eco 2");
  assert.equal(registry.isAvailable("demo.echo"), false);
  assert.equal(registry.list().length, 1);
});

test("tool-registry: register validates shape", () => {
  const registry = createStaticToolRegistry({ env: {}, tools: [] });
  assert.throws(() => registry.register({ id: "BAD", name: "x", category: "test" }), /id de ferramenta inválido/);
  assert.throws(() => registry.register({ id: "demo.x", category: "test" }), /exige name/);
  assert.throws(() => registry.register({ id: "demo.x", name: "x" }), /exige category/);
  assert.throws(() => registry.register(null), /ferramenta inválida/);
});

test("tool-registry: replaceability — a stub registry satisfies the contract", () => {
  const stub = {
    register: () => ({}), get: () => null, list: () => [],
    isAvailable: () => false, isDispatchable: () => false,
    counts: () => ({ total: 0, available: 0, configuredUnverified: 0, blocked: 0 }),
  };
  assert.equal(assertToolRegistry(stub), true);
  assert.throws(() => assertToolRegistry({ list: () => [] }), /métodos ausentes/);
});
