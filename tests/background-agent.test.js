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
      paidInferenceConsent: true,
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
      paidInferenceConsent: true,
      input: "Crie outra tarefa para repetir esta tarefa.",
      env,
      onStep: async checkpoint => checkpoints.push(checkpoint),
    }),
    /NASH_BACKGROUND_BLOCKED_AUTHORIZATION.*bloqueada/
  );
  assert.equal(checkpoints.length, 0);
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
      paidInferenceConsent: true,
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


test("background agent refuses to complete when an allowed tool fails", async () => {
  let calls = 0;
  const env = {
    AI: {
      async run() {
        calls += 1;
        return {
          response: calls === 1
            ? JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} })
            : JSON.stringify({ action: "final", answer: "Tudo certo." }),
        };
      },
    },
  };
  await assert.rejects(
    runBackgroundAgentJob({
      paidInferenceConsent: true,
      input: "Verifique os executores.",
      env,
      onStep: async checkpoint => {
        if (checkpoint.stage === "tool_finished") throw new Error("Executor indisponível.");
      },
    }),
    /NASH_BACKGROUND_EXECUTION_UNVERIFIED.*failed/
  );
});

test("background agent classifies transient tool network failures for backoff", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { throw new Error("ECONNRESET"); };
  try {
    const env = {
      NASH_NETWORK_ALLOWED_HOSTS: "api.example.com",
      AI: {
        async run() {
          calls += 1;
          return {
            response: calls === 1
              ? JSON.stringify({ action: "tool", toolId: "network.fetch", input: { url: "https://api.example.com/status" } })
              : JSON.stringify({ action: "final", answer: "A consulta falhou temporariamente." }),
          };
        },
      },
    };
    await assert.rejects(
      runBackgroundAgentJob({ paidInferenceConsent: true, input: "Consulte o status do endpoint.", env, permissions: ["network.read"] }),
      /NASH_BACKGROUND_TRANSIENT/
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("background agent blocks quota failures instead of retrying them", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });
  try {
    const env = {
      NASH_NETWORK_ALLOWED_HOSTS: "api.example.com",
      AI: {
        async run() {
          calls += 1;
          return {
            response: calls === 1
              ? JSON.stringify({ action: "tool", toolId: "network.fetch", input: { url: "https://api.example.com/status" } })
              : JSON.stringify({ action: "final", answer: "A consulta foi bloqueada por quota." }),
          };
        },
      },
    };
    await assert.rejects(
      runBackgroundAgentJob({ paidInferenceConsent: true, input: "Consulte o status do endpoint.", env, permissions: ["network.read"] }),
      /NASH_BACKGROUND_BLOCKED_QUOTA/
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("background agent blocks private-data tools until the mission grants explicit permission", async () => {
  let calls = 0;
  let externalCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { externalCalls += 1; throw new Error("external access must not happen"); };
  try {
    const env = {
      AI: {
        async run() {
          calls += 1;
          return {
            response: calls === 1
              ? JSON.stringify({ action: "tool", toolId: "google.gmail.search", input: { query: "buscar mensagens" } })
              : JSON.stringify({ action: "final", answer: "Busca bloqueada." }),
          };
        },
      },
    };
    await assert.rejects(
      runBackgroundAgentJob({
      paidInferenceConsent: true,
        input: "Pesquise meu Gmail.",
        env,
        onStep: async () => assert.fail("a ferramenta bloqueada não pode iniciar nem gravar checkpoint"),
      }),
      /NASH_BACKGROUND_BLOCKED_AUTHORIZATION/
    );
    assert.equal(calls, 2);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("background agent does not reuse checkpoint results from tools not granted to this mission", async () => {
  let capturedMessages = null;
  const result = await runBackgroundAgentJob({
      paidInferenceConsent: true,
    input: "Resuma o objetivo da tarefa.",
    env: {
      AI: {
        async run(_model, request) {
          capturedMessages = request.messages;
          return { response: JSON.stringify({ action: "final", answer: "Resumo sem acessar dados privados." }) };
        },
      },
    },
    completedResults: [{
      toolId: "google.gmail.search",
      inputFingerprint: "sha256:" + "a".repeat(64),
      result: { privateMessage: "conteúdo privado não autorizado" },
      verified: true,
    }],
  });
  assert.equal(result.steps.length, 0);
  assert.equal(JSON.stringify(capturedMessages).includes("conteúdo privado não autorizado"), false);
  assert.equal(JSON.stringify(capturedMessages).includes("CHECKPOINT DE RETOMADA"), false);
});


test("background agent blocks paid inference without per-task consent", async () => {
  let aiCalls = 0;
  let externalCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    externalCalls += 1;
    throw new Error("no external provider should be called");
  };
  try {
    await assert.rejects(
      runBackgroundAgentJob({
        input: "Prepare a short task summary.",
        env: {
          AI: { async run() { aiCalls += 1; return { response: JSON.stringify({ action: "final", answer: "must not run" }) }; } },
          GEMINI_API_KEY: "test-gemini-key",
          GROQ_API_KEY: "test-groq-key",
          NASH_ALLOW_GEMINI_FALLBACK: "true",
          NASH_ALLOW_GROQ_FALLBACK: "true",
        },
      }),
      /NASH_BACKGROUND_BLOCKED_PAID_INFERENCE_CONSENT/
    );
    assert.equal(aiCalls, 0);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("background agent uses only the fixed free OpenRouter route without paid consent", async () => {
  let aiCalls = 0;
  let requestBody = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://openrouter.ai/api/v1/chat/completions");
    requestBody = JSON.parse(init.body);
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ action: "final", answer: "Resposta gratuita autorizada." }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await runBackgroundAgentJob({
      input: "Prepare a short task summary.",
      env: {
        AI: { async run() { aiCalls += 1; throw new Error("paid inference must not run"); } },
        OPENROUTER_API_KEY: "test-openrouter-key",
        GEMINI_API_KEY: "test-gemini-key",
        GROQ_API_KEY: "test-groq-key",
        NASH_ALLOW_GEMINI_FALLBACK: "true",
        NASH_ALLOW_GROQ_FALLBACK: "true",
      },
    });
    assert.equal(result.answer, "Resposta gratuita autorizada.");
    assert.equal(requestBody.model, "openrouter/free");
    assert.equal(aiCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
