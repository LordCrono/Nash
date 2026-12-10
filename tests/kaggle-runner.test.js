import test from "node:test";
import assert from "node:assert/strict";
import { isKaggleRunnerConfigured, submitKaggleKernel } from "../src/kaggle-runner.js";

const env = { KAGGLE_API_TOKEN: "KGAT_test_token_that_is_long_enough_123456" };
const input = {
  slug: "smoky/nash-comfyui-runner",
  title: "NASH ComfyUI Runner",
  script: "print('NASH runner bootstrap')",
  machineShape: "NvidiaTeslaT4",
};

test("Kaggle runner reports configuration without exposing credentials", () => {
  assert.equal(isKaggleRunnerConfigured(env), true);
  assert.equal(isKaggleRunnerConfigured({ KAGGLE_API_TOKEN: "short" }), false);
  assert.equal(isKaggleRunnerConfigured({}), false);
});

test("Kaggle runner refuses invalid input before making a request", async () => {
  const result = await submitKaggleKernel(env, { ...input, slug: "../public/kernel" });
  assert.equal(result.status, 400);
  assert.equal(result.blocked, true);
  const shortTitle = await submitKaggleKernel(env, { ...input, title: "NASH" });
  assert.equal(shortTitle.status, 400);
});

test("Kaggle runner submits a private script with bearer auth", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let observed;
  globalThis.fetch = async (url, options) => {
    observed = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ versionNumber: 7, kernelId: 12345 }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  const result = await submitKaggleKernel(env, input);
  assert.equal(result.submitted, true);
  assert.equal(result.state, "submitted");
  assert.equal(result.version, 7);
  assert.equal(result.kernelId, 12345);
  assert.equal(observed.url, "https://www.kaggle.com/api/v1/kernels/push");
  assert.equal(observed.options.headers.authorization, "Bearer " + env.KAGGLE_API_TOKEN);
  assert.equal(observed.body.language, "python");
  assert.equal(observed.body.kernelType, "script");
  assert.equal(observed.body.isPrivate, true);
  assert.equal(observed.body.enableInternet, true);
  assert.equal(observed.body.machineShape, "NvidiaTeslaT4");
  assert.equal("enableGpu" in observed.body, false);
  assert.equal("accelerator" in observed.body, false);
  assert.equal("is_private" in observed.body, false);
  assert.equal("machine_shape" in observed.body, false);
  assert.equal(observed.body.text, input.script);
  assert.equal(JSON.stringify(result).includes(env.KAGGLE_API_TOKEN), false);
});

test("Kaggle runner refuses non-T4 accelerators", async () => {
  for (const machineShape of ["NvidiaL4", "NvidiaL4X1", "NvidiaTeslaA100"]) {
    const result = await submitKaggleKernel(env, { ...input, machineShape });
    assert.equal(result.status, 400);
    assert.equal(result.blocked, true);
  }
});

test("Kaggle runner classifies authorization failures as blocked", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response("unauthorized", { status: 401 });
  const result = await submitKaggleKernel(env, input);
  assert.equal(result.blocked, true);
  assert.equal(result.retryable, false);
});

test("Kaggle runner treats rate limits as retryable without looping", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });
  const result = await submitKaggleKernel(env, input);
  assert.equal(result.status, 429);
  assert.equal(result.retryable, true);
  assert.equal(result.blocked, false);
});

test("Kaggle runner blocks redirects and marks ambiguous timeouts", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } });
  const redirect = await submitKaggleKernel(env, input);
  assert.equal(redirect.retryable, false);
  globalThis.fetch = async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); };
  const timeout = await submitKaggleKernel(env, input);
  assert.equal(timeout.outcomeUnknown, true);
  assert.equal(timeout.retryable, true);
});

test("Kaggle runner rejects success responses without numeric execution identifiers", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ versionNumber: 7, kernelId: "not-a-number" }), { status: 200 });
  const result = await submitKaggleKernel(env, input);
  assert.equal(result.submitted, undefined);
  assert.equal(result.status, 502);
  assert.equal(result.retryable, false);
});
