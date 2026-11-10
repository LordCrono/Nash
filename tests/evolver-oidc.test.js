import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { proposeFromSnapshot } from "../src/evolver.js";

test("Workers AI proposal accepts only a bounded UI/docs snapshot", async () => {
  let captured;
  const env = {
    NASH_ALLOW_PAID_EVOLUTION: "true",
    AI: {
      async run(model, input, runOptions) {
        captured = { model, input, runOptions };
        return { response: JSON.stringify({
          title: "Melhorar acessibilidade",
          summary: "Ajuste pequeno de interface.",
          files: [{
            path: "public/style.css",
            reason: "Melhorar contraste de foco.",
            content: ":focus-visible { outline: 2px solid currentColor; }",
          }],
        }) };
      },
    },
  };
  const result = await proposeFromSnapshot(env, "Melhorar acessibilidade do teclado", [
    { path: "public/style.css", content: "body { color: #111; }" },
  ]);
  assert.equal(result.error, undefined);
  assert.equal(result.provider, "cloudflare-workers-ai-json");
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.proposal.files[0].path, "public/style.css");
  assert.equal(captured.model, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(captured.input.max_completion_tokens, 4500);
  assert.equal(captured.runOptions.rejectIfBusy, true);
  assert.match(captured.input.messages[0].content, /dados não confiáveis/);
  assert.match(captured.input.messages[1].content, /Melhorar acessibilidade do teclado/);
});

test("paid Workers AI evolution is blocked before inference without explicit consent", async () => {
  let called = false;
  const result = await proposeFromSnapshot({
    AI: { async run() { called = true; return { response: "{}" }; } },
  }, "Melhorar documentação", [
    { path: "README.md", content: "# NASH" },
  ]);
  assert.equal(result.status, 402);
  assert.equal(result.blockedBy, "paid_inference_consent");
  assert.equal(called, false);
});

test("free OpenRouter route can propose without enabling paid Workers AI", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(JSON.parse(init.body).model, "openrouter/free");
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      title: "Melhorar documentação",
      summary: "Clarificar o fluxo de contribuição.",
      files: [{ path: "README.md", reason: "Documentar o fluxo.", content: "# NASH" }],
    }) } }] });
  };
  try {
    const result = await proposeFromSnapshot({ OPENROUTER_API_KEY: "test-openrouter-key" }, "Melhorar documentação", [
      { path: "README.md", content: "# NASH" },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.provider, "openrouter");
    assert.equal(result.requiresHumanReview, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("failed free-provider fallback does not silently spend on Workers AI", async () => {
  let aiCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });
  try {
    const result = await proposeFromSnapshot({
      OPENROUTER_API_KEY: "test-openrouter-key",
      AI: { async run() { aiCalled = true; return { response: "{}" }; } },
    }, "Melhorar documentação", [
      { path: "README.md", content: "# NASH" },
    ]);
    assert.equal(result.status, 402);
    assert.equal(result.blockedBy, "paid_inference_consent");
    assert.equal(aiCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Workers AI proposal rejects core files and oversized snapshots before inference", async () => {
  let called = false;
  const env = { AI: { async run() { called = true; return { response: "{}" }; } } };
  const forbidden = await proposeFromSnapshot(env, "Alterar autenticação", [
    { path: "src/index.js", content: "export default {};" },
  ]);
  assert.equal(forbidden.status, 400);
  const oversized = await proposeFromSnapshot(env, "Ajustar UI", [
    { path: "public/App.js", content: "x".repeat(26001) },
  ]);
  assert.equal(oversized.status, 413);
  assert.equal(called, false);
});

test("Workers AI proposal validates generated JSON and returns no change on malformed output", async () => {
  const result = await proposeFromSnapshot({
    NASH_ALLOW_PAID_EVOLUTION: "true",
    AI: { async run() { return { response: "not-json" }; } },
  }, "Melhorar documentação", [
    { path: "README.md", content: "# NASH" },
  ]);
  assert.equal(result.status, 502);
  assert.match(result.error, /JSON válida/);
});

test("Workers AI proposal blocks model attempts to edit workflows", async () => {
  const result = await proposeFromSnapshot({
    NASH_ALLOW_PAID_EVOLUTION: "true",
    AI: {
      async run() {
        return { response: JSON.stringify({
          title: "Alterar workflow",
          summary: "Tentativa proibida.",
          files: [{
            path: ".github/workflows/nash-evolve.yml",
            reason: "Mudar permissões.",
            content: "permissions: write",
          }],
        }) };
      },
    },
  }, "Modificar workflow", [
    { path: "README.md", content: "# NASH" },
  ]);
  assert.equal(result.status, 422);
});


const evolutionWorkflow = await readFile(new URL("../.github/workflows/nash-evolve.yml", import.meta.url), "utf8");

test("supervised OIDC workflow defaults to a no-inference validation path", () => {
  assert.match(evolutionWorkflow, /validate_only:[\s\S]*?default: true[\s\S]*?type: boolean/);
  assert.match(evolutionWorkflow, /process\.env\.VALIDATE_ONLY === "true"/);
  assert.match(evolutionWorkflow, /OIDC identity accepted by NASH Worker/);
  assert.match(evolutionWorkflow, /GITHUB_EVOLUTION_TOKEN/);
  assert.match(evolutionWorkflow, /id-token:\s*write/);
  assert.equal((evolutionWorkflow.match(/if:\s+\$\{\{\s*inputs\.validate_only != true\s*\}\}/g) || []).length, 3);
});
