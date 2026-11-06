import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromSnapshot } from "../src/evolver.js";

test("Workers AI proposal accepts only a bounded UI/docs snapshot", async () => {
  let captured;
  const env = {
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
  assert.equal(oversized.status, 400);
  assert.equal(called, false);
});

test("Workers AI proposal validates generated JSON and returns no change on malformed output", async () => {
  const result = await proposeFromSnapshot({
    AI: { async run() { return { response: "not-json" }; } },
  }, "Melhorar documentação", [
    { path: "README.md", content: "# NASH" },
  ]);
  assert.equal(result.status, 502);
  assert.match(result.error, /JSON válida/);
});

test("Workers AI proposal blocks model attempts to edit workflows", async () => {
  const result = await proposeFromSnapshot({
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
