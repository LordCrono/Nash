import test from "node:test";
import assert from "node:assert/strict";
import { callExternalProvider, PROVIDER_CONFIG } from "../src/inference.js";

test("inference registry exposes the configured providers", () => {
  assert.deepEqual(Object.keys(PROVIDER_CONFIG).sort(), ["claude", "deepseek", "gemini", "groq", "openai", "openrouter"]);
});

test("unknown provider fails closed without a network request", async () => {
  const result = await callExternalProvider("unknown", [], {});
  assert.equal(result.status, 503);
  assert.match(result.error, /não está configurado/i);
});

test("missing provider key fails closed", async () => {
  const result = await callExternalProvider("openrouter", [], {});
  assert.equal(result.status, 503);
});

test("OpenRouter adapter parses a valid chat completion", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ choices: [{ message: { content: "Resposta de teste do provedor." } }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await callExternalProvider("openrouter", [{ role: "user", content: "Teste" }], {
      OPENROUTER_API_KEY: "test-key",
    }, "Instrução de teste");
    assert.equal(result.answer, "Resposta de teste do provedor.");
    assert.equal(result.model, "openrouter/free");
    assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(request.options.headers.authorization, "Bearer test-key");
    const body = JSON.parse(request.options.body);
    assert.equal(body.model, "openrouter/free");
    assert.equal(body.messages[0].role, "system");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider authorization and quota status codes remain distinguishable", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const status of [401, 403, 429, 503]) {
      globalThis.fetch = async () => new Response("private provider detail", { status });
      const result = await callExternalProvider("openrouter", [{ role: "user", content: "Teste" }], {
        OPENROUTER_API_KEY: "test-key",
      });
      assert.equal(result.status, status);
      assert.doesNotMatch(result.error, /private provider detail/);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider HTTP errors are normalized and do not expose response bodies", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("private provider detail", { status: 429 });
  try {
    const result = await callExternalProvider("groq", [{ role: "user", content: "Teste" }], {
      GROQ_API_KEY: "test-key",
    });
    assert.equal(result.status, 429);
    assert.doesNotMatch(result.error, /private provider detail/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
