import test from "node:test";
import assert from "node:assert/strict";
import { buildComputePlan, normalizePublicHttpsBase, probeComputePlan } from "../src/compute.js";

test("compute plan selects Workers AI only when its binding is callable", () => {
  const ready = buildComputePlan({ AI: { run() {} } });
  assert.equal(ready.mode, "planning_only");
  assert.equal(ready.selectedExecutor, "cloudflare-workers-ai");
  assert.equal(ready.executors[0].canExecuteNow, true);
  const unavailable = buildComputePlan({});
  assert.equal(unavailable.selectedExecutor, null);
  assert.equal(unavailable.executors[0].status, "unavailable");
});

test("ComfyUI endpoint accepts only public HTTPS origins without embedded credentials", () => {
  assert.equal(normalizePublicHttpsBase("https://gpu.example.com/comfy/"), "https://gpu.example.com/comfy");
  for (const value of [
    "http://gpu.example.com", "https://localhost:8188", "https://127.0.0.1",
    "https://10.0.0.2", "https://192.168.1.10", "https://172.16.0.1", "https://gpu.local", "https://user:pass@gpu.example.com",
    "https://gpu.example.com?token=secret", "not a url",
  ]) assert.equal(normalizePublicHttpsBase(value), null);
});

test("configured ComfyUI is not falsely advertised as executable", () => {
  const plan = buildComputePlan({ COMFYUI_BASE_URL: "https://gpu.example.com" });
  const comfy = plan.executors.find(item => item.id === "comfyui");
  assert.equal(comfy.status, "configured_not_connected");
  assert.equal(comfy.canExecuteNow, false);
  assert.equal(comfy.endpointHost, "gpu.example.com");
});

test("Colab remains an authorized manual session, never an account-rotation strategy", () => {
  const plan = buildComputePlan({});
  const colab = plan.executors.find(item => item.id === "google-colab");
  assert.equal(colab.status, "manual_session_only");
  assert.equal(colab.canExecuteNow, false);
  assert.equal(plan.policy.createAccountsToEvadeLimits, false);
  assert.equal(plan.policy.useAuthorizedSessionsOnly, true);
});

test("compute manager health-checks ComfyUI and enables image failover only when both engines respond", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    assert.equal(init.headers.authorization, "Bearer test-comfy-token-123456");
    return new Response("{}", { status: 200 });
  };
  try {
    const plan = await probeComputePlan({
      AI: { run() {} },
      COMFYUI_BASE_URL: "https://gpu.example.com",
      COMFYUI_API_TOKEN: "test-comfy-token-123456",
    });
    assert.equal(plan.mode, "dispatch_enabled");
    assert.equal(plan.failoverReady, false);
    assert.equal(plan.imageFallbackReady, true);
    assert.deepEqual(plan.failoverCapabilities, []);
    assert.equal(plan.executors.find(item => item.id === "comfyui").status, "available");
  } finally { globalThis.fetch = originalFetch; }
});

test("compute manager reports ComfyUI unhealthy and disables failover on failed health checks", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("unavailable", { status: 503 });
  try {
    const plan = await probeComputePlan({
      AI: { run() {} },
      COMFYUI_BASE_URL: "https://unhealthy-gpu.example.com",
      COMFYUI_API_TOKEN: "test-comfy-token-123456",
    });
    assert.equal(plan.mode, "dispatch_enabled");
    assert.equal(plan.failoverReady, false);
    assert.equal(plan.executors.find(item => item.id === "comfyui").status, "unavailable");
  } finally { globalThis.fetch = originalFetch; }
});

test("Compute Manager marks GPU failover ready only with two independent healthy ComfyUI endpoints", async () => {
  const originalFetch = globalThis.fetch;
  const hosts = [];
  globalThis.fetch = async url => {
    hosts.push(new URL(String(url)).host);
    return new Response("{}", { status: 200 });
  };
  try {
    const plan = await probeComputePlan({
      COMFYUI_BASE_URL: "https://gpu-a.example.com",
      COMFYUI_API_TOKEN: "test-primary-token-123456",
      COMFYUI_SECONDARY_BASE_URL: "https://gpu-b.example.com",
      COMFYUI_SECONDARY_API_TOKEN: "test-secondary-token-123456",
    });
    assert.equal(plan.gpuFailoverReady, true);
    assert.equal(plan.failoverReady, true);
    assert.deepEqual(hosts.sort(), ["gpu-a.example.com", "gpu-b.example.com"]);
  } finally { globalThis.fetch = originalFetch; }
});


test("compute manager reuses a short-lived health probe instead of repeating network calls", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("{}", { status: 200 });
  };
  try {
    const env = {
      COMFYUI_BASE_URL: "https://cache-check.example.com",
      COMFYUI_API_TOKEN: "cache-check-token-123456",
    };
    const first = await probeComputePlan(env);
    const second = await probeComputePlan(env);
    assert.equal(first.executors.find(item => item.id === "comfyui").status, "available");
    assert.equal(second.executors.find(item => item.id === "comfyui").status, "available");
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});
