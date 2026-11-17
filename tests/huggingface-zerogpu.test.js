import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHuggingFaceSpace, submitHuggingFaceZeroGpu, getHuggingFaceZeroGpuJob, getHuggingFaceZeroGpuOutput } from "../src/huggingface-zerogpu.js";

test("aceita somente URL HTTPS de Space hf.space", () => {
  assert.equal(normalizeHuggingFaceSpace("https://smoky-nash.hf.space/"), "https://smoky-nash.hf.space");
  assert.equal(normalizeHuggingFaceSpace("http://smoky-nash.hf.space"), null);
  assert.equal(normalizeHuggingFaceSpace("https://example.com"), null);
  assert.equal(normalizeHuggingFaceSpace("https://user:pass@smoky-nash.hf.space"), null);
});

test("não envia sem Space configurado e valida prompt", async () => {
  assert.equal((await submitHuggingFaceZeroGpu({}, "hello")).status, 503);
  assert.equal((await submitHuggingFaceZeroGpu({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, " ")).status, 400);
});

test("submete pela API Gradio e retorna eventId", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /gradio_api\/call\/generate_image$/);
    assert.equal(JSON.parse(options.body).data[0], "cena urbana");
    return Response.json({ event_id: "event_12345678" });
  };
  const result = await submitHuggingFaceZeroGpu({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, " cena urbana ");
  assert.equal(result.eventId, "event_12345678");
  assert.equal(result.state, "submitted");
});

test("consulta evento Gradio e não aceita IDs arbitrários", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  assert.equal((await getHuggingFaceZeroGpuJob({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, "../secret")).status, 400);
  globalThis.fetch = async () => new Response(
    'event: complete\ndata: {"msg":"process_completed","success":true,"output":{"data":[{"url":"https://smoky-nash.hf.space/gradio_api/file=tmp/out.png","path":"tmp/out.png"}]}}\n\n',
    { headers: { "content-type": "text/event-stream" } }
  );
  const result = await getHuggingFaceZeroGpuJob({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, "event_12345678");
  assert.equal(result.state, "completed");
  assert.equal(result.image.path, "tmp/out.png");
});

test("retorna pending quando o stream SSE excede o timeout sem perder o job", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => { const error = new Error("timed out"); error.name = "TimeoutError"; throw error; };
  const result = await getHuggingFaceZeroGpuJob({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, "event_12345678");
  assert.equal(result.state, "pending");
  assert.equal(result.eventId, "event_12345678");
});

test("bloqueia caminho de arquivo inseguro e valida MIME no proxy de saída", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const env = { HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" };
  assert.equal((await getHuggingFaceZeroGpuOutput(env, "../secret")).status, 400);
  assert.equal((await getHuggingFaceZeroGpuOutput(env, "/etc/passwd")).status, 400);
  globalThis.fetch = async url => { assert.ok(String(url).endsWith("/gradio_api/file=/tmp/gradio/output.png")); return new Response("not an image", { headers: { "content-type": "text/plain" } }); };
  assert.equal((await getHuggingFaceZeroGpuOutput(env, "/tmp/gradio/output.png")).status, 502);
  globalThis.fetch = async () => new Response(new Uint8Array([1,2,3]), { headers: { "content-type": "image/png" } });
  const result = await getHuggingFaceZeroGpuOutput(env, "/tmp/gradio/output.png");
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.buffer.byteLength, 3);
});

test("classifica fila cheia como bloqueio por cota", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => new Response(
    'event: error\ndata: {"msg":"queue_full"}\n\n',
    { headers: { "content-type": "text/event-stream" } }
  );
  const result = await getHuggingFaceZeroGpuJob({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, "event_12345678");
  assert.equal(result.state, "blocked");
  assert.equal(result.reason, "quota_exhausted");
});

test("accepts Gradio filepath string output as well as FileData objects", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => new Response(
    'event: complete\ndata: {"msg":"process_completed","success":true,"output":{"data":["/tmp/gradio/generated.png"]}}\n\n',
    { headers: { "content-type": "text/event-stream" } }
  );
  const result = await getHuggingFaceZeroGpuJob({ HF_ZERO_GPU_SPACE_URL: "https://smoky-nash.hf.space" }, "event_12345678");
  assert.equal(result.state, "completed");
  assert.equal(result.image.path, "/tmp/gradio/generated.png");
});

test("Space publica o mesmo endpoint Gradio esperado pelo Worker", async () => {
  const app = await readFile(new URL("../huggingface/zero-gpu/app.py", import.meta.url), "utf8");
  assert.match(app, /api_name\s*=\s*["\x27]generate_image["\x27]/);
});


test("ZeroGPU Space includes a real Diffusers LCM workflow instead of a missing placeholder", async () => {
  const workflow = await readFile(new URL("../huggingface/zero-gpu/nash_workflow.py", import.meta.url), "utf8");
  const requirements = await readFile(new URL("../huggingface/zero-gpu/requirements.txt", import.meta.url), "utf8");
  assert.match(workflow, /Lykon\/dreamshaper-8-lcm/);
  assert.match(workflow, /LCMScheduler/);
  assert.match(workflow, /num_inference_steps=4/);
  assert.match(workflow, /width=512/);
  assert.match(requirements, /diffusers/);
  assert.match(requirements, /transformers/);
});


test("ZeroGPU Studio monitors longer free queue waits and preserves event ID on timeout", async () => {
  const ui = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = ui.indexOf('if (engine === "huggingface")');
  const end = ui.indexOf('else if (engine === "comfyui" || engine === "auto")', start);
  const polling = ui.slice(start, end);
  assert.match(polling, /attempt < 120/);
  assert.match(polling, /setTimeout\(resolve, 5000\)/);
  assert.match(polling, /ID do evento: /);
  assert.match(polling, /Studio ainda não oferece retomada automática/);
});

test("ZeroGPU reserves a short duration for the four-step LCM image job", async () => {
  const app = await readFile(new URL("../huggingface/zero-gpu/app.py", import.meta.url), "utf8");
  assert.match(app, /@spaces\.GPU\(duration=30\)/);
  assert.ok(app.indexOf("import spaces") < app.indexOf("import gradio"));
});


test("ZeroGPU UI identifies the Diffusers model, not a ComfyUI workflow", async () => {
  const ui = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const adapter = await readFile(new URL("../src/huggingface-zerogpu.js", import.meta.url), "utf8");
  assert.match(ui, /SD 1\.5 LCM · Hugging Face ZeroGPU/);
  assert.doesNotMatch(ui, /processando workflow ComfyUI/);
  assert.match(adapter, /O modelo Diffusers falhou/);
});


test("Studio reads ZeroGPU readiness from capabilities, not the durable jobs payload", async () => {
  const ui = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const start = ui.indexOf("async function loadTasks()");
  const end = ui.indexOf('document.querySelectorAll("[data-image-prompt]")', start);
  const loadTasks = ui.slice(start, end);
  assert.match(loadTasks, /fetch\("\/api\/capabilities"/);
  assert.match(loadTasks, /integrations\.huggingfaceZeroGpuConfigured/);
  assert.doesNotMatch(loadTasks, /data\.integrations\?\.huggingfaceZeroGpuConfigured/);
});

test("ZeroGPU selector labels the actual Diffusers executor, never ComfyUI", async () => {
  const ui = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(ui, /ZeroGPU \(5 min\/dia autenticado\)/);
  assert.match(ui, /ZeroGPU \(2 min\/dia anônimo\)/);
  assert.doesNotMatch(ui, /ComfyUI · ZeroGPU conectado/);
});

test("ZeroGPU setup errors describe the Diffusers model, not a missing ComfyUI export", async () => {
  const app = await readFile(new URL("../huggingface/zero-gpu/app.py", import.meta.url), "utf8");
  assert.match(app, /Modelo SD 1\.5 LCM não foi carregado/);
  assert.doesNotMatch(app, /Exporte um workflow ComfyUI/);
});


test("Initial HTML selector identifies ZeroGPU as Diffusers, not ComfyUI", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /SD 1\.5 LCM · Hugging Face ZeroGPU/);
  assert.doesNotMatch(html, /ComfyUI · ZeroGPU compartilhado/);
});
