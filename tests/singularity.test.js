import test from "node:test";
import assert from "node:assert/strict";
import { rankSingularityTasks, selectSingularityNextTask, NASH_SINGULARITY_CONTRACT } from "../src/singularity.js";

test("Singularity ranks by deterministic weighted priority", () => {
  const result = rankSingularityTasks([
    { id: "low", impact: 1, unlocks: 0, riskReduction: 0, readiness: 5, effort: 5 },
    { id: "critical", impact: 5, unlocks: 5, riskReduction: 5, readiness: 4, effort: 2 }
  ]);
  assert.equal(result.status, "ranked");
  assert.equal(result.tasks[0].id, "critical");
  assert.deepEqual(result.tasks.map(task => task.rank), [1, 2]);
});

test("blocked tasks are placed after actionable tasks", () => {
  const result = rankSingularityTasks([
    { id: "blocked-critical", impact: 5, unlocks: 5, riskReduction: 5, blockedBy: ["auth"] },
    { id: "ready", impact: 2, unlocks: 2, readiness: 5 }
  ]);
  assert.equal(result.tasks[0].id, "ready");
  assert.equal(result.tasks[1].status, "blocked");
});

test("next task skips completed, cancelled and blocked work", () => {
  const result = selectSingularityNextTask([
    { id: "done", status: "completed", impact: 5 },
    { id: "blocked", blockedBy: ["dependency"], impact: 5 },
    { id: "next", impact: 2, readiness: 5 }
  ]);
  assert.equal(result.status, "selected");
  assert.equal(result.task.id, "next");
});

test("invalid and duplicate task IDs are rejected", () => {
  assert.equal(rankSingularityTasks([{ id: "x" }, { id: "x" }]).status, "invalid");
  assert.equal(rankSingularityTasks([{}]).status, "invalid");
});

test("mother-function contract requires verifiable evidence", () => {
  assert.equal(NASH_SINGULARITY_CONTRACT.capability, 81);
  assert.match(NASH_SINGULARITY_CONTRACT.law, /prioridade/);
  assert.ok(NASH_SINGULARITY_CONTRACT.completionRequires.includes("verifiedEvidence"));
});
