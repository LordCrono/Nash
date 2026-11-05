import test from "node:test";
import assert from "node:assert/strict";
import { getNextMissionStep, canAdvanceMission, MAX_MISSION_STEPS, isMissionStepCountValid } from "../src/mission-sequencer.js";

test("mission starts at the first unfinished step and never skips ahead", () => {
  const steps = [{ status: "verified" }, { status: "in_progress" }, { status: "not_started" }];
  assert.deepEqual(getNextMissionStep(steps), {
    status: "execute", nextIndex: 1, reason: "Executar somente a primeira etapa ainda não verificada."
  });
});

test("a blocked or failed current step prevents advancing", () => {
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "blocked" }, { status: "not_started" }]).status, "blocked");
  assert.equal(getNextMissionStep([{ status: "failed" }, { status: "not_started" }]).nextIndex, 0);
});

test("mission completes only when every step is verified or completed", () => {
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "completed" }]).status, "completed");
  assert.equal(getNextMissionStep([{ status: "verified" }, { status: "not_started" }]).status, "execute");
});

test("advancement requires verified evidence and completed predecessors", () => {
  const steps = [{ status: "verified" }, { status: "in_progress" }];
  assert.equal(canAdvanceMission(steps, 1, true), true);
  assert.equal(canAdvanceMission(steps, 1, false), false);
  assert.equal(canAdvanceMission([{ status: "in_progress" }, { status: "in_progress" }], 1, true), false);
  assert.equal(canAdvanceMission(steps, 4, true), false);
});

test("execution and recovery share the same eight-step mission limit", () => {
  assert.equal(MAX_MISSION_STEPS, 8);
  assert.equal(isMissionStepCountValid(1), true);
  assert.equal(isMissionStepCountValid(8), true);
  assert.equal(isMissionStepCountValid(0), false);
  assert.equal(isMissionStepCountValid(9), false);
  assert.equal(isMissionStepCountValid(1.5), false);
});
