import test from "node:test";
import assert from "node:assert/strict";
import { getNextMissionStep, canAdvanceMission, hasMissionEvidence, MAX_MISSION_STEPS, isMissionStepCountValid } from "../src/mission-sequencer.js";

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

test("empty and metadata-only nested outputs are not mission evidence", () => {
  for (const value of [
    null, undefined, "", "  ", [], {}, { error: "failed" },
    { result: null }, { assets: [] }, { result: { items: [] } },
    [{ id: "" }], { result: { message: "  " } },
  ]) assert.equal(hasMissionEvidence(value), false);
});

test("status and execution metadata alone are not mission evidence", () => {
  for (const value of [
    { status: "completed" },
    { state: "ready" },
    { success: true },
    { ok: true },
    { runId: "run-1" },
    { contractVersion: 1 },
    { status: "completed", output: null },
  ]) assert.equal(hasMissionEvidence(value), false);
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

test("negative execution flags and states never count as mission evidence", () => {
  for (const value of [
    { success: false, message: "operation rejected" },
    { ok: false, result: "response body exists" },
    { completed: false, output: "partial output" },
    { verified: false, artifact: "artifact-id" },
    { status: "failed", message: "provider failed" },
    { state: "pending", promptId: "prompt-123" },
    { status: "running", output: "partial" },
    { state: "blocked", reason: "not authorized" },
    { status: "cancelled", result: "cancelled" },
  ]) assert.equal(hasMissionEvidence(value), false);
});

test("explicit successful states with meaningful output remain valid evidence", () => {
  for (const value of [
    { success: true, output: "done" },
    { ok: true, status: "completed", result: { id: "run-1" } },
    { state: "ready", artifact: "artifact-1" },
  ]) assert.equal(hasMissionEvidence(value), true);
});

test("truncated checkpoint markers are never accepted as mission evidence", () => {
  assert.equal(hasMissionEvidence({ __nashCheckpointTruncated: true }), false);
  assert.equal(hasMissionEvidence({ result: { __nashCheckpointTruncated: true } }), false);
  assert.equal(hasMissionEvidence({ result: { __nashCheckpointTruncated: true }, other: "looks useful" }), false);
});
