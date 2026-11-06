import test from "node:test";
import assert from "node:assert/strict";
import { callExternalProvider, extractAssistantText, PROVIDER_CONFIG } from "../src/inference.js";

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


test("Anthropic uses the API-key header and supported API version", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ content: [{ type: "text", text: "Claude respondeu." }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await callExternalProvider("claude", [{ role: "user", content: "Teste" }], {
      ANTHROPIC_API_KEY: "anthropic-test-key",
    }, "Instrução");
    assert.equal(result.answer, "Claude respondeu.");
    assert.equal(request.url, "https://api.anthropic.com/v1/messages");
    assert.equal(request.options.headers["x-api-key"], "anthropic-test-key");
    assert.equal(request.options.headers["anthropic-version"], "2023-06-01");
    assert.equal(request.options.headers.authorization, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini Interactions API parses model output and enables Google Search", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({
      status: "completed",
      steps: [{ type: "model_output", content: [{
        type: "text", text: "Gemini respondeu.",
        annotations: [{ type: "url_citation", url: "https://example.com/source", title: "Fonte de teste" }],
      }] }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await callExternalProvider("gemini", [{ role: "user", content: "Pesquise" }], {
      GEMINI_API_KEY: "gemini-test-key",
    }, "Instrução", { googleSearch: true });
    assert.equal(result.answer, "Gemini respondeu.");
    assert.equal(result.sources?.[0]?.url, "https://example.com/source");
    assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(request.options.headers["x-goog-api-key"], "gemini-test-key");
    const body = JSON.parse(request.options.body);
    assert.equal(body.model, "gemini-3.8-flash");
    assert.deepEqual(body.tools, [{ type: "google_search" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OpenAI Responses API adapter parses output text", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ output: [{ content: [{ type: "output_text", text: "OpenAI respondeu." }] }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await callExternalProvider("openai", [{ role: "user", content: "Teste" }], {
      OPENAI_API_KEY: "openai-test-key",
    });
    assert.equal(result.answer, "OpenAI respondeu.");
    assert.equal(request.url, "https://api.openai.com/v1/responses");
    assert.equal(request.options.headers.authorization, "Bearer openai-test-key");
    assert.equal(JSON.parse(request.options.body).store, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("DeepSeek and Groq adapters use their OpenAI-compatible endpoints", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [provider, key, endpoint, model] of [
      ["deepseek", "DEEPSEEK_API_KEY", "https://api.deepseek.com/chat/completions", "deepseek-flash"],
      ["groq", "GROQ_API_KEY", "https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-20b"],
    ]) {
      let request;
      globalThis.fetch = async (url, options) => {
        request = { url: String(url), options };
        return new Response(JSON.stringify({ choices: [{ message: { content: provider + " respondeu." } }] }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      };
      const result = await callExternalProvider(provider, [{ role: "user", content: "Teste" }], { [key]: "provider-test-key" });
      assert.equal(result.answer, provider + " respondeu.");
      assert.equal(request.url, endpoint);
      assert.equal(request.options.headers.authorization, "Bearer provider-test-key");
      assert.equal(JSON.parse(request.options.body).model, model);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Workers AI response normalizer accepts legacy and OpenAI-compatible outputs", () => {
  assert.equal(extractAssistantText({ response: " resposta antiga " }), "resposta antiga");
  assert.equal(extractAssistantText({ choices: [{ message: { content: "resposta compatível" } }] }), "resposta compatível");
  assert.equal(extractAssistantText({ output_text: "resposta Gemini" }), "resposta Gemini");
  assert.equal(extractAssistantText({ output: [{ content: [{ type: "output_text", text: "resposta estruturada" }] }] }), "resposta estruturada");
  assert.equal(extractAssistantText({ choices: [{ message: { content: [{ type: "text", text: "bloco 1" }, { type: "text", text: "bloco 2" }] } }] }), "bloco 1\nbloco 2");
  assert.equal(extractAssistantText({ choices: [] }), "");
});


test("provider timeout is normalized into a retryable 504 result", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const error = new Error("simulated timeout");
    error.name = "TimeoutError";
    throw error;
  };
  try {
    const result = await callExternalProvider("openrouter", [{ role: "user", content: "Teste" }], {
      OPENROUTER_API_KEY: "test-key",
    });
    assert.equal(result.status, 504);
    assert.match(result.error, /demorou demais/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider network errors are normalized into a retryable 502 result", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("simulated connection reset"); };
  try {
    const result = await callExternalProvider("groq", [{ role: "user", content: "Teste" }], {
      GROQ_API_KEY: "test-key",
    });
    assert.equal(result.status, 502);
    assert.match(result.error, /Não foi possível conectar/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider invalid JSON is normalized into a retryable 502 result", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{invalid", { status: 200 });
  try {
    const result = await callExternalProvider("deepseek", [{ role: "user", content: "Teste" }], {
      DEEPSEEK_API_KEY: "test-key",
    });
    assert.equal(result.status, 502);
    assert.match(result.error, /resposta inválida/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
