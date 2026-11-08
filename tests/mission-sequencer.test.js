import test from "node:test";
import assert from "node:assert/strict";
import { getNextMissionStep, canAdvanceMission, hasMissionEvidence, compactMissionCheckpointValue, MAX_MISSION_STEPS, isMissionStepCountValid } from "../src/mission-sequencer.js";

test("mission starts at the first unfinished step and never skips ahead", () => {
  const steps = [{ status: "verified" }, { status: "in_progress" }, { status: "not_started" }];
  assert.equal(getNextMissionStep(steps).nextIndex, 1);
});

test("blocked or failed current steps prevent advancing", () => {
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "blocked" }]).status, "blocked");
  assert.equal(getNextMissionStep([{ status: "failed" }]).nextIndex, 0);
});

test("mission completes only when all steps are verified", () => {
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "completed" }]).status, "completed");
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "not_started" }]).status, "execute");
});

test("advancement requires evidence and completed predecessors", () => {
  assert.equal(canAdvanceMission([{ status: "verified" }, { status: "verified" }], 1, true), true);
  assert.equal(canAdvanceMission([{ status: "verified" }, { status: "verified" }], 1, false), false);
  assert.equal(canAdvanceMission([{ status: "in_progress" }, { status: "verified" }], 1, true), false);
});

test("empty, metadata-only and failed outputs are not mission evidence", () => {
  for (const value of [
    null, undefined, "", "  ", "failed", "blocked", "pending", "incomplete", "unknown", [], {}, { error: "failed" },
    { status: "failed", result: { id: "partial-1" } },
    { state: "error", output: "partial" }, { state: "unknown", output: "unverified" },
    { completed: false, result: { id: "partial-2" } },
    { ok: false, result: "partial" },
    { success: false, data: "partial" }, { verified: false, artifact: "partial-3" },
    { result: null }, { assets: [] }, { result: { items: [] } },
    [{ id: "" }], { result: { message: "  " } },
    { status: "completed" }, { state: "success" },
  ]) assert.equal(hasMissionEvidence(value), false);
});

test("successful mission status counts only when it includes substantive output", () => {
  assert.equal(hasMissionEvidence({ status: "completed", result: { id: "run-1" } }), true);
  assert.equal(hasMissionEvidence({ state: "success", data: "artifact-1" }), true);
});

test("meaningful nested outputs count as mission evidence", () => {
  for (const value of ["ok", 0, false, [1], [{ id: "run-1" }], { result: { id: "run-1" } }]) {
    assert.equal(hasMissionEvidence(value), true);
  }
});

test("execution and recovery share the eight-step mission limit", () => {
  assert.equal(MAX_MISSION_STEPS, 8);
  assert.equal(isMissionStepCountValid(1), true);
  assert.equal(isMissionStepCountValid(8), true);
  assert.equal(isMissionStepCountValid(0), false);
  assert.equal(isMissionStepCountValid(9), false);
  assert.equal(isMissionStepCountValid(1.5), false);
});

test("truncated checkpoints are never accepted as mission evidence", () => {
  for (const value of [
    { __nashCheckpointTruncated: true, partial: "artifact-1" },
    { result: { nested: { __nashCheckpointTruncated: true, value: "partial" } } },
    [{ output: { __nashCheckpointTruncated: true } }],
  ]) assert.equal(hasMissionEvidence(value), false);
});

test("complete checkpoints remain eligible and circular values do not recurse forever", () => {
  const complete = { result: { artifactId: "artifact-1" } };
  assert.equal(hasMissionEvidence(complete), true);
  const circular = { artifactId: "artifact-2" };
  circular.self = circular;
  assert.equal(hasMissionEvidence(circular), true);
});


test("checkpoint compaction uses explicit truncation markers instead of silently dropping data", () => {
  const marker = { __nashCheckpointTruncated: true };
  assert.deepEqual(compactMissionCheckpointValue({ id: "run-1", output: "ok" }), { id: "run-1", output: "ok" });
  assert.deepEqual(compactMissionCheckpointValue("x".repeat(101)), marker);
  assert.deepEqual(compactMissionCheckpointValue([1, 2, 3]), marker);
  assert.deepEqual(compactMissionCheckpointValue({ token: "secret-value" }), marker);
  assert.deepEqual(compactMissionCheckpointValue({ a: { b: { c: "too deep" } } }), marker);
  assert.deepEqual(compactMissionCheckpointValue({ a: "1", b: "2", c: "3", d: "4", e: "5" }), marker);
});

test("checkpoint compaction safely rejects circular values", () => {
  const circular = { artifactId: "asset-1" };
  circular.self = circular;
  assert.deepEqual(compactMissionCheckpointValue(circular), { __nashCheckpointTruncated: true });
});


test("checkpoint compaction preserves repeated non-circular values", () => {
  const shared = { artifactId: "asset-1" };
  assert.deepEqual(compactMissionCheckpointValue({ first: shared, second: shared }), {
    first: { artifactId: "asset-1" },
    second: { artifactId: "asset-1" },
  });
});
