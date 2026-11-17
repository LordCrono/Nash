import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function workflow(path) {
  return JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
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
  assert.match(script, /nash-comfyui-requirements\\.txt/);
  assert.match(script, /"T4" not in gpu_name\.upper\(\)/);
  assert.match(script, /only the free-tier NVIDIA Tesla T4 is allowed/);
  assert.match(script, /ComfyUI\/main\.py/);
  assert.match(script, /sd_xl_base_1\.0\.safetensors/);
  assert.match(script, /cloudflared.*tunnel|tunnel.*cloudflared/s);
  assert.ok(script.includes("trycloudflare\\.com"));
  assert.match(script, /registerUrl/);
  assert.match(script, /heartbeatUrl/);
  assert.doesNotMatch(script, /print\(CONFIG\)/);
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
  assert.match(gateway, /request\.method == "GET" and request\.path == "\/system_stats"/);
  assert.match(gateway, /\/history\/\[a-f0-9-\]\{16,80\}/);
  assert.match(gateway, /request\.path == "\/view"/);
  assert.match(gateway, /request\.path == "\/prompt"/);
  assert.match(gateway, /object_info\/PRYXComfyUIHiggsfieldTextToVideo/);
  assert.match(gateway, /object_info\/PRYXComfyUIHiggsfieldVideoEdit/);
  assert.match(gateway, /return web\.Response\(status=404, text="Route not allowed"\)/);
  assert.match(gateway, /len\(body\) > 48000/);
  assert.match(gateway, /file_type not in \{"output", "temp"\}/);
  assert.match(gateway, /allow_redirects=False/);
  assert.match(gateway, /hmac\.compare_digest/);
  assert.match(gateway, /60_000_000/);
  assert.match(runner, /ClientTimeout\(total=180\)/);
  assert.match(runner, /client_max_size=48 \* 1024/);
  assert.doesNotMatch(gateway, /request\.rel_url\.path_qs/);
});
