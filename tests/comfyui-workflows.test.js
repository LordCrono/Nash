import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateComfyReferenceMultipart } from "../src/comfyui.js";
import { getKaggleKernelStatus } from "../src/kaggle-runner.js";
import { isComfyRunnerHeartbeatFresh } from "../src/comfyui-runner-session.js";

test("Kaggle kernel status probe uses the official read-only RPC and normalizes running state", async () => {
  const originalFetch = globalThis.fetch;
  let requestSeen = null;
  globalThis.fetch = async (url, options) => {
    requestSeen = { url: String(url), options };
    return new Response(JSON.stringify({ status: "RUNNING" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await getKaggleKernelStatus(
      { KAGGLE_API_TOKEN: "k".repeat(32) },
      "ExampleUser/nash-comfyui-runner",
    );
    assert.deepEqual(result, { checked: true, state: "running", failureMessage: null });
    assert.equal(requestSeen.url, "https://www.kaggle.com/api/v1/kernels.KernelsApiService/GetKernelSessionStatus");
    assert.equal(requestSeen.options.method, "POST");
    assert.equal(requestSeen.options.redirect, "manual");
    assert.equal(requestSeen.options.headers.authorization, "Bearer " + "k".repeat(32));
    assert.deepEqual(JSON.parse(requestSeen.options.body), {
      userName: "exampleuser", kernelSlug: "nash-comfyui-runner",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Kaggle kernel status probe accepts the official numeric enum representation", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    status: 1,
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const result = await getKaggleKernelStatus(
      { KAGGLE_API_TOKEN: "k".repeat(32) },
      "exampleuser/nash-comfyui-runner",
    );
    assert.equal(result.checked, true);
    assert.equal(result.state, "running");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Kaggle kernel status probe rejects invalid slugs before network access", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("network must not be called"); };
  try {
    const result = await getKaggleKernelStatus(
      { KAGGLE_API_TOKEN: "k".repeat(32) },
      "../unsafe",
    );
    assert.equal(result.status, 400);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Studio only offers Kaggle reconciliation for a confirmed terminal kernel state", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf("async function reconcileTerminalKaggleSession(statusNode)");
  const end = app.indexOf('const imageForm = byId("image-form")', start);
  const helper = app.slice(start, end);
  assert.match(helper, /snapshot\.runner\?\.state !== "stale"/);
  assert.match(helper, /snapshot\.kernelStatus\?\.checked === true/);
  assert.match(helper, /\["complete", "error", "cancel_acknowledged"\]/);
  assert.match(helper, /confirmTerminalRetirement: true/);
  assert.match(helper, /kernelState === "running" \|\| kernelState === "queued"/);
  assert.match(helper, /sessão foi preservada/);
  assert.ok(helper.indexOf("window.confirm(") < helper.indexOf('fetch("/api/kaggle/runner/reconcile"'));
});

test("ComfyUI does not reuse an expired or stale-heartbeat Kaggle endpoint", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf("async function getActiveComfyRunnerEnv(env)");
  const end = worker.indexOf("async function startKaggleComfyRunner", start);
  const helper = worker.slice(start, end);
  assert.ok(start >= 0 && end > start, "active runner resolver must be present");
  assert.match(helper, /session\.expiresAt <= now/);
  assert.match(helper, /!isComfyRunnerHeartbeatFresh\(session, now\)/);
});

test("ComfyUI heartbeat freshness rejects missing, invalid, future and stale timestamps", () => {
  const now = 1_800_000_000_000;
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: now }, now), true);
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: now - 120000 }, now), true);
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: now - 120001 }, now), false);
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: now + 1 }, now), false);
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: Number.NaN }, now), false);
  assert.equal(isComfyRunnerHeartbeatFresh({ heartbeatAt: "1800000000000" }, now), false);
  assert.equal(isComfyRunnerHeartbeatFresh({}, now), false);
});

test("ComfyUI start and status paths share the strict heartbeat freshness predicate", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf("async function startKaggleComfyRunner(env, origin)");
  const end = worker.indexOf("const GOOGLE_SCOPES", start);
  const startHelper = worker.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(startHelper, /isComfyRunnerHeartbeatFresh\(existing\.session, existingNow\)/);
  assert.match(startHelper, /isComfyRunnerHeartbeatFresh\(current\.session, currentNow\)/);

  const statusStart = worker.indexOf('if (url.pathname === "/api/kaggle/runner/status")');
  const statusEnd = worker.indexOf('if (url.pathname === "/api/comfyui/generate")', statusStart);
  const statusRoute = worker.slice(statusStart, statusEnd);
  assert.ok(statusStart >= 0 && statusEnd > statusStart);
  assert.match(statusRoute, /publicComfyRunnerSession\(session, now\)/);
  assert.match(statusRoute, /!isComfyRunnerHeartbeatFresh\(session, now\)/);
});

test("Studio reconciles a stale runner before starting a replacement for reference upload", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('comfyReferenceUploadButton.addEventListener("click"');
  const end = app.indexOf("async function reconcileTerminalKaggleSession", start);
  const handler = app.slice(start, end);
  assert.ok(start >= 0 && end > start, "reference upload handler must be present");
  assert.match(handler, /runnerStatus\.runner\?\.state === "stale"/);
  assert.match(handler, /await reconcileTerminalKaggleSession\(comfyReferenceUploadStatus\)/);
  assert.ok(handler.indexOf("reconcileTerminalKaggleSession") < handler.indexOf('fetch("/api/kaggle/runner/start"'));
});


test("Durable runner registry only retires a terminal Kaggle session using an exact snapshot", async () => {
  const memory = await readFile(new URL("../src/memory.js", import.meta.url), "utf8");
  const start = memory.indexOf('if (body?.action === "retire-terminal")');
  const end = memory.indexOf('return json({ error: "Ação de sessão inválida." }, 400);', start);
  const action = memory.slice(start, end);
  assert.match(action, /terminalStates = new Set\(\["complete", "error", "cancel_acknowledged"\]\)/);
  assert.match(action, /current\.sessionId !== body\.sessionId/);
  assert.match(action, /current\.kernelSlug !== body\.kernelSlug\.toLowerCase\(\)/);
  assert.match(action, /Number\.isFinite\(current\.heartbeatAt\) \? current\.heartbeatAt : null/);
  assert.match(action, /current\.expiresAt !== body\.expectedExpiresAt/);
  assert.match(action, /this\.ctx\.storage\.transaction/);
  assert.match(action, /transaction\.delete\(COMFY_RUNNER_SESSION_KEY\)/);
});

test("Kaggle reconciliation requires user confirmation and preserves sessions on unknown or active states", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/kaggle/runner/reconcile")');
  const end = worker.indexOf('if (url.pathname === "/api/kaggle/runner/status")', start);
  const route = worker.slice(start, end);
  assert.match(route, /confirmTerminalRetirement !== true/);
  assert.match(route, /credential\?\.checked !== true/);
  assert.match(route, /terminalStates = new Set\(\["complete", "error", "cancel_acknowledged"\]\)/);
  assert.match(route, /action: "retire-terminal"/);
  assert.match(route, /expectedHeartbeatAt/);
  assert.match(route, /expectedExpiresAt/);
  assert.match(route, /preservado/);
  assert.ok(route.indexOf("getKaggleKernelStatus(") < route.indexOf('action: "retire-terminal"'));
});

test("Kaggle runner status route exposes external kernel state without changing session state", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/kaggle/runner/status")');
  const end = worker.indexOf('if (url.pathname === "/api/comfyui/generate")', start);
  const route = worker.slice(start, end);
  assert.match(route, /getKaggleKernelStatus\(/);
  assert.match(route, /kernelStatus/);
  assert.match(route, /checked: true/);
  assert.doesNotMatch(route, /action:\s*["'](?:cancel|retire|clear)["']/);
});

test("Kaggle runner status route propagates an authorization refusal as blocked", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/kaggle/runner/status")');
  const end = worker.indexOf('if (url.pathname === "/api/comfyui/generate")', start);
  const route = worker.slice(start, end);
  assert.ok(start >= 0 && end > start, "runner status route must be present");
  assert.match(route, /checked\.blocked === true \? \{ blocked: true \}/);
  assert.match(route, /state: "unavailable"/);
  assert.doesNotMatch(route, /action:\s*["'](?:cancel|retire|clear)["']/);
});

test("Kaggle reconciliation reports an authorization refusal with the real reason", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/kaggle/runner/reconcile")');
  const end = worker.indexOf('if (url.pathname === "/api/kaggle/runner/status")', start);
  const route = worker.slice(start, end);
  assert.match(route, /credential\?\.blocked === true/);
  assert.match(route, /blocked: true/);
  assert.match(route, /recusada ou expirou/);
  assert.match(route, /preservado/);
});

test("Studio stops polling the Kaggle runner immediately when authorization is refused", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const helperStart = app.indexOf("function kaggleAuthBlockedReason(snapshot)");
  assert.ok(helperStart >= 0, "fail-fast helper must be present");
  const helper = app.slice(helperStart, app.indexOf("async function reconcileTerminalKaggleSession", helperStart));
  assert.match(helper, /snapshot\?\.kernelStatus\?\.blocked === true/);
  assert.match(helper, /recusada ou expirou/);

  const uploadStart = app.indexOf('comfyReferenceUploadButton.addEventListener("click"');
  const uploadEnd = app.indexOf("async function reconcileTerminalKaggleSession", uploadStart);
  const upload = app.slice(uploadStart, uploadEnd);
  assert.match(upload, /kaggleAuthBlockedReason\(state\)/);
  assert.match(upload, /Reconecte o token Kaggle/);

  const videoStart = app.indexOf('const videoWorkflowForm = byId("video-workflow-form")');
  const video = app.slice(videoStart);
  assert.match(video, /kaggleAuthBlockedReason\(runnerStatus\)/);
  assert.match(video, /O vídeo precisa do ComfyUI; reconecte o token Kaggle/);
});

test("Studio falls back to the instant engine when Kaggle refuses authorization", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('const imageForm = byId("image-form")');
  const end = app.indexOf('const imageShareButton = byId("image-share")', start);
  const handler = app.slice(start, end);
  assert.ok(start >= 0 && end > start, "image form handler must be present");
  assert.match(handler, /const generateWithInstantEngine = async \(\) => \{/);
  assert.match(handler, /fetch\("\/api\/images\/generate"/);
  const blocked = handler.indexOf("kaggleAuthBlockedReason(runnerStatus)");
  assert.ok(blocked >= 0, "image polling must check for an authorization refusal");
  assert.match(handler.slice(blocked), /motor instantâneo \(FLUX\.1 schnell\)/);
  assert.match(handler.slice(blocked), /await generateWithInstantEngine\(\)/);
  assert.match(handler.slice(blocked), /fallback automático/);
  const fallback = handler.indexOf("await generateWithInstantEngine()", blocked);
  const timeout = handler.indexOf("após 30 minutos", blocked);
  assert.ok(fallback > blocked && fallback < timeout, "instant fallback must happen before the 30-minute timeout");
  assert.match(handler, /usedInstantFallback/);
  assert.match(handler, /if \(!await generateWithInstantEngine\(\)\) return;/);
});

async function workflow(path) {
  return JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
}


async function makeReferenceMultipart(bytes, { mime = "image/png", filename = "reference.png", extraField = false } = {}) {
  const form = new FormData();
  form.append("image", new Blob([bytes], { type: mime }), filename);
  if (extraField) form.append("unexpected", "value");
  const request = new Request("https://nash.internal/reference-upload", { method: "POST", body: form });
  return { body: new Uint8Array(await request.arrayBuffer()), contentType: request.headers.get("content-type") };
}

test("SDXL quality workflow uses a 1024px high-quality sampling profile", async () => {
  const graph = await workflow("../public/workflows/sdxl-quality-t2i-api.json");
  assert.equal(graph["1"].inputs.ckpt_name, "sd_xl_base_1.0.safetensors");
  assert.deepEqual([graph["4"].inputs.width, graph["4"].inputs.height], [1024, 1024]);
  assert.equal(graph["5"].inputs.steps, 30);
  assert.equal(graph["5"].inputs.sampler_name, "dpmpp_2m");
  assert.equal(graph["5"].inputs.scheduler, "karras");
  assert.equal(graph["5"].inputs.cfg, 5.5);
  assert.match(graph["3"].inputs.text, /watermark/);
  assert.equal(graph["7"].class_type, "SaveImage");
});

test("SDXL reference workflow encodes the source image and keeps denoise conservative", async () => {
  const graph = await workflow("../public/workflows/sdxl-reference-img2img-api.json");
  assert.equal(graph["1"].class_type, "LoadImage");
  assert.equal(graph["5"].class_type, "VAEEncode");
  assert.deepEqual(graph["5"].inputs.pixels, ["1", 0]);
  assert.equal(graph["6"].inputs.denoise, 0.35);
  assert.equal(graph["6"].inputs.steps, 28);
  assert.equal(graph["8"].class_type, "SaveImage");
});

test("Wan 2.1 video workflow remains a ComfyUI graph with a short 33-frame clip", async () => {
  const graph = await workflow("../public/workflows/wan2.1-t2v-1.3b-api.json");
  assert.equal(graph["37"].inputs.unet_name, "wan2.1_t2v_1.3B_fp16.safetensors");
  assert.deepEqual([graph["40"].inputs.width, graph["40"].inputs.height, graph["40"].inputs.length], [832, 480, 33]);
  assert.equal(graph["50"].class_type, "SaveVideo");
});

test("Kaggle quality notebook detects the Quick Tunnel hostname", async () => {
  const notebook = JSON.parse(await readFile(new URL("../notebooks/NASH_ComfyUI_Kaggle_Quality.ipynb", import.meta.url), "utf8"));
  const gatewayCell = notebook.cells[4].source.join("");
  assert.match(gatewayCell, /re\.search\(r'https:\/\/\[a-z0-9-\]\+\\\.trycloudflare\\\.com'/);
  assert.doesNotMatch(gatewayCell, /\\\\\\\\\.trycloudflare/);
});

test("Kaggle runner bootstrap is designed for unattended private runtime registration", async () => {
  const script = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  assert.match(script, /__NASH_RUNNER_CONFIG_JSON__/);
  assert.match(script, /torch\|torchvision\|torchaudio\|xformers\|triton/);
  assert.match(script, /gpu_name = torch\.cuda\.get_device_name\(0\)/);
  assert.match(script, /protected_packages = re\.compile\(r"\^\\s\*/);
  assert.match(script, /torch\|torchvision\|torchaudio\|xformers\|triton/);
  assert.match(script, /safe_requirements\.write_text\("\\n"\.join\(install_lines\) \+ "\\n"\)/);
  assert.match(script, /nash-comfyui-requirements\.txt/);
  assert.match(script, /cuda_check = "import torch; assert torch\.cuda\.is_available\(\)/);
  assert.match(script, /run\(\[sys\.executable, "-c", cuda_check\]\)/);
  assert.match(script, /"T4" not in gpu_name\.upper\(\)/);
  assert.match(script, /only the free-tier NVIDIA Tesla T4 is allowed/);
  assert.match(script, /COMFY \/ "main\.py"/);
  assert.match(script, /DreamShaper8_LCM\.safetensors/);
  assert.match(script, /MODEL_SIZE_BYTES = 2_133_804_992/);
  assert.match(script, /MODEL_SHA256 = "a4f3e1526c5dc4fcbe342f5c410d83ae202c7a415fcefcbb92e0f93fcd0a87c3"/);
  assert.match(script, /cloudflared.*tunnel|tunnel.*cloudflared/s);
  assert.ok(script.includes("trycloudflare\\.com"));
  assert.match(script, /registerUrl/);
  assert.match(script, /heartbeatUrl/);
  assert.doesNotMatch(script, /print\(CONFIG\)/);
});

test("Kaggle runner generates its gateway bearer token at runtime instead of embedding it in the private kernel source", async () => {
  const script = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(script, /gateway_token = secrets\.token_urlsafe\(48\)/);
  assert.match(script, /start_gateway\(gateway_token\)/);
  assert.match(script, /"gatewayToken": gateway_token/);
  assert.doesNotMatch(script, /CONFIG(?:\.get\("gatewayToken"|\["gatewayToken"\])/);
  const start = worker.indexOf("async function startKaggleComfyRunner(env, origin)");
  const end = worker.indexOf("const GOOGLE_SCOPES", start);
  const helper = worker.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(helper, /const gatewayToken =/);
  assert.match(helper, /sessionId, callbackNonce, kernelSlug/);
});


test("ComfyUI image generation confirms possible Kaggle GPU quota use before submitting", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('const imageForm = byId("image-form")');
  const end = app.indexOf('const videoForm = byId("video-form")', start);
  const handler = app.slice(start, end);
  const confirmation = handler.indexOf('window.confirm(');
  const submit = handler.indexOf('fetch(endpoint,');
  assert.ok(confirmation >= 0, "ComfyUI generation must ask for explicit Kaggle quota consent");
  assert.ok(confirmation < submit, "consent must be requested before the generation request");
  assert.match(handler, /A geração pode iniciar uma sessão GPU gratuita no Kaggle/);
  assert.match(handler, /Geração cancelada\. Nenhuma tarefa foi enviada ao executor\./);
  assert.match(handler, /approveExecution: true/);
});

 
test("FLUX image generation requires a separate per-image paid-inference confirmation", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('const imageForm = byId("image-form")');
  const end = app.indexOf('const videoForm = byId("video-form")', start);
  const handler = app.slice(start, end);
  assert.match(handler, /FLUX\.1 schnell usa Workers AI/);
  assert.match(handler, /pode gerar cobrança/);
  assert.match(handler, /approvePaidInference: true/);
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const routeStart = worker.indexOf('if (url.pathname === "/api/images/generate")');
  const routeEnd = worker.indexOf('if (url.pathname === "/api/chats"', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  const consent = route.indexOf("parsed.value?.approvePaidInference !== true");
  const inference = route.indexOf('env.AI.run("@cf/black-forest-labs/flux-1-schnell"');
  assert.ok(consent >= 0 && consent < inference, "Worker must enforce paid consent before calling FLUX");
});

test("NASH chat asks before a FLUX command and retries only after explicit approval", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(app, /response\.status === 402 && data\.blockedBy === "paid_inference_consent"/);
  assert.match(app, /Autorizar somente esta imagem/);
  assert.match(app, /approvePaidInference: true/);
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const commandStart = worker.indexOf('if (commandIntent === "image_generation")');
  const commandEnd = worker.indexOf('if (commandIntent === "task_management")', commandStart);
  const route = worker.slice(commandStart, commandEnd);
  const consent = route.indexOf("parsed.value?.approvePaidInference !== true");
  const inference = route.indexOf('env.AI.run("@cf/black-forest-labs/flux-1-schnell"');
  assert.ok(consent >= 0 && consent < inference, "command FLUX must be blocked before inference without consent");
});

test("image.generate tool is ComfyUI-first and asks before a potentially billable FLUX fallback", async () => {
  const runtime = await readFile(new URL("../src/tool-runtime.js", import.meta.url), "utf8");
  const start = runtime.indexOf('else if (validation.toolId === "image.generate")');
  const end = runtime.indexOf('else if (validation.toolId === "comfyui.status")', start);
  const branch = runtime.slice(start, end);
  const comfy = branch.indexOf("submitComfyWorkflow");
  const flux = branch.indexOf('env.AI.run("@cf/black-forest-labs/flux-1-schnell"');
  assert.ok(comfy >= 0 && flux > comfy, "ComfyUI must be attempted before FLUX in auto mode");
  assert.match(runtime, /PAID_INFERENCE_CONSENT_REQUIRED/);
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(app, /result\.error\?\.code === "PAID_INFERENCE_CONSENT_REQUIRED"/);
  assert.match(app, /Autorizar FLUX somente para esta imagem/);
  assert.match(app, /approvePaidInference: true/);
});

test("Compute Manager requires explicit quota consent before execution", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/compute/execute")');
  const end = worker.indexOf('if (url.pathname === "/api/compute/plan")', start);
  const route = worker.slice(start, end);
  const consent = route.indexOf("parsed.value?.approveExecution !== true");
  const dispatch = route.indexOf("submitComfyWorkflow");
  const fallback = route.indexOf('env.AI.run("@cf/black-forest-labs/flux-1-schnell"');
  const paidConsent = route.indexOf("parsed.value?.approvePaidInference !== true");
  assert.ok(consent >= 0, "Compute Manager must reject requests without explicit quota consent");
  assert.ok(dispatch < 0 || consent < dispatch, "quota consent must precede ComfyUI dispatch");
  assert.ok(fallback < 0 || paidConsent >= 0 && paidConsent < fallback, "paid inference consent must precede FLUX execution");
});

test("ComfyUI generation endpoint rejects requests without explicit execution consent", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/comfyui/generate")');
  const end = worker.indexOf('if (url.pathname === "/api/comfyui/output")', start);
  const route = worker.slice(start, end);
  const consent = route.indexOf("parsed.value?.approveExecution !== true");
  const runnerStart = route.indexOf("startKaggleComfyRunner(env, url.origin)");
  assert.ok(consent >= 0, "the Worker must reject generation without explicit consent");
  assert.ok(runnerStart < 0 || consent < runnerStart, "consent must be validated before any Kaggle runner start");
});

test("Studio reads generation readiness from /api/capabilities, not the task queue", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf("async function loadTasks()");
  const end = app.indexOf("async function loadNotifications()", start);
  const loader = app.slice(start, end);
  assert.match(loader, /fetch\("\/api\/capabilities"/);
  assert.match(loader, /const capabilityData = await capabilityResponse\.json\(\)/);
  assert.match(loader, /integrations = capabilityData\.integrations \|\| \{\}/);
  assert.doesNotMatch(loader, /data\.integrations\?/);
  assert.match(loader, /huggingfaceZeroGpuAuthenticated/);
  assert.match(loader, /comfyuiEndpointConfigured/);
  const connectionHandlers = app.slice(app.indexOf("const kaggleConnectButton"), app.indexOf("async function loadStudyJournal()"));
  assert.equal((connectionHandlers.match(/await loadTasks\(\);/g) || []).length, 2);
});


test("Kaggle ComfyUI gateway exposes only the routes required by NASH", async () => {
  const runner = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const publishedRunner = await readFile(new URL("../public/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  assert.equal(publishedRunner, runner, "the Worker-served runner must match the audited source template");
  const gateway = runner.slice(runner.indexOf("async def proxy(request):"), runner.indexOf("async def on_startup(app):"));
  assert.match(gateway, /method == "GET" and path == "\/system_stats"/);
  assert.match(gateway, /\/history\/\[a-f0-9-\]\{16,80\}/);
  assert.match(gateway, /path == "\/view"/);
  assert.match(gateway, /path == "\/prompt"/);
  assert.match(gateway, /object_info\/PRYXComfyUIHiggsfieldTextToVideo/);
  assert.match(gateway, /object_info\/PRYXComfyUIHiggsfieldVideoEdit/);
  assert.match(gateway, /return web\.Response\(status=404, text="Route not allowed"\)/);
  assert.match(gateway, /len\(body\) > 48000/);
  assert.match(gateway, /file_type not in \{"output", "temp"\}/);
  assert.match(gateway, /allow_redirects=False/);
  assert.match(gateway, /hmac\.compare_digest/);
  assert.match(gateway, /60_000_000/);
  assert.match(runner, /ClientTimeout\(total=180\)/);
  assert.match(runner, /client_max_size=12_100_000/);
  assert.doesNotMatch(gateway, /request\.rel_url\.path_qs/);
});


test("Kaggle gateway event loop runs continuously during synchronous runner waits and shuts down cleanly", async () => {
  const script = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const siteStart = script.indexOf("loop.run_until_complete(site.start())");
  const threadCreate = script.indexOf("gateway_thread = threading.Thread(", siteStart);
  const threadStart = script.indexOf("gateway_thread.start()", threadCreate);
  const tunnelHealth = script.indexOf('requests.get(endpoint + "/nash-gateway/health"');
  assert.ok(siteStart >= 0, "the local gateway site must be initialized");
  assert.ok(threadCreate > siteStart, "the gateway event-loop thread must be created after site startup");
  assert.ok(threadStart > threadCreate && threadStart < tunnelHealth,
    "the gateway event loop must be running before the tunnel health check");
  assert.match(script, /target=loop\.run_forever/);
  assert.match(script, /asyncio\.run_coroutine_threadsafe\(gateway\.cleanup\(\), loop\)/);
  assert.match(script, /loop\.call_soon_threadsafe\(loop\.stop\)/);
  assert.match(script, /gateway_thread\.join\(timeout=10\)/);
  assert.match(script, /finally:/);
  assert.match(script, /stop_process\(tunnel\)/);
  assert.match(script, /stop_process\(comfy\)/);
  const mainStart = script.indexOf("def main():");
  const gpuCheck = script.indexOf("torch.cuda.is_available()", mainStart);
  const torchImport = script.indexOf("import torch", mainStart);
  const webUse = script.indexOf("web.TCPSite", mainStart);
  const webImport = script.indexOf("from aiohttp import web", mainStart);
  assert.ok(torchImport >= 0 && torchImport < gpuCheck, "main() must import torch before validating the GPU");
  assert.ok(webImport >= 0 && webImport < webUse, "main() must import aiohttp.web before creating the TCP site");
});


test("Kaggle gateways expose only bounded multipart image uploads", async () => {
  const runner = await readFile(new URL("../public/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const notebook = JSON.parse(await readFile(new URL("../notebooks/NASH_ComfyUI_Kaggle_Quality.ipynb", import.meta.url), "utf8"));
  const cell = notebook.cells[4];
  const source = Array.isArray(cell.source) ? cell.source.join("") : cell.source;
  assert.match(runner, /path == "\/upload\/image"/);
  assert.match(runner, /12_100_000/);
  assert.match(runner, /multipart\/form-data; boundary=/);
  assert.match(runner, /Content-Type.*request\.headers\.get\("Content-Type"/);
  assert.match(source, /path==["']\/upload\/image["']/);
  assert.match(source, /12100000/);
  assert.match(source, /multipart\/form-data; boundary=/);
  assert.match(source, /relay\("POST","\/upload\/image",b,content_type\)/);
});

test("SDXL reference workflow accepts uploaded image and preserves image-to-image latent path", async () => {
  const graph = await workflow("../public/workflows/sdxl-reference-img2img-api.json");
  assert.equal(graph["1"].class_type, "LoadImage");
  assert.equal(graph["1"].inputs.image, "{{NASH_REFERENCE_FILENAME}}");
  assert.deepEqual(graph["5"].inputs.pixels, ["1", 0]);
  assert.equal(graph["6"].inputs.denoise, 0.35);
  assert.deepEqual(graph["6"].inputs.latent_image, ["5", 0]);
  assert.equal(graph["8"].class_type, "SaveImage");
});

test("Studio img2img preserves upload subfolder and rejects path traversal", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = worker.indexOf('if (url.pathname === "/api/comfyui/generate")');
  const end = worker.indexOf('if (url.pathname === "/api/comfyui/upload-image")', start);
  const route = worker.slice(start, end);
  assert.match(route, /referenceSubfolder/);
  assert.match(route, /referenceSubfolder\.split\("\/"\)\.every/);
  assert.match(route, /part !== "\.\."/);
  assert.match(route, /buildComfyLcmImg2ImgWorkflow\(prompt, checkpoint, referenceFilename, referenceSubfolder\)/);
  const comfy = await readFile(new URL("../src/comfyui.js", import.meta.url), "utf8");
  assert.match(comfy, /const image = subfolder \? subfolder \+ "\/" \+ filename : filename/);
  assert.match(comfy, /part !== "\.\."/);
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(app, /referenceSubfolder: comfyReferenceUploaded\.subfolder \|\| ""/);
});

test("Studio reference upload requests explicit consent and waits for runner before upload", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('comfyReferenceUploadButton.addEventListener("click"');
  const end = app.indexOf('const imageForm = byId("image-form")', start);
  const handler = app.slice(start, end);
  assert.match(handler, /\/api\/kaggle\/runner\/status/);
  assert.match(handler, /window\.confirm\("O executor ComfyUI ainda não está ativo/);
  assert.match(handler, /approveExecution: true/);
  assert.match(handler, /\/api\/kaggle\/runner\/start/);
  assert.match(handler, /\["ready", "busy"\]\.includes\(state\.runner\?\.state\)/);
  assert.ok(handler.indexOf("runner/start") < handler.indexOf("upload-image"), "runner startup precedes upload");
});

test("reference upload treats an active busy runner as available", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = app.indexOf('comfyReferenceUploadButton.addEventListener("click"');
  const end = app.indexOf('const imageForm = byId("image-form")', start);
  const handler = app.slice(start, end);
  assert.match(handler, /\["ready", "busy"\]\.includes\(runnerStatus\.runner\?\.state\)/);
  assert.match(handler, /\["ready", "busy"\]\.includes\(state\.runner\?\.state\)/);
});

test("Kaggle runner copies stay synchronized and build valid upstream headers", async () => {
  const publicRunner = await readFile(new URL("../public/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const scriptRunner = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  assert.equal(scriptRunner, publicRunner);
  assert.match(scriptRunner, /if method == "POST":\s+headers = \(/);
  assert.match(scriptRunner, /if path == "\/upload\/image"/);
  assert.match(scriptRunner, /else:\s+headers = \{\}/);
  assert.doesNotMatch(scriptRunner, /if method == "POST else/);
});


test("reference upload accepts a 12 MB image plus bounded multipart overhead", async () => {
  const bytes = new Uint8Array(12_000_000);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const upload = await makeReferenceMultipart(bytes);
  assert.ok(upload.body.byteLength > 12_000_000, "multipart envelope must include its boundary and headers");
  assert.ok(upload.body.byteLength <= 12_100_000, "multipart envelope must remain within the separate envelope budget");
  const result = await validateComfyReferenceMultipart(upload.body, upload.contentType);
  assert.equal(result.valid, true);
  assert.equal(result.fileBytes, 12_000_000);
  assert.equal(result.mime, "image/png");
});

test("reference upload rejects oversized files, extra fields, unsafe names and spoofed MIME", async () => {
  const oversized = new Uint8Array(12_000_001);
  oversized.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const tooLarge = await makeReferenceMultipart(oversized);
  assert.equal((await validateComfyReferenceMultipart(tooLarge.body, tooLarge.contentType)).valid, false);

  const validPng = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const extra = await makeReferenceMultipart(validPng, { extraField: true });
  assert.equal((await validateComfyReferenceMultipart(extra.body, extra.contentType)).valid, false);

  const unsafeName = await makeReferenceMultipart(validPng, { filename: "../reference.png" });
  assert.equal((await validateComfyReferenceMultipart(unsafeName.body, unsafeName.contentType)).valid, false);

  const spoofed = await makeReferenceMultipart(validPng, { mime: "image/jpeg", filename: "reference.jpg" });
  assert.equal((await validateComfyReferenceMultipart(spoofed.body, spoofed.contentType)).valid, false);
});

test("Worker and Kaggle gateway use a separate 12.1 MB multipart envelope budget", async () => {
  const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const routeStart = worker.indexOf('if (url.pathname === "/api/comfyui/upload-image")');
  const routeEnd = worker.indexOf('if (url.pathname === "/api/comfyui/output")', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /> 12100000/);
  const helper = await readFile(new URL("../src/comfyui.js", import.meta.url), "utf8");
  assert.match(helper, /MAX_REFERENCE_FILE_BYTES = 12_000_000/);
  assert.match(helper, /MAX_REFERENCE_MULTIPART_BYTES = 12_100_000/);
  const publicRunner = await readFile(new URL("../public/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  const scriptRunner = await readFile(new URL("../scripts/nash_kaggle_comfyui_runner.py", import.meta.url), "utf8");
  assert.equal(publicRunner, scriptRunner);
  assert.match(publicRunner, /client_max_size=12_100_000/);
  assert.match(publicRunner, /len\(body\) > 12_100_000/);
});
