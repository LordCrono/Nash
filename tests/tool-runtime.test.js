import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool, normalizeToolResult, validateToolRequest, TOOL_CONTRACT_VERSION } from "../src/tool-runtime.js";

test("tool contracts reject malformed and oversized inputs", () => {
  assert.equal(validateToolRequest(null).valid, false);
  assert.equal(validateToolRequest({ toolId: "core.plan", input: { command: "" } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "core.plan", input: { command: "x".repeat(4001) } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "compute.inspect", input: { unexpected: true } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "comfyui.generate", input: { prompt: "cover" } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "comfyui.generate", input: { prompt: "cover", confirmed: true } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "comfyui.status", input: { promptId: "invalid" } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "comfyui.status", input: { promptId: "12345678-1234-1234-1234-123456789012" } }).valid, true);
});

test("central dispatcher executes the safe Core planning contract and normalizes output", async () => {
  const result = await dispatchTool(
    { toolId: "core.plan", input: { command: "planejar uma tarefa" } },
    {
      env: {},
      buildNashPlan: command => ({ intent: "task", command }),
      probeComputePlan: async () => ({}),
      createId: () => "12345678-1234-1234-1234-123456789012",
    },
  );
  assert.equal(result.contractVersion, TOOL_CONTRACT_VERSION);
  assert.equal(result.status, "completed");
  assert.equal(result.output.intent, "task");
  assert.equal(result.runId, "12345678-1234-1234-1234-123456789012");
  assert.ok(result.timestamps.startedAt);
  assert.ok(result.timestamps.completedAt);
});

test("central dispatcher executes compute inspection and reports executor failures honestly", async () => {
  const inspected = await dispatchTool(
    { toolId: "compute.inspect", input: {} },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({ executors: [] }) },
  );
  assert.equal(inspected.status, "completed");
  assert.deepEqual(inspected.output, { executors: [] });

  const failed = await dispatchTool(
    { toolId: "compute.inspect", input: {} },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => { throw new Error("secret"); } },
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.error.code, "EXECUTOR_FAILED");
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
});

test("unknown creative tools remain explicitly unsupported until an executor is registered", async () => {
  const result = await dispatchTool(
    { toolId: "video.generate", input: { prompt: "abstract video" } },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "unsupported");
  assert.equal(result.error.code, "EXECUTOR_NOT_CONNECTED");
});

test("normalized tool results always expose the shared envelope", () => {
  const result = normalizeToolResult({
    runId: "run-1", toolId: "x.y", status: "invalid",
    error: { code: "INVALID_INPUT", message: "bad" },
    startedAt: "2026-01-01T00:00:00.000Z", completedAt: "2026-01-01T00:00:01.000Z",
  });
  assert.deepEqual(Object.keys(result), ["contractVersion", "runId", "toolId", "status", "output", "error", "timestamps"]);
});

test("image.generate invokes FLUX and returns a real image payload envelope", async () => {
  let model = "";
  const result = await dispatchTool(
    { toolId: "image.generate", input: { prompt: "abstract cover art", engine: "auto" } },
    {
      env: { AI: { run: async (name, input) => { model = name; assert.equal(input.prompt, "abstract cover art"); return { image: "aGVsbG8=" }; } } },
      buildNashPlan: () => ({}),
      probeComputePlan: async () => ({}),
    },
  );
  assert.equal(result.status, "completed");
  assert.equal(model, "@cf/black-forest-labs/flux-1-schnell");
  assert.equal(result.output.executor, "cloudflare-workers-ai");
  assert.equal(result.output.dataUri, "data:image/jpeg;base64,aGVsbG8=");
});

test("image.generate falls back from FLUX to a configured ComfyUI executor", async () => {
  const originalFetch = globalThis.fetch;
  let submitted = false;
  globalThis.fetch = async (url, options) => {
    submitted = String(url).endsWith("/prompt") && options.method === "POST";
    return new Response(JSON.stringify({ prompt_id: "12345678-1234-1234-1234-123456789012", number: 7 }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await dispatchTool(
      { toolId: "image.generate", input: { prompt: "dark skate cover", engine: "auto" } },
      {
        env: {
          AI: { run: async () => { throw new Error("quota exhausted"); } },
          COMFYUI_BASE_URL: "https://comfy.example.com",
          COMFYUI_API_TOKEN: "0123456789abcdef",
          COMFYUI_CHECKPOINT: "checkpoint.safetensors",
        },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
      },
    );
    assert.equal(submitted, true);
    assert.equal(result.status, "completed");
    assert.equal(result.output.executor, "comfyui");
    assert.equal(result.output.fallbackFrom, "cloudflare-workers-ai");
    assert.equal(result.output.promptId, "12345678-1234-1234-1234-123456789012");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("comfyui.generate submits only after explicit confirmation", async () => {
  const originalFetch = globalThis.fetch;
  let submitted = false;
  globalThis.fetch = async () => {
    submitted = true;
    return new Response(JSON.stringify({ prompt_id: "12345678-1234-1234-1234-123456789012" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await dispatchTool(
      { toolId: "comfyui.generate", input: { prompt: "motion poster", confirmed: true } },
      {
        env: {
          COMFYUI_BASE_URL: "https://comfy.example.com",
          COMFYUI_API_TOKEN: "0123456789abcdef",
          COMFYUI_CHECKPOINT: "checkpoint.safetensors",
        },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
      },
    );
    assert.equal(submitted, true);
    assert.equal(result.status, "completed");
    assert.equal(result.output.executor, "comfyui");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("comfyui.status retrieves persisted workflow completion and output metadata", async () => {
  const originalFetch = globalThis.fetch;
  const promptId = "12345678-1234-1234-1234-123456789012";
  globalThis.fetch = async () => new Response(JSON.stringify({
    [promptId]: { outputs: { "7": { images: [{ filename: "NASH_00001.png", subfolder: "", type: "output" }] } } },
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const result = await dispatchTool(
      { toolId: "comfyui.status", input: { promptId } },
      {
        env: { COMFYUI_BASE_URL: "https://comfy.example.com", COMFYUI_API_TOKEN: "0123456789abcdef" },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
      },
    );
    assert.equal(result.status, "completed");
    assert.equal(result.output.state, "completed");
    assert.equal(result.output.outputs[0].filename, "NASH_00001.png");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("central dispatcher executes an allowlisted public network read", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(String(url), "https://api.example.com/status");
    return new Response('{"connected":true}', { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await dispatchTool(
      { toolId: "network.fetch", input: { url: "https://api.example.com/status" } },
      {
        env: { NASH_NETWORK_ALLOWED_HOSTS: "api.example.com" },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
      },
    );
    assert.equal(result.status, "completed");
    assert.equal(result.output.scope, "public");
    assert.equal(result.output.body, '{"connected":true}');
  } finally { globalThis.fetch = originalFetch; }
});

test("central dispatcher refuses network destinations outside the owner allowlist", async () => {
  const result = await dispatchTool(
    { toolId: "network.fetch", input: { url: "https://unlisted.example.com/" } },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "EXECUTOR_FAILED");
});


test("code.sandbox validates source code and refuses arbitrary extra inputs", () => {
  assert.equal(validateToolRequest({ toolId: "code.sandbox", input: { code: "return 6 * 7;" } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "code.sandbox", input: { code: "" } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "code.sandbox", input: { code: "return 1;", env: true } }).valid, false);
});

test("central dispatcher routes code.sandbox to the isolated Worker Loader", async () => {
  let options;
  const result = await dispatchTool(
    { toolId: "code.sandbox", input: { code: "return 6 * 7;" } },
    {
      env: {
        LOADER: {
          load(value) {
            options = value;
            return { getEntrypoint() { return { async run() { return { result: 42, logs: [] }; } }; } };
          },
        },
      },
      buildNashPlan: () => ({}),
      probeComputePlan: async () => ({}),
      createId: () => "12345678-1234-1234-1234-123456789012",
    },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.result, 42);
  assert.equal(options.globalOutbound, null);
  assert.equal(options.limits.cpuMs, 50);
});


test("image.generate.gemini requires consent and returns the provider image envelope", async () => {
  const denied = await dispatchTool(
    { toolId: "image.generate.gemini", input: { prompt: "capa de álbum" } },
    { env: { GEMINI_API_KEY: "server-side-test-key-1234567890" }, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(denied.status, "invalid");

  const originalFetch = globalThis.fetch;
  const image = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  ]).toString("base64");
  globalThis.fetch = async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: image } }] } }],
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const result = await dispatchTool(
      { toolId: "image.generate.gemini", input: { prompt: "capa de álbum", confirmed: true } },
      {
        env: { GEMINI_API_KEY: "server-side-test-key-1234567890" },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
        createId: () => "12345678-1234-1234-1234-123456789012",
      },
    );
    assert.equal(result.status, "completed");
    assert.equal(result.output.provider, "google_gemini");
    assert.equal(result.output.modelName, "Nano Banana 2");
    assert.equal(result.output.estimatedCostUsd, 0.067);
    assert.match(result.output.dataUri, /^data:image\/png;base64,/);
    assert.doesNotMatch(JSON.stringify(result), /server-side-test-key/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
