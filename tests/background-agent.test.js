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
  await assert.rejects(
    runBackgroundAgentJob({
      input: "Crie outra tarefa para repetir esta tarefa.",
      env,
      onStep: async checkpoint => checkpoints.push(checkpoint),
    }),
    error => error.code === "BACKGROUND_JOB_INCOMPLETE" && /blocked/.test(error.message)
  );
  assert.equal(checkpoints.length, 0);
});

test("background agent refuses to mark plain-text model output as completed", async () => {
  const env = { AI: { async run() { return { response: "Fiz a tarefa com sucesso." }; } } };
  await assert.rejects(
    runBackgroundAgentJob({ input: "Execute a tarefa.", env }),
    error => error.code === "BACKGROUND_JOB_INCOMPLETE" && /plain_text_fallback/.test(error.message)
  );
});

test("background agent rejects an empty structured final answer", async () => {
  const env = {
    AI: {
      async run() {
        return { response: JSON.stringify({ action: "final", answer: "   " }) };
      },
    },
  };
  await assert.rejects(
    runBackgroundAgentJob({ input: "Execute a tarefa.", env }),
    error => error.code === "BACKGROUND_JOB_INCOMPLETE" && /resposta final vazia/.test(error.message)
  );
});

test("background agent continues to an authorized provider after a fallback transport error", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    if (String(url).includes("openrouter.ai")) throw new Error("temporary network failure");
    return new Response(JSON.stringify({
      steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({
        action: "final", answer: "Resposta obtida pelo fallback autorizado.",
      }) }] }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await runBackgroundAgentJob({
      input: "Resuma o objetivo desta tarefa.",
      env: {
        AI: { async run() { throw new Error("Daily free allocation exhausted."); } },
        OPENROUTER_API_KEY: "test-openrouter-key",
        GEMINI_API_KEY: "test-gemini-key",
        NASH_ALLOW_GEMINI_FALLBACK: "true",
      },
    });
    assert.equal(result.answer, "Resposta obtida pelo fallback autorizado.");
    assert.ok(requested.some(url => url.includes("openrouter.ai")));
    assert.ok(requested.some(url => url.includes("generativelanguage.googleapis.com")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
