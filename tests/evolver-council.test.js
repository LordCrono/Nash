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
    }, "Melhorar acessibilidade por teclado", [
      { path: "public/style.css", content: "body { color: #111; }" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "multi-model-council");
    assert.equal(result.reviewers.includes("openai"), true);
    assert.deepEqual(result.reviewRoles, ["reverse"]);
    assert.match(calls[1].body.instructions, /ENGENHARIA REVERSA/);
    assert.equal(result.proposal.files[0].path, "public/style.css");
    assert.equal(calls.length, 3);
    assert.equal(calls[0].url.includes("api.deepseek.com"), true);
    assert.match(calls[0].body.messages[0].content, /FORÇA DELTA/);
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
      async run() {
        called = true;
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
      AI: {
        async run(model, options) {
          aiCall = { model, options };
          return { response: JSON.stringify(proposal) };
        },
      },
    }, "Documentar o executor Colab", [
      { path: "docs/ARQUITETURA.md", content: "# NASH — Arquitetura atual\n" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "cloudflare-workers-ai-json");
    assert.equal(result.proposal.files[0].path, "docs/ARQUITETURA.md");
    assert.equal(aiCall.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    assert.deepEqual(aiCall.options.response_format, { type: "json_object" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Force Delta adds Cloudflare Workers AI as an independent verification reviewer", async t => {
  const originalFetch = globalThis.fetch;
  const proposal = {
    title: "Adicionar critério de teste",
    summary: "Proposta mínima com revisão de verificação.",
    files: [{
      path: "public/style.css",
      reason: "Ajustar estado visual verificável.",
      content: ":focus-visible { outline: 2px solid currentColor; }",
    }],
  };
  const providerCalls = [];
  let cloudflareReview = null;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    providerCalls.push(String(url));
    if (String(url).includes("api.deepseek.com")) {
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(proposal) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error("Unexpected provider URL");
  });
  try {
    const result = await proposeFromSnapshot({
      DEEPSEEK_API_KEY: "test-deepseek-key",
      AI: { async run(model, input) {
        cloudflareReview = { model, input };
        return { response: "VERIFICAÇÃO: incluir teste de foco visível e validar no Preview." };
      } },
    }, "Adicionar critério de teste", [
      { path: "public/style.css", content: "body { color: #111; }" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.reviewers.includes("cloudflare"), true);
    assert.equal(result.reviewRoles.includes("verification"), true);
    assert.equal(cloudflareReview.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    assert.match(cloudflareReview.input.messages[0].content, /ENGENHARIA DE VERIFICAÇÃO/);
    assert.equal(providerCalls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
