import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildComfyImg2ImgWorkflow, buildComfyTxt2ImgWorkflow, getComfyHistory, getComfyOutput, uploadComfyImage } from "../src/comfyui.js";

test("builds a low-memory SD 1.5 LCM workflow for free GPU sessions", () => {
  const workflow = buildComfyTxt2ImgWorkflow("skateboarder kickflip, 90s film", "DreamShaper8_LCM.safetensors", "sd15-lcm");
  assert.ok(workflow);
  assert.equal(workflow["4"].inputs.width, 512);
  assert.equal(workflow["4"].inputs.height, 512);
  assert.equal(workflow["5"].inputs.steps, 4);
  assert.equal(workflow["5"].inputs.cfg, 1.5);
  assert.equal(workflow["5"].inputs.sampler_name, "lcm");
  assert.equal(workflow["5"].inputs.scheduler, "normal");
});

test("keeps the existing standard profile unchanged", () => {
  const workflow = buildComfyTxt2ImgWorkflow("cinematic portrait", "sdxl_base.safetensors");
  assert.equal(workflow["4"].inputs.width, 1024);
  assert.equal(workflow["4"].inputs.height, 1024);
  assert.equal(workflow["5"].inputs.steps, 20);
  assert.equal(workflow["5"].inputs.cfg, 7);
  assert.equal(workflow["5"].inputs.sampler_name, "euler");
});

test("rejects unknown profiles and malformed inputs", () => {
  assert.equal(buildComfyTxt2ImgWorkflow("prompt", "model.safetensors", "unknown"), null);
  assert.equal(buildComfyTxt2ImgWorkflow("", "model.safetensors", "sd15-lcm"), null);
});

test("preserves pending state while ComfyUI has no output yet", async () => {
  const { getComfyHistory } = await import("../src/comfyui.js");
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    "0123456789abcdef0123456789abcdef": { status: { status_str: "running", completed: false }, outputs: {} }
  }), { headers: { "content-type": "application/json" } });
  try {
    const result = await getComfyHistory({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, "0123456789abcdef0123456789abcdef");
    assert.equal(result.state, "pending");
    assert.deepEqual(result.outputs, []);
  } finally {
    globalThis.fetch = original;
  }
});


test("recognizes ComfyUI video outputs in completed workflows", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    "0123456789abcdef0123456789abcdef": {
      status: { status_str: "success", completed: true },
      outputs: {
        "42": { videos: [{ filename: "NASH-video.mp4", subfolder: "renders", type: "output" }] }
      }
    }
  }), { headers: { "content-type": "application/json" } });
  try {
    const result = await getComfyHistory({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, "0123456789abcdef0123456789abcdef");
    assert.equal(result.state, "completed");
    assert.deepEqual(result.outputs, [{
      filename: "NASH-video.mp4",
      subfolder: "renders",
      type: "output",
      mediaKind: "video"
    }]);
  } finally {
    globalThis.fetch = original;
  }
});

test("Studio renders ComfyUI audio with a native audio player", () => {
  const app = readFileSync(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(app, /document\.createElement\(mediaKind === "video" \? "video" : mediaKind === "audio" \? "audio" : "img"\)/);
  assert.match(app, /if \(mediaKind === "video" \|\| mediaKind === "audio"\) \{ element\.controls = true;/);
});

test("recognizes ComfyUI audio outputs for native Studio playback", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    "0123456789abcdef0123456789abcdef": {
      status: { status_str: "success", completed: true },
      outputs: {
        "42": { audio: [{ filename: "NASH-voice.wav", subfolder: "", type: "output" }] }
      }
    }
  }), { headers: { "content-type": "application/json" } });
  try {
    const result = await getComfyHistory({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, "0123456789abcdef0123456789abcdef");
    assert.equal(result.state, "completed");
    assert.equal(result.outputs[0].mediaKind, "audio");
    assert.equal(result.outputs[0].filename, "NASH-voice.wav");
  } finally {
    globalThis.fetch = original;
  }
});

test("retrieves MP4 bytes from ComfyUI with the video MIME type", async () => {
  const original = globalThis.fetch;
  const mp4 = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
  globalThis.fetch = async () => new Response(mp4, {
    headers: { "content-type": "video/mp4", "content-length": String(mp4.byteLength) }
  });
  try {
    const result = await getComfyOutput({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, { filename: "NASH-video.mp4", subfolder: "renders", type: "output" });
    assert.equal(result.mimeType, "video/mp4");
    assert.equal(result.buffer.byteLength, mp4.byteLength);
  } finally {
    globalThis.fetch = original;
  }
});


test("natural-language ComfyUI dispatch forwards the configured low-memory profile", () => {
  const worker = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const dispatch = worker.match(/if \(commandIntent === "comfyui_generation"\) \{([\s\S]*?)\n      \}/);
  assert.ok(dispatch, "ComfyUI natural-language dispatch must exist");
  assert.match(dispatch[1], /const profile = env\.COMFYUI_PROFILE === "sd15-lcm" \? "sd15-lcm" : "standard";/);
  assert.match(dispatch[1], /buildComfyTxt2ImgWorkflow\(classified\.command, env\.COMFYUI_CHECKPOINT, profile\)/);
});

test("builds an img2img workflow that loads the uploaded reference image", () => {
  const workflow = buildComfyImg2ImgWorkflow(
    "preserve the skateboarder's face, change the jacket to red",
    "DreamShaper8_LCM.safetensors", "reference_01.png", "sd15-lcm", 0.55
  );
  assert.ok(workflow);
  assert.equal(workflow["4"].class_type, "LoadImage");
  assert.equal(workflow["4"].inputs.image, "reference_01.png");
  assert.equal(workflow["5"].class_type, "VAEEncode");
  assert.deepEqual(workflow["5"].inputs.pixels, ["4", 0]);
  assert.equal(workflow["6"].inputs.denoise, 0.55);
  assert.equal(workflow["6"].inputs.steps, 4);
});

test("rejects unsafe reference image names and invalid img2img settings", () => {
  assert.equal(buildComfyImg2ImgWorkflow("prompt", "model.safetensors", "../secret.png"), null);
  assert.equal(buildComfyImg2ImgWorkflow("prompt", "model.safetensors", "refs/../secret.png"), null);
  assert.equal(buildComfyImg2ImgWorkflow("prompt", "model.safetensors", "ref.png", "sd15-lcm", 1), null);
});

test("preserves a validated ComfyUI input subfolder in the LoadImage node", () => {
  const workflow = buildComfyImg2ImgWorkflow(
    "edit reference", "DreamShaper8_LCM.safetensors", "references/2026/reference.png"
  );
  assert.equal(workflow["4"].inputs.image, "references/2026/reference.png");
});

test("uploads a bounded reference image through the authenticated ComfyUI API", async () => {
  const original = globalThis.fetch;
  let received;
  globalThis.fetch = async (url, options) => {
    received = { url: String(url), options };
    return new Response(JSON.stringify({ name: "reference_01.png", subfolder: "", type: "input" }), {
      headers: { "content-type": "application/json" }
    });
  };
  try {
    const file = new File([new Uint8Array([137, 80, 78, 71])], "reference 01.png", { type: "image/png" });
    const result = await uploadComfyImage({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, file);
    assert.deepEqual(result, { name: "reference_01.png", subfolder: "", type: "input" });
    assert.equal(received.url, "https://comfy.example.com/upload/image");
    assert.equal(received.options.headers.authorization, "Bearer " + "a".repeat(24));
    assert.match(received.options.body.get("image").name, /^reference_01\.png$/);
  } finally {
    globalThis.fetch = original;
  }
});

test("rejects unsupported reference image types before contacting ComfyUI", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("fetch should not run"); };
  try {
    const file = new File([new Uint8Array([1, 2, 3])], "reference.svg", { type: "image/svg+xml" });
    const result = await uploadComfyImage({
      COMFYUI_BASE_URL: "https://comfy.example.com",
      COMFYUI_API_TOKEN: "a".repeat(24)
    }, file);
    assert.equal(result.status, 400);
  } finally {
    globalThis.fetch = original;
  }
});

test("Studio reference image control uploads to ComfyUI and dispatches img2img", () => {
  const app = readFileSync(new URL("../public/App.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="image-reference" type="file" accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(app, /fetch\("\/api\/comfyui\/upload"/);
  assert.match(app, /referenceImage: \{ name: uploaded\.name/);
  assert.match(app, /denoise: 0\.55/);
});
