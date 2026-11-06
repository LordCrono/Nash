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
      env: { AI: { run: async (name, input) => { model = name; assert.equal(input.prompt, "abstract cover art"); return { image: "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==" }; } } },
      buildNashPlan: () => ({}),
      probeComputePlan: async () => ({}),
    },
  );
  assert.equal(result.status, "completed");
  assert.equal(model, "@cf/black-forest-labs/flux-1-schnell");
  assert.equal(result.output.executor, "cloudflare-workers-ai");
  assert.equal(result.output.dataUri, "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==");
});

test("image.generate rejects non-image base64 payloads instead of reporting false success", async () => {
  const result = await dispatchTool(
    { toolId: "image.generate", input: { prompt: "abstract cover art", engine: "auto" } },
    {
      env: { AI: { run: async () => ({ image: "aGVsbG8=" }) } },
      buildNashPlan: () => ({}),
      probeComputePlan: async () => ({}),
    },
  );
  assert.equal(result.status, "failed");
  assert.equal(result.output, null);
  assert.equal(result.error.code, "EXECUTOR_FAILED");
});

test("image.generate detects PNG and WebP signatures instead of forcing JPEG MIME", async () => {
  const fixtures = [
    ["image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")],
    ["image/webp", Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]).toString("base64")],
  ];
  for (const [mimeType, image] of fixtures) {
    const result = await dispatchTool(
      { toolId: "image.generate", input: { prompt: "abstract cover art", engine: "auto" } },
      {
        env: { AI: { run: async () => ({ image }) } },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
      },
    );
    assert.equal(result.status, "completed");
    assert.equal(result.output.mimeType, mimeType);
    assert.ok(result.output.dataUri.startsWith("data:" + mimeType + ";base64,"));
  }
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

test("comfyui.status reports provider-side workflow failures instead of false completion", async () => {
  const originalFetch = globalThis.fetch;
  const promptId = "12345678-1234-1234-1234-123456789012";
  globalThis.fetch = async () => new Response(JSON.stringify({
    [promptId]: { status: { status_str: "error", completed: true }, outputs: {} },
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
    assert.equal(result.status, "failed");
    assert.equal(result.output.state, "failed");
    assert.equal(result.output.error, "ComfyUI workflow failed.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("comfyui.status does not report completion when history has no output files", async () => {
  const originalFetch = globalThis.fetch;
  const promptId = "12345678-1234-1234-1234-123456789012";
  globalThis.fetch = async () => new Response(JSON.stringify({
    [promptId]: { status: { status_str: "running", completed: false }, outputs: {} },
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
    assert.equal(result.status, "pending");
    assert.equal(result.output.state, "unknown");
    assert.deepEqual(result.output.outputs, []);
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


test("mission.run preserves a pending step without marking it failed", async () => {
  const originalFetch = globalThis.fetch;
  const promptId = "12345678-1234-1234-1234-123456789012";
  const checkpoints = [];
  globalThis.fetch = async () => new Response("{}", {
    status: 200, headers: { "content-type": "application/json" },
  });
  try {
    const result = await dispatchTool(
      { toolId: "mission.run", input: { steps: [{ toolId: "comfyui.status", input: { promptId } }] } },
      {
        env: { COMFYUI_BASE_URL: "https://comfy.example.com", COMFYUI_API_TOKEN: "0123456789abcdef" },
        buildNashPlan: () => ({}),
        probeComputePlan: async () => ({}),
        onCheckpoint: async checkpoint => checkpoints.push(checkpoint),
      },
    );
    assert.equal(result.status, "pending");
    assert.equal(result.output.pending, true);
    assert.equal(checkpoints.at(-1).status, "pending");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("mission.resume rechecks a pending status step without replaying completed work", async () => {
  const originalFetch = globalThis.fetch;
  const runId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const promptId = "12345678-1234-1234-1234-123456789012";
  let historyReads = 0;
  let providerFetches = 0;
  globalThis.fetch = async () => {
    providerFetches += 1;
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const previous = {
    runId,
    toolId: "mission.run",
    status: "pending",
    input: { steps: [
      { toolId: "core.plan", input: { command: "preserve this completed result" } },
      { toolId: "comfyui.status", input: { promptId } },
    ] },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 0, toolId: "core.plan", runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "completed", result: { preserved: true } },
      { stage: "step_finished", stepIndex: 1, toolId: "comfyui.status", status: "pending" },
    ],
  };
  const env = {
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
    NASH_MEMORY: {
      idFromName: () => "nash-owner-memory",
      get: () => ({
        fetch: async (input, init = {}) => {
          const path = new URL(input).pathname;
          if (path === "/tool-runs/lease" && init.method === "POST") return new Response(JSON.stringify({ claimed: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs/lease" && init.method === "DELETE") return new Response(JSON.stringify({ released: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs" && !init.method) {
            historyReads += 1;
            return new Response(JSON.stringify({ runs: [previous] }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("{}", { status: 404 });
        },
      }),
    },
  };
  let buildCalls = 0;
  try {
    const result = await dispatchTool(
      { toolId: "mission.resume", input: { runId } },
      { env, buildNashPlan: () => { buildCalls += 1; return {}; }, probeComputePlan: async () => ({}), createId: () => "ffffffff-ffff-4fff-8fff-ffffffffffff" },
    );
    assert.equal(result.status, "pending");
    assert.equal(result.output.resumedFromStep, 1);
    assert.equal(buildCalls, 0, "completed step must not be replayed");
    assert.equal(historyReads, 2, "history must be read before and after acquiring the lease");
    assert.equal(providerFetches, 1, "the pending ComfyUI step should be checked once");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("mission.resume reports an already completed mission without rejecting or replaying it", async () => {
  const runId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const completedRun = {
    runId,
    toolId: "mission.run",
    status: "completed",
    input: { steps: [
      { toolId: "core.plan", input: { command: "first completed step" } },
      { toolId: "delta.plan", input: { mode: "direct", objective: "second completed step" } },
    ] },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 0, toolId: "core.plan", status: "completed", result: { first: true } },
      { stage: "step_finished", stepIndex: 1, toolId: "delta.plan", status: "completed", result: { second: true } },
    ],
  };
  const env = {
    NASH_MEMORY: {
      idFromName: () => "nash-owner-memory",
      get: () => ({
        fetch: async (input, init = {}) => {
          const path = new URL(input).pathname;
          if (path === "/tool-runs/lease" && init.method === "POST") return new Response(JSON.stringify({ claimed: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs/lease" && init.method === "DELETE") return new Response(JSON.stringify({ released: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs" && !init.method) return new Response(JSON.stringify({ runs: [completedRun] }), { status: 200, headers: { "content-type": "application/json" } });
          return new Response("{}", { status: 404 });
        },
      }),
    },
  };
  let executionCalls = 0;
  const result = await dispatchTool(
    { toolId: "mission.resume", input: { runId } },
    { env, buildNashPlan: () => { executionCalls += 1; return {}; }, probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.completed, true);
  assert.equal(result.output.resumedFromStep, 2);
  assert.equal(executionCalls, 0, "completed steps must never be replayed");
});

test("mission.resume follows continuation records and preserves progress across repeated resumptions", async () => {
  const originalFetch = globalThis.fetch;
  const rootRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const continuationRunId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const secondContinuationRunId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const activeResumeRunId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const firstPromptId = "12345678-1234-1234-1234-123456789012";
  const secondPromptId = "22345678-1234-1234-1234-123456789012";
  const thirdPromptId = "32345678-1234-1234-1234-123456789012";
  const fetchedUrls = [];
  globalThis.fetch = async input => {
    fetchedUrls.push(String(input));
    return new Response("{}", {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  const root = {
    runId: rootRunId,
    toolId: "mission.run",
    status: "pending",
    input: { steps: [
      { toolId: "core.plan", input: { command: "already completed" } },
      { toolId: "comfyui.status", input: { promptId: firstPromptId } },
      { toolId: "comfyui.status", input: { promptId: secondPromptId } },
      { toolId: "comfyui.status", input: { promptId: thirdPromptId } },
      { toolId: "comfyui.status", input: { promptId: "42345678-1234-1234-1234-123456789012" } },
    ] },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 0, toolId: "core.plan", status: "completed", result: { preserved: true } },
      { stage: "step_finished", stepIndex: 1, toolId: "comfyui.status", status: "pending" },
    ],
  };
  const continuation = {
    runId: continuationRunId,
    toolId: "mission.resume",
    status: "pending",
    input: { runId: rootRunId },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 1, toolId: "comfyui.status", status: "completed", result: { state: "completed" } },
      { stage: "step_finished", stepIndex: 2, toolId: "comfyui.status", status: "pending" },
    ],
  };
  const secondContinuation = {
    runId: secondContinuationRunId,
    toolId: "mission.resume",
    status: "pending",
    input: { runId: continuationRunId },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 2, toolId: "comfyui.status", status: "completed", result: { state: "completed" } },
      { stage: "step_finished", stepIndex: 3, toolId: "comfyui.status", status: "pending" },
    ],
  };
  const thirdContinuation = {
    runId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    toolId: "mission.resume",
    status: "pending",
    input: { runId: secondContinuationRunId },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      { stage: "step_finished", stepIndex: 3, toolId: "comfyui.status", status: "completed", result: { state: "completed" } },
      { stage: "step_finished", stepIndex: 4, toolId: "comfyui.status", status: "pending" },
    ],
  };
  const activeResumeRun = {
    runId: activeResumeRunId,
    toolId: "mission.resume",
    status: "running",
    input: { runId: continuationRunId },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [],
  };
  let historyReads = 0;
  const env = {
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
    NASH_MEMORY: {
      idFromName: () => "nash-owner-memory",
      get: () => ({
        fetch: async (input, init = {}) => {
          const path = new URL(input).pathname;
          if (path === "/tool-runs/lease" && init.method === "POST") return new Response(JSON.stringify({ claimed: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs/lease" && init.method === "DELETE") return new Response(JSON.stringify({ released: true }), { status: 200, headers: { "content-type": "application/json" } });
          if (path === "/tool-runs" && !init.method) {
            historyReads += 1;
            const runs = [root, continuation, secondContinuation, activeResumeRun];
            if (historyReads >= 2) runs.push(thirdContinuation);
            return new Response(JSON.stringify({ runs }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("{}", { status: 404 });
        },
      }),
    },
  };
  let buildCalls = 0;
  try {
    const result = await dispatchTool(
      { toolId: "mission.resume", input: { runId: continuationRunId } },
      { env, buildNashPlan: () => { buildCalls += 1; return {}; }, probeComputePlan: async () => ({}) },
    );
    assert.equal(result.status, "pending");
    assert.equal(result.output.resumedFromStep, 4);
    assert.equal(historyReads, 2, "history must be reloaded after acquiring the mission lease");
    assert.equal(buildCalls, 0, "completed steps from the root and refreshed continuation must not be replayed");
    assert.equal(fetchedUrls.length, 1, "only the latest pending step should be rechecked");
    assert.ok(fetchedUrls[0].includes("42345678-1234-1234-1234-123456789012"), "the checkpoint written before the previous lease release must be resumed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("mission.resume leases prevent two workers from replaying the same pending step", async () => {
  const originalFetch = globalThis.fetch;
  const rootRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const promptId = "12345678-1234-1234-1234-123456789012";
  const root = {
    runId: rootRunId,
    toolId: "mission.run",
    status: "pending",
    input: { steps: [{ toolId: "comfyui.status", input: { promptId } }] },
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [{ stage: "step_finished", stepIndex: 0, toolId: "comfyui.status", status: "pending" }],
  };
  let leaseOwner = null;
  let leaseRenewals = 0;
  let releases = 0;
  let signalStarted;
  const stepStarted = new Promise(resolve => { signalStarted = resolve; });
  const memoryStub = {
    async fetch(input, init = {}) {
      const url = new URL(input);
      if (url.pathname === "/tool-runs" && !init.method) {
        return new Response(JSON.stringify({ runs: [root] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.pathname === "/tool-runs/lease" && init.method === "POST") {
        const body = JSON.parse(init.body);
        if (leaseOwner && leaseOwner !== body.leaseId) return new Response(JSON.stringify({ claimed: false }), { status: 409, headers: { "content-type": "application/json" } });
        leaseOwner = body.leaseId;
        leaseRenewals += 1;
        return new Response(JSON.stringify({ claimed: true }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.pathname === "/tool-runs/lease" && init.method === "DELETE") {
        const body = JSON.parse(init.body);
        if (leaseOwner === body.leaseId) { leaseOwner = null; releases++; return new Response(JSON.stringify({ released: true }), { status: 200 }); }
        return new Response(JSON.stringify({ released: false }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    },
  };
  const env = {
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
    NASH_MEMORY: { idFromName: () => "nash-owner-memory", get: () => memoryStub },
  };
  globalThis.fetch = async () => {
    signalStarted();
    await new Promise(resolve => setTimeout(resolve, 60));
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const firstPromise = dispatchTool(
      { toolId: "mission.resume", input: { runId: rootRunId } },
      { env, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
    );
    await stepStarted;
    const second = await dispatchTool(
      { toolId: "mission.resume", input: { runId: rootRunId } },
      { env, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
    );
    assert.equal(second.status, "failed");
    assert.equal(leaseOwner !== null, true);
    const first = await firstPromise;
    assert.equal(first.status, "pending");
    assert.equal(leaseOwner, null);
    assert.ok(leaseRenewals >= 2, "the active owner should renew its lease at mission checkpoints");
    assert.equal(releases, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("missions reject paid or externally metered media execution without a human approval flow", () => {
  for (const toolId of [
    "image.generate",
    "comfyui.generate",
    "voice.realtime",
    "audio.transcribe",
    "audio.synthesize",
    "video.submit",
  ]) {
    const result = validateToolRequest({
      toolId: "mission.run",
      input: { steps: [{ toolId, input: { prompt: "test", confirmed: true } }] },
    });
    assert.equal(result.valid, false, toolId);
    assert.match(result.error, /ferramenta não permitida/);
  }

  for (const toolId of ["comfyui.status", "video.status", "video.retrieve", "network.fetch", "compute.inspect"]) {
    const result = validateToolRequest({
      toolId: "mission.run",
      input: { steps: [{ toolId, input: {} }] },
    });
    assert.equal(result.valid, true, toolId);
  }
});


test("mission.run refuses to advance when a completed executor returns empty evidence", async () => {
  const checkpoints = [];
  const result = await dispatchTool(
    { toolId: "mission.run", input: { steps: [{ toolId: "compute.inspect", input: {} }] } },
    {
      env: {},
      buildNashPlan: () => ({ plan: "ready" }),
      probeComputePlan: async () => ({}),
      onCheckpoint: async checkpoint => checkpoints.push(checkpoint),
    },
  );
  assert.equal(result.status, "failed");
  assert.equal(result.output.completed, false);
  assert.equal(result.output.steps[0].status, "failed");
  assert.equal(result.output.steps[0].error.code, "MISSION_EVIDENCE_MISSING");
  assert.equal(checkpoints.at(-1).status, "failed");
  assert.equal(checkpoints.at(-1).result, null);
});

test("mission.run advances when a completed executor returns structured evidence", async () => {
  const result = await dispatchTool(
    { toolId: "mission.run", input: { steps: [{ toolId: "compute.inspect", input: {} }] } },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({ plan: "ready" }) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.completed, true);
  assert.equal(result.output.steps[0].status, "completed");
});


test("mission.run uses NASH SINGULARITY to order dependencies before executing and checkpointing", async () => {
  const checkpoints = [];
  const result = await dispatchTool(
    {
      toolId: "mission.run",
      input: {
        objective: "Executar uma missão priorizada sem quebrar dependências",
        steps: [
          {
            id: "publish",
            title: "Preparar entrega final",
            impact: 5, unlocks: 5, riskReduction: 4, effort: 2,
            dependsOn: ["inspect"], criticalBlocker: false,
            toolId: "delta.plan",
            input: { mode: "direct", objective: "Preparar a entrega após inspeção" },
          },
          {
            id: "inspect",
            title: "Validar pré-requisito",
            impact: 2, unlocks: 2, riskReduction: 5, effort: 3,
            dependsOn: [], criticalBlocker: true,
            toolId: "core.plan",
            input: { command: "Validar o pré-requisito da missão" },
          },
        ],
      },
    },
    {
      env: {},
      buildNashPlan: command => ({ status: "planned", intent: "task", command }),
      probeComputePlan: async () => ({}),
      onCheckpoint: async checkpoint => checkpoints.push(checkpoint),
      createId: () => "12345678-1234-1234-1234-123456789012",
    },
  );

  assert.equal(result.status, "completed");
  assert.equal(result.output.completed, true);
  assert.equal(result.output.priorityPlan.status, "completed");
  assert.deepEqual(result.output.priorityPlan.orderedTasks.map(task => task.id), ["inspect", "publish"]);
  assert.deepEqual(result.output.priorityPlan.orderedTasks.map(task => task.status), ["verified", "verified"]);
  assert.deepEqual(
    checkpoints.filter(item => item.stage === "step_started").map(item => item.toolId),
    ["core.plan", "delta.plan"],
  );
  assert.deepEqual(
    checkpoints.filter(item => item.stage === "step_finished").map(item => item.status),
    ["completed", "completed"],
  );
});

test("mission.run accepts the required priority fields without optional dependency flags", () => {
  const result = validateToolRequest({
    toolId: "mission.run",
    input: {
      objective: "Minimal priority contract",
      steps: [{
        id: "only", title: "One safe step", impact: 3, unlocks: 2,
        riskReduction: 2, effort: 1,
        toolId: "core.plan", input: { command: "Run one step" },
      }],
    },
  });
  assert.equal(result.valid, true);
});

test("mission.run rejects incomplete Singularity metadata and dependency cycles", () => {
  assert.equal(validateToolRequest({
    toolId: "mission.run",
    input: {
      objective: "invalid",
      steps: [{ toolId: "core.plan", input: { command: "x" } }],
    },
  }).valid, false);

  const cyclic = validateToolRequest({
    toolId: "mission.run",
    input: {
      objective: "cyclic",
      steps: [
        { id: "a", title: "A", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["b"], criticalBlocker: false, toolId: "core.plan", input: { command: "A" } },
        { id: "b", title: "B", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["a"], criticalBlocker: false, toolId: "core.plan", input: { command: "B" } },
      ],
    },
  });
  assert.equal(cyclic.valid, false);
});


test("mission.resume preserves NASH SINGULARITY ordering and the original objective", async () => {
  const rootRunId = "11111111-1111-4111-8111-111111111111";
  const rootRun = {
    runId: rootRunId,
    toolId: "mission.run",
    input: {
      objective: "Retomar sem trocar a identidade das etapas",
      steps: [
        {
          id: "compute", title: "Consultar executor", impact: 1, unlocks: 1, riskReduction: 1, effort: 1,
          dependsOn: [], criticalBlocker: false, toolId: "compute.inspect", input: {},
        },
        {
          id: "plan", title: "Planejamento já concluído", impact: 5, unlocks: 5, riskReduction: 5, effort: 1,
          dependsOn: [], criticalBlocker: false, toolId: "core.plan", input: { command: "Plano inicial" },
        },
      ],
    },
    status: "pending",
    timestamps: { startedAt: new Date().toISOString() },
    checkpoints: [
      {
        stage: "step_finished", stepIndex: 0, totalSteps: 2, toolId: "core.plan",
        status: "completed", runId: "33333333-3333-4333-8333-333333333333",
        result: { planId: "plan-1", summary: "Plano concluído antes da interrupção" },
      },
      {
        stage: "step_started", stepIndex: 1, totalSteps: 2, toolId: "compute.inspect",
        runId: "44444444-4444-4444-8444-444444444444",
      },
    ],
  };
  const memoryStub = {
    async fetch(url, init = {}) {
      if (String(url).endsWith("/tool-runs/lease")) {
        if (init.method === "POST") return new Response(JSON.stringify({ claimed: true }), { status: 200 });
        if (init.method === "DELETE") return new Response(JSON.stringify({ released: true }), { status: 200 });
      }
      if (String(url).endsWith("/tool-runs")) {
        return new Response(JSON.stringify({ runs: [rootRun] }), { status: 200 });
      }
      throw new Error("Unexpected memory route");
    },
  };
  const calls = { plan: 0, compute: 0 };
  const checkpoints = [];
  const result = await dispatchTool(
    { toolId: "mission.resume", input: { runId: rootRunId } },
    {
      env: { NASH_MEMORY: { idFromName: () => "owner-memory", get: () => memoryStub } },
      buildNashPlan: command => {
        calls.plan++;
        return { status: "planned", intent: "task", command };
      },
      probeComputePlan: async () => {
        calls.compute++;
        return { executors: [{ id: "test-executor", available: true }] };
      },
      createId: () => "55555555-5555-4555-8555-555555555555",
      onCheckpoint: async checkpoint => checkpoints.push(checkpoint),
    },
  );

  assert.equal(result.status, "completed");
  assert.equal(result.output.resumedFromStep, 1);
  assert.equal(calls.plan, 0, "the checkpointed priority-first step must not be repeated");
  assert.equal(calls.compute, 1, "the next priority-ordered step must resume");
  assert.equal(checkpoints.find(item => item.stage === "step_started")?.toolId, "compute.inspect");
});
