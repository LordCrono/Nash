import test from "node:test";
import assert from "node:assert/strict";
import { runBackgroundAgentJob } from "../src/background-agent.js";

test("background agent executes an allowed read-only tool and reports the result", async () => {
  let calls = 0;
  const checkpoints = [];
  const env = {
    AI: {
      async run() {
        calls += 1;
        return {
          response: calls === 1
            ? JSON.stringify({ action: "tool", toolId: "core.plan", input: { command: "planejar uma melhoria pequena para o NASH" } })
            : JSON.stringify({ action: "final", answer: "Plano consultivo produzido." }),
        };
      },
    },
  };
  const result = await runBackgroundAgentJob({
    input: "Planeje uma melhoria pequena para o NASH.",
    env,
    onStep: async checkpoint => checkpoints.push(checkpoint),
  });
  assert.equal(result.answer, "Plano consultivo produzido.");
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0].toolId, "core.plan");
  assert.equal(result.steps[0].status, "completed");
  assert.deepEqual(checkpoints.map(item => item.stage), ["tool_started", "tool_finished"]);
  assert.ok(checkpoints[1].result && typeof checkpoints[1].result === "object");
});

test("background agent blocks task recursion and mutating tools", async () => {
  let calls = 0;
  const checkpoints = [];
  const env = {
    AI: {
      async run() {
        calls += 1;
        return {
          response: calls === 1
            ? JSON.stringify({ action: "tool", toolId: "tasks.manage", input: { action: "create", title: "recursion" } })
            : JSON.stringify({ action: "final", answer: "A ação foi bloqueada." }),
        };
      },
    },
  };
  const result = await runBackgroundAgentJob({
    input: "Crie outra tarefa para repetir esta tarefa.",
    env,
    onStep: async checkpoint => checkpoints.push(checkpoint),
  });
  assert.equal(result.answer, "A ação foi bloqueada.");
  assert.equal(checkpoints.length, 0);
  assert.equal(result.steps[0].status, "blocked");
});
