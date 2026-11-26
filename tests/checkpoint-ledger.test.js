import test from "node:test";
import assert from "node:assert/strict";
import { validateCheckpointLedger, createCheckpointLedgerRecord, detectLedgerDivergence } from "../src/checkpoint-ledger.js";
import { reconcileMissionSnapshot, isReconciliationIdempotent } from "../src/multiverse-mission-reconciler.js";

const checkpoint = (cursor) => ({ missionId: "m", cursor });

test("record fingerprint, schema and canonical key order", () => {
  const record = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: { state: "ok", cursor: 2 } });
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.fingerprint, '{"cursor":2,"state":"ok"}');
  assert.deepEqual(record.checkpoint, { cursor: 2, state: "ok" });
});

test("rejects malformed schema, invalid checkpoint and unsafe revision", () => {
  const valid = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) });
  assert.ok(validateCheckpointLedger([{ ...valid, schemaVersion: 2 }]).findings.some((item) => item.type === "invalid_record"));
  assert.throws(() => createCheckpointLedgerRecord({ missionId: "m", revision: 0, checkpoint: checkpoint(1) }), TypeError);
  assert.throws(() => createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: null }), TypeError);
});

test("detects duplicate revision and non-monotonic append order", () => {
  const records = [
    createCheckpointLedgerRecord({ missionId: "m", revision: 2, checkpoint: checkpoint(2) }),
    createCheckpointLedgerRecord({ missionId: "m", revision: 2, checkpoint: checkpoint(2) }),
    createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) }),
  ];
  const result = validateCheckpointLedger(records);
  assert.ok(result.findings.some((item) => item.type === "duplicate_revision"));
  assert.ok(result.findings.some((item) => item.type === "non_monotonic_revision"));
});

test("detects checkpoint divergence and ledger-only checkpoints", () => {
  const records = [
    createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) }),
    createCheckpointLedgerRecord({ missionId: "ghost", revision: 1, checkpoint: { missionId: "ghost" } }),
  ];
  const result = detectLedgerDivergence([checkpoint(2)], records);
  assert.ok(result.findings.some((item) => item.type === "checkpoint_divergence"));
  assert.ok(result.findings.some((item) => item.type === "ledger_checkpoint_missing"));
});

test("integrated read-only reconciliation", () => {
  const cp = checkpoint(1), record = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: cp });
  const result = reconcileMissionSnapshot({ missions: [{ id: "m", status: "planned" }], checkpoints: [cp], ledgerRecords: [record] });
  assert.equal(result.status, "consistent");
  assert.equal(result.mutated, false);
  assert.equal(result.executionStarted, false);
});

test("integrated reconciliation flags divergence", () => {
  const record = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) });
  const result = reconcileMissionSnapshot({ missions: [{ id: "m", status: "planned" }], checkpoints: [checkpoint(9)], ledgerRecords: [record] });
  assert.ok(result.findings.some((item) => item.type === "checkpoint_divergence"));
});

test("tampered records are excluded from divergence comparisons", () => {
  const valid = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) });
  const tampered = { ...valid, fingerprint: "tampered" };
  const result = detectLedgerDivergence([checkpoint(2)], [tampered]);
  assert.equal(result.findings.length, 0);
  assert.ok(validateCheckpointLedger([tampered]).findings.some((item) => item.type === "fingerprint_mismatch"));
});

test("invalid JSON and cyclic checkpoints are rejected without crashing validation", () => {
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: cycle }), TypeError);
  assert.equal(validateCheckpointLedger([cycle]).status, "inconsistent");
});

test("repeatable reconciliation and input immutability", () => {
  const cp = checkpoint(1), record = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: cp });
  const snapshot = { missions: [{ id: "m", status: "planned" }], checkpoints: [cp], ledgerRecords: [record] };
  const before = JSON.stringify(snapshot);
  assert.equal(isReconciliationIdempotent(snapshot), true);
  reconcileMissionSnapshot(snapshot);
  assert.equal(JSON.stringify(snapshot), before);
});

test("invalid input arrays fail closed", () => {
  assert.equal(validateCheckpointLedger({}).status, "invalid_input");
  assert.equal(detectLedgerDivergence({}, []).status, "invalid_input");
  assert.equal(reconcileMissionSnapshot({ missions: {}, checkpoints: [] }).status, "invalid_input");
});

test("reconciler safely reports non-JSON snapshots", () => {
  const mission = { id: "m", status: "planned" };
  mission.circular = mission;
  const result = reconcileMissionSnapshot({ missions: [mission], checkpoints: [], ledgerRecords: [] });
  assert.equal(result.status, "inconsistent");
  assert.equal(result.digest, null);
  assert.ok(result.findings.some((item) => item.type === "invalid_snapshot_payload"));
});


test("direct validation fails closed on getter and Proxy record traps", () => {
  const proxyRecord = new Proxy({}, { get() { throw new Error("record trap"); } });
  const proxyResult = validateCheckpointLedger([proxyRecord]);
  assert.equal(proxyResult.status, "inconsistent");
  assert.ok(proxyResult.findings.some((item) => item.type === "invalid_record_payload"));

  const getterRecord = {};
  Object.defineProperty(getterRecord, "schemaVersion", { get() { throw new Error("schema getter"); } });
  const getterResult = validateCheckpointLedger([getterRecord]);
  assert.equal(getterResult.status, "inconsistent");
  assert.ok(getterResult.findings.some((item) => item.type === "invalid_record_payload"));
});

test("direct divergence detection fails closed on ledger and checkpoint traps", () => {
  const proxyRecord = new Proxy({}, { get() { throw new Error("ledger trap"); } });
  const ledgerResult = detectLedgerDivergence([], [proxyRecord]);
  assert.equal(ledgerResult.status, "divergent");
  assert.ok(ledgerResult.findings.some((item) => item.type === "invalid_divergence_payload"));

  const badCheckpoint = {};
  Object.defineProperty(badCheckpoint, "missionId", { get() { throw new Error("checkpoint getter"); } });
  const validRecord = createCheckpointLedgerRecord({ missionId: "m", revision: 1, checkpoint: checkpoint(1) });
  const checkpointResult = detectLedgerDivergence([badCheckpoint], [validRecord]);
  assert.equal(checkpointResult.status, "divergent");
  assert.ok(checkpointResult.findings.some((item) => item.type === "invalid_divergence_payload"));
});
