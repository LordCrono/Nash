import test from "node:test";
import assert from "node:assert/strict";
import {
  coordinateMultiverse,
  planMissionQueue,
  reconcileSnapshots,
  fingerprintRecords,
  PLATFORM_PREFERENCE,
} from "../../src/multiverse/coordinator.js";

const NOW = new Date("2026-12-09T07:00:00.000Z");
const FRESH = new Date(NOW.getTime() - 60 * 1000).toISOString();
const STALE = new Date(NOW.getTime() - 6 * 60 * 1000).toISOString();

function evidence(platform, overrides = {}) {
  return {
    platform,
    available: true,
    authorized: true,
    free: true,
    running: true,
    capabilities: ["comfyui"],
    checkedAt: FRESH,
    hostId: `host-${platform}`,
    ...overrides,
  };
}

test("Coordinator: inventário com 2 ambientes válidos prefere linux", () => {
  const { environment, reason } = coordinateMultiverse([evidence("windows"), evidence("linux")], { now: NOW });
  assert.equal(reason, null);
  assert.equal(environment.platform, "linux");
  assert.equal(environment.executionStarted, false);
});

test("Coordinator: sem linux, prefere windows a android; sem nenhum, environment null", () => {
  assert.equal(coordinateMultiverse([evidence("android"), evidence("windows")], { now: NOW }).environment.platform, "windows");
  assert.equal(coordinateMultiverse([evidence("android")], { now: NOW }).environment.platform, "android");
  const empty = coordinateMultiverse([], { now: NOW });
  assert.equal(empty.environment, null);
  assert.match(empty.reason, /vazio/);
  const stale = coordinateMultiverse([evidence("linux", { checkedAt: STALE })], { now: NOW });
  assert.equal(stale.environment, null);
  assert.match(stale.reason, /elegível/);
});

test("Coordinator: ambiente não autorizado ou não gratuito é filtrado", () => {
  const result = coordinateMultiverse([
    evidence("linux", { authorized: false }),
    evidence("windows", { free: false }),
    evidence("android"),
  ], { now: NOW });
  assert.equal(result.environment.platform, "android");
  assert.deepEqual(PLATFORM_PREFERENCE, ["linux", "windows", "android"]);
});

test("Planner: ordena por prioridade e respeita dependências", () => {
  const queue = planMissionQueue({
    missions: [
      { id: "b", priority: 1, dependsOn: ["a"] },
      { id: "a", priority: 5 },
      { id: "c", priority: 9 },
    ],
    inventory: [evidence("linux")],
    now: NOW,
  });
  assert.deepEqual(queue.map((item) => item.id), ["c", "a", "b"]);
  assert.ok(queue.every((item) => item.platform === "linux"));
  assert.equal(queue[0].environment.platform, "linux");
});

test("Planner: missão com dependência cíclica é rejeitada com o ciclo nomeado", () => {
  assert.throws(() => planMissionQueue({
    missions: [
      { id: "a", priority: 1, dependsOn: ["b"] },
      { id: "b", priority: 1, dependsOn: ["a"] },
    ],
    inventory: [],
    now: NOW,
  }), /Ciclo de dependências: a → b → a/);
});

test("Planner: dependência desconhecida e id duplicado são rejeitados", () => {
  assert.throws(() => planMissionQueue({
    missions: [{ id: "a", priority: 1, dependsOn: ["fantasma"] }],
    inventory: [], now: NOW,
  }), /Dependência desconhecida.*fantasma/);
  assert.throws(() => planMissionQueue({
    missions: [{ id: "a", priority: 1 }, { id: "a", priority: 2 }],
    inventory: [], now: NOW,
  }), /duplicada: a/);
});

test("Planner: plataforma pedida sem ambiente elegível fica sem environment", () => {
  const queue = planMissionQueue({
    missions: [{ id: "a", priority: 1, platform: "windows" }],
    inventory: [evidence("linux")],
    now: NOW,
  });
  assert.equal(queue[0].platform, "windows");
  assert.equal(queue[0].environment, null);
});

test("Reconciler: fingerprints iguais → consistent; divergente → listado", () => {
  const fp = fingerprintRecords([{ id: "m1" }, { id: "m2" }]);
  assert.equal(fingerprintRecords([{ id: "m2" }, { id: "m1" }]), fp);
  const ok = reconcileSnapshots(
    [{ hostId: "host-linux", platform: "linux", fingerprint: fp, checkedAt: FRESH }],
    { ledgerRecords: { "host-linux": fp }, now: NOW },
  );
  assert.equal(ok.state, "consistent");
  assert.deepEqual(ok.divergences, []);
  const bad = reconcileSnapshots(
    [{ hostId: "host-linux", platform: "linux", fingerprint: "deadbeef", checkedAt: FRESH }],
    { ledgerRecords: { "host-linux": fp }, now: NOW },
  );
  assert.equal(bad.state, "diverged");
  assert.equal(bad.divergences.length, 1);
  assert.equal(bad.divergences[0].reason, "Fingerprint divergente.");
  assert.equal(bad.divergences[0].expected, fp);
  assert.equal(bad.divergences[0].actual, "deadbeef");
});

test("Reconciler: sem registro no ledger, fingerprint ausente e snapshot velho divergem", () => {
  const fp = "abcd1234";
  const result = reconcileSnapshots([
    { hostId: "novo", platform: "linux", fingerprint: fp, checkedAt: FRESH },
    { hostId: "host-linux", platform: "linux", checkedAt: FRESH },
    { hostId: "host-linux", platform: "linux", fingerprint: fp, checkedAt: STALE },
  ], { ledgerRecords: { "host-linux": fp }, now: NOW });
  assert.equal(result.state, "diverged");
  assert.deepEqual(result.divergences.map((item) => item.reason), [
    "Sem registro no ledger.",
    "Fingerprint ausente.",
    "Snapshot velho.",
  ]);
});
