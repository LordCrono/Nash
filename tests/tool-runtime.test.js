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

test("recurring schedule tool validates intervals and creates durable schedules", async () => {
  assert.equal(validateToolRequest({ toolId: "schedules.manage", input: { action: "create", title: "Diário", task: "Resumir progresso", intervalMs: 86400000 } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "schedules.manage", input: { action: "create", title: "Diário", task: "Resumir", intervalMs: 1000 } }).valid, false);
  let record = { schedules: [], version: 0 };
  const stub = { async fetch(_url, init = {}) {
    if (!init.method || init.method === "GET") return new Response(JSON.stringify(record));
    const body = JSON.parse(init.body);
    record = { schedules: [...record.schedules, { id: "00000000-0000-4000-8000-000000000001", ...body.schedule, enabled: true }], version: record.version + 1 };
    return new Response(JSON.stringify(record));
  } };
  const result = await dispatchTool(
    { toolId: "schedules.manage", input: { action: "create", title: "Diário", task: "Resumir progresso", intervalMs: 86400000 } },
    { env: { NASH_MEMORY: { idFromName: () => "owner", get: () => stub } }, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.created, true);
  assert.equal(result.output.schedule.id, "00000000-0000-4000-8000-000000000001");
});

test("notification tool validates list/read actions and dispatches persistent operations", async () => {
  assert.equal(validateToolRequest({ toolId: "notifications.manage", input: { action: "list" } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "notifications.manage", input: { action: "mark_read", id: "00000000-0000-4000-8000-000000000001" } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "notifications.manage", input: { action: "mark_read", id: "bad" } }).valid, false);
  let record = { notifications: [{ id: "00000000-0000-4000-8000-000000000001", title: "Concluída", readAt: null }], unreadCount: 1, version: 1 };
  const stub = { async fetch(_url, init = {}) {
    if (!init.method || init.method === "GET") return Response.json(record);
    const body = JSON.parse(init.body);
    record = { ...record, notifications: record.notifications.map(item => item.id === body.id || body.all ? { ...item, readAt: "2026-01-01T00:00:00.000Z" } : item), unreadCount: 0, version: record.version + 1 };
    return Response.json(record);
  } };
  const result = await dispatchTool(
    { toolId: "notifications.manage", input: { action: "mark_all_read" } },
    { env: { NASH_MEMORY: { idFromName: () => "owner", get: () => stub } }, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.updated, true);
  assert.equal(result.output.unreadCount, 0);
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
