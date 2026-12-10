import test from "node:test";
import assert from "node:assert/strict";
import {
  adaptEnvironment,
  validateEvidence,
  MULTIVERSE_PLATFORMS,
  EVIDENCE_MAX_AGE_MS,
} from "../../src/multiverse/adapter.js";

const NOW = new Date("2026-12-09T07:00:00.000Z");
const FRESH = new Date(NOW.getTime() - 60 * 1000).toISOString();

function freshEvidence(overrides = {}) {
  return {
    platform: "linux",
    available: true,
    authorized: true,
    free: true,
    running: true,
    capabilities: ["gpu", "comfyui"],
    checkedAt: FRESH,
    hostId: "oracle-free",
    ...overrides,
  };
}

test("Adapter: evidência fresca e autorizada vira candidato com as capabilities declaradas", () => {
  const candidate = adaptEnvironment(freshEvidence(), { now: NOW });
  assert.equal(candidate.detected, true);
  assert.equal(candidate.platform, "linux");
  assert.equal(candidate.available, true);
  assert.equal(candidate.authorized, true);
  assert.equal(candidate.free, true);
  assert.equal(candidate.running, true);
  assert.deepEqual(candidate.capabilities, ["comfyui", "gpu"]);
  assert.equal(candidate.hostId, "oracle-free");
  assert.equal(candidate.reason, null);
  assert.ok(candidate.ageMs >= 0 && candidate.ageMs <= EVIDENCE_MAX_AGE_MS);
});

test("Adapter: nunca executa — executionStarted é sempre false", () => {
  const candidate = adaptEnvironment(freshEvidence({ running: true }), { now: NOW });
  assert.equal(candidate.executionStarted, false);
  const undetected = adaptEnvironment(freshEvidence({ checkedAt: new Date(NOW.getTime() - 6 * 60 * 1000).toISOString() }), { now: NOW });
  assert.equal(undetected.executionStarted, false);
});

test("Adapter: evidência com 6 min é velha — detected false com motivo", () => {
  const stale = freshEvidence({ checkedAt: new Date(NOW.getTime() - 6 * 60 * 1000).toISOString() });
  const candidate = adaptEnvironment(stale, { now: NOW });
  assert.equal(candidate.detected, false);
  assert.equal(candidate.platform, "linux");
  assert.equal(candidate.available, false);
  assert.deepEqual(candidate.capabilities, []);
  assert.match(candidate.reason, /velha/);
});

test("Adapter: evidência no limite de 5 min ainda é válida", () => {
  const edge = freshEvidence({ checkedAt: new Date(NOW.getTime() - EVIDENCE_MAX_AGE_MS).toISOString() });
  assert.equal(adaptEnvironment(edge, { now: NOW }).detected, true);
});

test("Adapter: evidência inválida é fail-closed (plataforma, campos, capabilities, checkedAt)", () => {
  const cases = [
    [null, /Evidência inválida/],
    [freshEvidence({ platform: "macos" }), /Plataforma inválida/],
    [freshEvidence({ available: "sim" }), /available/],
    [freshEvidence({ capabilities: "gpu" }), /Capabilities inválidas/],
    [freshEvidence({ capabilities: ["GPU!"] }), /Capability inválida/],
    [freshEvidence({ capabilities: ["gpu", "gpu"] }), /duplicada/],
    [freshEvidence({ checkedAt: "não-é-data" }), /checkedAt inválido/],
    [freshEvidence({ checkedAt: new Date(NOW.getTime() + 60 * 1000).toISOString() }), /futuro/],
  ];
  for (const [evidence, pattern] of cases) {
    const candidate = adaptEnvironment(evidence, { now: NOW });
    assert.equal(candidate.detected, false, JSON.stringify(evidence));
    assert.match(candidate.reason, pattern);
  }
  assert.deepEqual(MULTIVERSE_PLATFORMS, ["linux", "windows", "android"]);
});

test("Adapter: validateEvidence lista todos os erros sem executar nada", () => {
  const { valid, errors } = validateEvidence(freshEvidence({ platform: "x", free: 1 }), { now: NOW });
  assert.equal(valid, false);
  assert.ok(errors.length >= 2);
  assert.equal(validateEvidence(freshEvidence(), { now: NOW }).valid, true);
});

test("Adapter: a evidência é o stub — trocar a fixture muda só o candidato", () => {
  const windows = adaptEnvironment(freshEvidence({ platform: "windows", capabilities: ["wsl"] }), { now: NOW });
  assert.equal(windows.platform, "windows");
  assert.deepEqual(windows.capabilities, ["wsl"]);
  const android = adaptEnvironment(freshEvidence({ platform: "android", available: false, running: false }), { now: NOW });
  assert.equal(android.detected, true);
  assert.equal(android.available, false);
  assert.equal(android.running, false);
});
