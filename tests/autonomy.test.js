import test from "node:test";
import assert from "node:assert/strict";
import { AUTONOMOUS_TOOL_ALLOWLIST, buildAutonomyPrompt, parseAutonomyDecision, sanitizeToolResult, isMissionLikeRequest } from "../src/autonomy.js";

test("autonomy planner only advertises connected safe read-oriented tools", () => {
  const prompt = buildAutonomyPrompt({ tools: [
    { id: "network.fetch", name: "Network", input: ["url"], dispatch: "connected", availability: "available" },
    { id: "library.delete", name: "Delete", dispatch: "connected", availability: "available" },
    { id: "google.gmail.search", name: "Gmail", input: ["query"], dispatch: "connected", availability: "blocked" },
  ] });
  assert.match(prompt, /network.fetch/);
  assert.doesNotMatch(prompt, /library.delete/);
  assert.doesNotMatch(prompt, /google.gmail.search/);
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.includes("network.fetch"));
});

test("planner accepts a valid safe tool decision and rejects destructive tools", () => {
  const valid = parseAutonomyDecision(JSON.stringify({
    action: "tool", toolId: "network.fetch", input: { url: "https://api.github.com" }, reason: "Consultar fonte pública"
  }));
  assert.equal(valid.valid, true);
  assert.equal(valid.toolId, "network.fetch");
  const invalid = parseAutonomyDecision(JSON.stringify({
    action: "tool", toolId: "library.delete", input: { assetId: "00000000-0000-4000-8000-000000000000", confirmed: true }, reason: "Excluir"
  }));
  assert.equal(invalid.valid, false);
});

test("planner can select Force Delta with a validated engineering goal", () => {
  const decision = parseAutonomyDecision(JSON.stringify({
    action: "tool", toolId: "delta.plan", input: { goal: "Audite o executor e identifique falhas", mode: "auto" },
    reason: "Aplicar engenharia reversa"
  }));
  assert.equal(decision.valid, true);
  assert.equal(decision.toolId, "delta.plan");
});

test("planner accepts a no-tool decision and rejects malformed contracts", () => {
  assert.deepEqual(parseAutonomyDecision('{"action":"respond","reason":"Conversa simples"}'), {
    valid: true, action: "respond", reason: "Conversa simples"
  });
  assert.equal(parseAutonomyDecision("not json").valid, false);
  assert.equal(parseAutonomyDecision('{"action":"tool","toolId":"unknown","input":{},"reason":"x"}').valid, false);
});

test("tool results are bounded and redact credential-like fields", () => {
  const result = sanitizeToolResult({ accessToken: "hidden", summary: "ok", body: "x".repeat(7000) });
  assert.doesNotMatch(result, /hidden/);
  assert.ok(result.length < 1500);
});

test("mission intent detector avoids treating ordinary conversation as a mission", () => {
  assert.equal(isMissionLikeRequest("Oi Nash, tudo bem?"), false);
  assert.equal(isMissionLikeRequest("Pesquise a documentação oficial da Cloudflare"), true);
});
