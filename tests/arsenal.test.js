import test from "node:test";
import assert from "node:assert/strict";
import { buildNashArsenal } from "../src/arsenal.js";

test("NASH arsenal always exposes the original 33 numbered capabilities", () => {
  const result = buildNashArsenal({});
  assert.equal(result.total, 33);
  assert.deepEqual(result.capabilities.map(item => item.number), Array.from({ length: 33 }, (_, index) => String(index + 1).padStart(2, "0")));
  assert.equal(result.capabilities[0].id, "auth.session");
  assert.equal(result.capabilities[32].id, "compute.gpu-failover");
});

test("NASH arsenal reports connected resources without exposing secret values", () => {
  const result = buildNashArsenal({
    OPENROUTER_API_KEY: "provider-secret-do-not-return",
    AI: { run() {} },
    NASH_MEMORY: { get() {} },
    NASH_R2: { put() {}, get() {}, list() {}, delete() {} },
    COMFYUI_BASE_URL: "https://gpu.example.com",
    COMFYUI_API_TOKEN: "comfy-token-do-not-return",
    COMFYUI_CHECKPOINT: "model.safetensors",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "google-secret-do-not-return",
    GOOGLE_REDIRECT_URI: "https://nash.example/callback",
    NASH_MCP_PUBLIC_URL: "https://nash.example/mcp",
    NASH_OAUTH_ISSUER: "https://auth.example/",
    NASH_MCP_AUDIENCE: "https://nash.example/",
    GITHUB_EVOLUTION_TOKEN: "github-secret-do-not-return",
    OPENAI_API_KEY: "openai-secret-do-not-return",
    // Neon Managed Auth is only advertised when the OTP rate limiter is
    // bound alongside memory (see isNeonAuthConfigured).
    LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) },
  }, {
    gpuFailoverReady: true,
    executors: [{ id: "comfyui", canExecuteNow: true }, { id: "comfyui-secondary", canExecuteNow: true }],
  });
  assert.equal(result.capabilities[0].status, "available");
  assert.equal(result.capabilities[2].status, "configured_unverified");
  assert.equal(result.capabilities[10].status, "available");
  assert.equal(result.capabilities[26].status, "available");
  assert.equal(result.capabilities[32].status, "available");
  assert.equal(JSON.stringify(result).includes("do-not-return"), false);
});

test("NASH arsenal recognizes Neon Managed Auth without legacy password secrets", () => {
  const result = buildNashArsenal({
    NASH_MEMORY: { get() {} },
    // Neon Managed Auth is only advertised when the OTP rate limiter is
    // bound alongside memory (see isNeonAuthConfigured).
    LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) },
  });
  assert.equal(result.capabilities[0].status, "available");
  assert.match(result.capabilities[0].reason, /Neon Managed Auth/);
});

test("NASH arsenal keeps unsupported capabilities explicit and does not promise unlimited compute", () => {
  const result = buildNashArsenal({});
  const byId = Object.fromEntries(result.capabilities.map(item => [item.id, item]));
  assert.equal(byId["compute.colab"].status, "manual_session_only");
  assert.equal(byId["browser.system.control"].status, "not_implemented");
  assert.equal(byId["tasks.checkpoint-resume"].status, "blocked");
  assert.equal(result.policy.noQuotaBypass, true);
  assert.equal(result.policy.noAccountRotation, true);
  assert.equal(result.policy.paidExecutionRequiresExplicitApproval, true);
});
