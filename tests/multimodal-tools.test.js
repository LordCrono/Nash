import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool, validateToolRequest } from "../src/tool-runtime.js";

const promptId = "12345678-1234-1234-1234-123456789012";
const assetId = "12345678-1234-4234-8234-123456789012";
const baseDeps = { buildNashPlan: command => ({ intent: "plan", command }), probeComputePlan: async () => ({ executors: ["ready"] }) };

test("multimodal contracts validate audio, video, library, Google and mission inputs", () => {
  assert.equal(validateToolRequest({ toolId: "audio.transcribe", input: { assetId, confirmed: true } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "audio.synthesize", input: { text: "Olá", confirmed: true } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "video.submit", input: { workflow: { "1": { class_type: "LoadImage", inputs: {} } } } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "video.submit", input: { workflow: { "1": { class_type: "LoadImage", inputs: {} } }, confirmed: true } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "video.status", input: { promptId } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "library.delete", input: { assetId: promptId } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "library.delete", input: { assetId, confirmed: true } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "google.gmail.search", input: { query: "from:me" } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "mission.run", input: { steps: [{ toolId: "core.plan", input: { command: "planejar" } }] } }).valid, true);
  assert.equal(validateToolRequest({ toolId: "mission.run", input: { steps: [{ toolId: "shell.exec", input: {} }] } }).valid, false);
});

test("audio.synthesize returns an audio artifact through the shared dispatcher", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "content-type": "audio/mpeg" } });
  try {
    const result = await dispatchTool({ toolId: "audio.synthesize", input: { text: "Olá NASH", confirmed: true } }, { env: { OPENAI_API_KEY: "test-key" }, ...baseDeps });
    assert.equal(result.status, "completed");
    assert.equal(result.output.executor, "openai-tts");
    assert.equal(result.output.mimeType, "audio/mpeg");
    assert.match(result.output.dataUri, /^data:audio\/mpeg;base64,/);
  } finally { globalThis.fetch = originalFetch; }
});

test("audio.transcribe reads an audio asset from R2 and returns transcription text", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ text: "Teste de transcrição." }), { status: 200, headers: { "content-type": "application/json" } });
  const env = {
    OPENAI_API_KEY: "test-key",
    NASH_R2: { get: async () => ({ body: new Blob(["audio"]).stream(), size: 5, httpMetadata: { contentType: "audio/wav" }, customMetadata: { name: "voice.wav" } }) },
  };
  try {
    const result = await dispatchTool({ toolId: "audio.transcribe", input: { assetId, confirmed: true } }, { env, ...baseDeps });
    assert.equal(result.status, "completed");
    assert.equal(result.output.text, "Teste de transcrição.");
  } finally { globalThis.fetch = originalFetch; }
});

test("video submit, status and retrieval use ComfyUI workflow history", async () => {
  const originalFetch = globalThis.fetch;
  const workflow = { "1": { class_type: "LoadImage", inputs: {} } };
  globalThis.fetch = async url => {
    if (String(url).endsWith("/prompt")) return new Response(JSON.stringify({ prompt_id: promptId, number: 4 }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ [promptId]: { outputs: { "9": { videos: [{ filename: "nash.mp4", subfolder: "", type: "output" }] } } } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const env = { COMFYUI_BASE_URL: "https://comfy.example.com", COMFYUI_API_TOKEN: "0123456789abcdef" };
  try {
    const submitted = await dispatchTool({ toolId: "video.submit", input: { workflow, confirmed: true } }, { env, ...baseDeps });
    assert.equal(submitted.status, "pending");
    assert.equal(submitted.output.promptId, promptId);
    const status = await dispatchTool({ toolId: "video.status", input: { promptId } }, { env, ...baseDeps });
    assert.equal(status.output.state, "completed");
    const retrieved = await dispatchTool({ toolId: "video.retrieve", input: { promptId, file: { filename: "nash.mp4", subfolder: "", type: "output" } } }, { env, ...baseDeps });
    assert.equal(retrieved.status, "completed");
    assert.match(retrieved.output.downloadPath, /^\/api\/comfyui\/output\?/);
  } finally { globalThis.fetch = originalFetch; }
});

test("library.upload stores file bytes through the central dispatcher", async () => {
  let stored = null;
  const env = { NASH_R2: { put: async (key, bytes, options) => { stored = { key, bytes: [...bytes], options }; } } };
  const result = await dispatchTool(
    { toolId: "library.upload", input: { name: "cover.png", mimeType: "image/png" } },
    { env, ...baseDeps, assetBytes: new Uint8Array([1, 2, 3]) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.name, "cover.png");
  assert.equal(stored.bytes.length, 3);
  assert.equal(stored.options.httpMetadata.contentType, "image/png");
});

test("library list, read and confirmed delete use the R2 bucket", async () => {
  let deleted = false;
  const env = { NASH_R2: {
    list: async () => ({ objects: [{ key: "nash-assets/" + assetId, size: 4, customMetadata: { name: "a.wav" }, httpMetadata: { contentType: "audio/wav" } }], truncated: false }),
    get: async () => ({ body: new Blob(["data"]).stream(), size: 4, customMetadata: { name: "a.wav" }, httpMetadata: { contentType: "audio/wav" } }),
    head: async () => ({}),
    delete: async () => { deleted = true; },
  } };
  const listed = await dispatchTool({ toolId: "library.list", input: {} }, { env, ...baseDeps });
  assert.equal(listed.output.assets[0].id, assetId);
  const read = await dispatchTool({ toolId: "library.read", input: { assetId, confirmed: true } }, { env, ...baseDeps });
  assert.equal(read.output.name, "a.wav");
  const remove = await dispatchTool({ toolId: "library.delete", input: { assetId, confirmed: true } }, { env, ...baseDeps });
  assert.equal(remove.status, "completed");
  assert.equal(deleted, true);
});

test("mission.run persists a checkpoint before and after each sequential step", async () => {
  const checkpoints = [];
  let id = 0;
  const result = await dispatchTool({
    toolId: "mission.run",
    input: { steps: [
      { toolId: "core.plan", input: { command: "planejar um clipe" } },
      { toolId: "compute.inspect", input: {} },
    ] },
  }, {
    env: {}, ...baseDeps, createId: () => "run-" + (++id),
    onCheckpoint: async checkpoint => checkpoints.push(checkpoint),
  });
  assert.equal(result.status, "completed");
  assert.equal(result.output.completed, true);
  assert.equal(result.output.steps.length, 2);
  assert.equal(checkpoints.length, 4);
  assert.equal(checkpoints[0].stage, "step_started");
  assert.equal(checkpoints[1].stage, "step_finished");
  assert.equal(checkpoints[3].stepIndex, 1);
});

test("mission.run passes a prior ComfyUI prompt ID into the next step through a safe reference", async () => {
  const originalFetch = globalThis.fetch;
  const runId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const checkpoints = [];
  let historyCalls = 0;
  globalThis.fetch = async url => {
    if (String(url).endsWith("/prompt")) return new Response(JSON.stringify({ prompt_id: promptId }), { status: 200, headers: { "content-type": "application/json" } });
    historyCalls += 1;
    return new Response(JSON.stringify({ [promptId]: { outputs: { "9": { videos: [{ filename: "nash.mp4", subfolder: "", type: "output" }] } } } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const steps = [
    { toolId: "video.submit", input: { workflow: { "1": { class_type: "EmptyLatentVideo", inputs: {} } }, confirmed: true } },
    { toolId: "video.status", input: { promptId: { $ref: "steps.0.output.promptId" } } },
  ];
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
            return new Response(JSON.stringify({ runs: [{
              runId,
              toolId: "mission.run",
              status: "pending",
              input: { steps },
              timestamps: { startedAt: new Date().toISOString() },
              checkpoints,
            }] }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("{}", { status: 404 });
        },
      }),
    },
  };
  try {
    // Chamada única: o submit retorna "pending" e a missão interrompe na etapa 0;
    // a etapa 1 não executa antes da retomada.
    const started = await dispatchTool(
      { toolId: "mission.run", input: { steps } },
      { env, ...baseDeps, createId: () => runId, onCheckpoint: async checkpoint => checkpoints.push(checkpoint) },
    );
    assert.equal(started.status, "pending");
    assert.equal(started.output.pending, true);
    assert.equal(started.output.stoppedAt, 0);
    assert.equal(started.output.steps.length, 1);
    assert.equal(started.output.steps[0].output.promptId, promptId);
    assert.equal(historyCalls, 0, "a etapa 1 não pode executar antes da retomada");
    // Retomada: o submit pendente vira consulta de status e a etapa 1 recebe o promptId.
    const resumed = await dispatchTool(
      { toolId: "mission.resume", input: { runId } },
      { env, ...baseDeps, createId: () => "ffffffff-ffff-4fff-8fff-ffffffffffff" },
    );
    assert.equal(resumed.status, "completed");
    assert.equal(resumed.output.resumedFromStep, 0);
    assert.equal(resumed.output.output.completed, true);
    assert.equal(resumed.output.output.steps.length, 2);
    assert.equal(resumed.output.output.steps[1].output.promptId, promptId);
    assert.equal(historyCalls, 2, "a retomada consulta o status do submit e depois executa a etapa 1");
  } finally { globalThis.fetch = originalFetch; }
});

test("mission.run rejects references to future steps without executing them", async () => {
  const result = await dispatchTool({
    toolId: "mission.run",
    input: { steps: [{ toolId: "video.status", input: { promptId: { $ref: "steps.1.output.promptId" } } }] },
  }, { env: {}, ...baseDeps });
  assert.equal(result.status, "failed");
});

test("mission.run stops after a failed step instead of reporting false completion", async () => {
  const result = await dispatchTool({
    toolId: "mission.run",
    input: { steps: [{ toolId: "audio.synthesize", input: { text: "Olá", confirmed: true } }] },
  }, { env: {}, ...baseDeps });
  assert.equal(result.status, "failed");
  assert.equal(result.output.completed, false);
  assert.equal(result.output.stoppedAt, 0);
});

test("voice.realtime creates a short-lived session through the shared dispatcher", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ value: "ek_test_ephemeral", expires_at: 1790000000 }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const result = await dispatchTool({ toolId: "voice.realtime", input: {} }, { env: { OPENAI_API_KEY: "test-key" }, ...baseDeps });
    assert.equal(result.status, "completed");
    assert.equal(result.output.clientSecret, "ek_test_ephemeral");
    assert.equal(result.output.model, "gpt-realtime");
  } finally { globalThis.fetch = originalFetch; }
});

test("Google Drive search uses the encrypted owner refresh token and read-only API", async () => {
  const originalFetch = globalThis.fetch;
  const secret = "nash-session-secret-for-google-test-32";
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("NASH-GOOGLE-REFRESH-TOKEN:" + secret));
  const key = await crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = new Uint8Array(12).fill(7);
  const encryptedBytes = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode("refresh-token-test")));
  const combined = new Uint8Array(iv.length + encryptedBytes.length);
  combined.set(iv); combined.set(encryptedBytes, iv.length);
  const encrypted = btoa(String.fromCharCode(...combined)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const env = {
    GOOGLE_CLIENT_ID: "client-id", GOOGLE_CLIENT_SECRET: "client-secret", NASH_SESSION_SECRET: secret,
    NASH_MEMORY: {
      idFromName: () => "owner-memory",
      get: () => ({ fetch: async () => new Response(JSON.stringify({ encrypted }), { status: 200, headers: { "content-type": "application/json" } }) }),
    },
  };
  globalThis.fetch = async url => {
    if (String(url).includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "access-token" }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ files: [{ id: "drive-file-1", name: "NASH project", mimeType: "text/plain" }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await dispatchTool({ toolId: "google.drive.search", input: { query: "NASH" } }, { env, ...baseDeps });
    assert.equal(result.status, "completed");
    assert.equal(result.output.files[0].name, "NASH project");
  } finally { globalThis.fetch = originalFetch; }
});

test("Google tool status does not claim connection when OAuth is missing", async () => {
  const result = await dispatchTool({ toolId: "google.status", input: {} }, { env: {}, ...baseDeps });
  assert.equal(result.status, "failed");
});
