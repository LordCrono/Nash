import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromSnapshot } from "../src/evolver.js";

test("evolution council uses DeepSeek to propose and OpenAI to independently review", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const proposal = {
    title: "Ajustar acessibilidade",
    summary: "Melhoria pequena validada por revisão cruzada.",
    files: [{
      path: "public/style.css",
      reason: "Adicionar foco visível para teclado.",
      content: ":focus-visible { outline: 2px solid currentColor; }",
    }],
  };
  try {
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), body: JSON.parse(options.body) });
      if (String(url).includes("api.deepseek.com")) {
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify(proposal) } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(url).includes("api.openai.com")) {
        return new Response(JSON.stringify({
          output: [{ content: [{ type: "output_text", text: "A proposta está restrita à UI e não altera autenticação. Recomendo manter o teste de foco." }] }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("Unexpected provider URL");
    };
    const result = await proposeFromSnapshot({
      DEEPSEEK_API_KEY: "test-deepseek-key",
      OPENAI_API_KEY: "test-openai-key",
      NASH_DEEPSEEK_MODEL: "deepseek-test",
      NASH_OPENAI_MODEL: "gpt-test",
      NASH_ALLOW_PAID_FALLBACK: "true",
    }, "Melhorar acessibilidade por teclado", [
      { path: "public/style.css", content: "body { color: #111; }" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "multi-model-council");
    assert.equal(result.reviewers.includes("openai"), true);
    assert.equal(result.proposal.files[0].path, "public/style.css");
    assert.equal(calls.length, 3);
    assert.equal(calls[0].url.includes("api.deepseek.com"), true);
    assert.equal(calls.some(call => call.url.includes("api.openai.com")), true);
    assert.match(calls[2].body.messages[1].content, /Revisões independentes/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("evolution council falls back to Workers AI when no external provider is configured", async () => {
  let called = false;
  const result = await proposeFromSnapshot({
    AI: {
      async run(model, options, runOptions) {
        called = true;
        assert.equal(model, "@cf/google/gemma-4-26b-a4b-it");
        assert.equal(options.max_completion_tokens, 4500);
        assert.equal(runOptions.rejectIfBusy, true);
        return { response: JSON.stringify({
          title: "Documentar interface",
          summary: "Pequena melhoria de documentação.",
          files: [{
            path: "README.md",
            reason: "Explicar a interface.",
            content: "# NASH\n\nAssistente em desenvolvimento.\n",
          }],
        }) };
      },
    },
  }, "Documentar a interface", [
    { path: "README.md", content: "# NASH" },
  ]);
  assert.equal(called, true);
  assert.equal(result.provider, "cloudflare-workers-ai-json");
  assert.equal(result.requiresHumanReview, true);
});

test("evolution council fails over to another configured model when DeepSeek is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Ajustar interface",
    summary: "Proposta gerada pelo provedor alternativo.",
    files: [{
      path: "public/App.js",
      reason: "Melhorar texto de acessibilidade.",
      content: "export const accessibilityLabel = \"NASH assistente\";\n",
    }],
  };
  const calls = [];
  try {
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes("api.deepseek.com")) {
        return new Response("temporarily unavailable", { status: 503 });
      }
      if (String(url).includes("api.openai.com")) {
        return new Response(JSON.stringify({
          output: [{ content: [{ type: "output_text", text: JSON.stringify(proposal) }] }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("Unexpected provider URL");
    };
    const result = await proposeFromSnapshot({
      DEEPSEEK_API_KEY: "test-deepseek-key",
      OPENAI_API_KEY: "test-openai-key",
      NASH_ALLOW_PAID_FALLBACK: "true",
    }, "Melhorar acessibilidade", [
      { path: "public/App.js", content: "export const appName = \"NASH\";" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "openai");
    assert.deepEqual(result.reviewers, []);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("evolution council retries malformed provider output with Workers AI JSON mode", async () => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Documentar executor Colab",
    summary: "Plano técnico com limites explícitos e sem integração falsa.",
    files: [{
      path: "docs/ARQUITETURA.md",
      reason: "Registrar a arquitetura segura do executor sob demanda.",
      content: "# NASH — Arquitetura atual\n\n## Executor Colab\nPlanejado, ainda não conectado.\n",
    }],
  };
  let aiCall;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes("api.deepseek.com")) {
        return new Response(JSON.stringify({
          choices: [{ message: { content: "Vou explicar a proposta em texto, sem JSON." } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("Unexpected provider URL");
    };
    const result = await proposeFromSnapshot({
      DEEPSEEK_API_KEY: "test-deepseek-key",
      NASH_ALLOW_PAID_FALLBACK: "true",
      AI: {
        async run(model, options, runOptions) {
          aiCall = { model, options, runOptions };
          return { response: JSON.stringify(proposal) };
        },
      },
    }, "Documentar o executor Colab", [
      { path: "docs/ARQUITETURA.md", content: "# NASH — Arquitetura atual\n" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "cloudflare-workers-ai-json");
    assert.equal(result.proposal.files[0].path, "docs/ARQUITETURA.md");
    assert.equal(aiCall.model, "@cf/google/gemma-4-26b-a4b-it");
    assert.equal(aiCall.options.max_completion_tokens, 4500);
    assert.equal(aiCall.options.response_format, undefined);
    assert.equal(aiCall.runOptions.rejectIfBusy, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("evolution prefers the free OpenRouter route and never spends paid provider keys without opt-in", async () => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Documentar uma melhoria",
    summary: "Proposta simples pela rota gratuita.",
    files: [{ path: "README.md", reason: "Registrar a melhoria.", content: "# NASH\\n\\nProjeto em evolução.\\n" }],
  };
  const calls = [];
  try {
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes("openrouter.ai")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposal) } }] }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      }
      throw new Error("Paid provider must not be called without explicit opt-in");
    };
    const result = await proposeFromSnapshot({
      OPENROUTER_API_KEY: "test-openrouter-key",
      DEEPSEEK_API_KEY: "test-deepseek-key",
      OPENAI_API_KEY: "test-openai-key",
    }, "Documentar melhoria", [{ path: "README.md", content: "# NASH" }]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "openrouter");
    assert.deepEqual(calls, ["https://openrouter.ai/api/v1/chat/completions"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Claude evolution adapter uses x-api-key and the documented Anthropic version", async () => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Ajustar documentação",
    summary: "Proposta do Claude.",
    files: [{ path: "README.md", reason: "Melhorar a documentação.", content: "# NASH\\n" }],
  };
  let captured;
  try {
    globalThis.fetch = async (url, options) => {
      captured = { url: String(url), headers: options.headers, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(proposal) }] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    };
    const result = await proposeFromSnapshot({
      ANTHROPIC_API_KEY: "test-anthropic-key",
      NASH_ALLOW_PAID_FALLBACK: "true",
    }, "Ajustar documentação", [{ path: "README.md", content: "# NASH" }]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "claude");
    assert.equal(captured.url, "https://api.anthropic.com/v1/messages");
    assert.equal(captured.headers["x-api-key"], "test-anthropic-key");
    assert.equal(captured.headers["anthropic-version"], "2023-06-01");
    assert.equal(captured.headers.authorization, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Groq evolution fallback requires explicit enablement and uses its current token field", async () => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Ajustar documentação",
    summary: "Proposta do Groq.",
    files: [{ path: "README.md", reason: "Melhorar a documentação.", content: "# NASH\\n" }],
  };
  let captured;
  try {
    globalThis.fetch = async (url, options) => {
      captured = { url: String(url), body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposal) } }] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    };
    const result = await proposeFromSnapshot({
      GROQ_API_KEY: "test-groq-key",
      NASH_ALLOW_GROQ_FALLBACK: "true",
    }, "Ajustar documentação", [{ path: "README.md", content: "# NASH" }]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "groq");
    assert.equal(captured.url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(captured.body.model, "openai/gpt-oss-20b");
    assert.equal(captured.body.max_completion_tokens, 4500);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
