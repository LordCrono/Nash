import test from "node:test";
import assert from "node:assert/strict";
import { getComfyOutput } from "../src/comfyui.js";

const env = {
  COMFYUI_BASE_URL: "https://comfy.example.com",
  COMFYUI_API_TOKEN: "test-token-that-is-long-enough",
};
const file = { filename: "NASH_00001.mp4", subfolder: "video", type: "output" };
function pngBytes(width = 512, height = 512) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8;
  bytes[25] = 2;
  return bytes;
}


test("ComfyUI output proxy accepts and preserves MP4 media", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /\/view\?/);
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.authorization, "Bearer " + env.COMFYUI_API_TOKEN);
    return new Response(bytes, { status: 200, headers: { "content-type": "video/mp4" } });
  };

  const result = await getComfyOutput(env, file);
  assert.equal(result.mimeType, "video/mp4");
  assert.deepEqual(Array.from(new Uint8Array(result.buffer)), Array.from(bytes));
});

test("ComfyUI output proxy rejects unsupported media MIME types with media-neutral errors", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response("not media", {
    status: 200,
    headers: { "content-type": "text/html" },
  });

  const result = await getComfyOutput(env, file);
  assert.equal(result.status, 502);
  assert.match(result.error, /formato de mídia não permitido/);
});

test("ComfyUI output proxy rejects empty MP4 bodies as empty media", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(new Uint8Array(), {
    status: 200,
    headers: { "content-type": "video/mp4" },
  });

  const result = await getComfyOutput(env, file);
  assert.equal(result.status, 502);
  assert.match(result.error, /mídia vazia/);
});

test("ComfyUI output proxy accepts and preserves WAV audio media", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const bytes = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 65, 86, 69]);
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /filename=NASH_voice\.wav/);
    assert.equal(options.redirect, "manual");
    return new Response(bytes, { status: 200, headers: { "content-type": "audio/wav" } });
  };

  const result = await getComfyOutput(env, {
    filename: "NASH_voice.wav",
    subfolder: "audio",
    type: "output",
  });
  assert.equal(result.mimeType, "audio/wav");
  assert.deepEqual(Array.from(new Uint8Array(result.buffer)), Array.from(bytes));
});


test("ComfyUI output proxy accepts PNG only when signature and IHDR dimensions are valid", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const bytes = pngBytes(512, 512);
  globalThis.fetch = async () => new Response(bytes, {
    status: 200,
    headers: { "content-type": "image/png" },
  });

  const result = await getComfyOutput(env, {
    filename: "NASH_00001.png", subfolder: "", type: "output",
  });
  assert.equal(result.mimeType, "image/png");
  assert.deepEqual(Array.from(new Uint8Array(result.buffer)), Array.from(bytes));
});

test("ComfyUI output proxy rejects PNG MIME with a non-PNG signature", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(new Uint8Array(40), {
    status: 200,
    headers: { "content-type": "image/png" },
  });

  const result = await getComfyOutput(env, {
    filename: "NASH_00001.png", subfolder: "", type: "output",
  });
  assert.equal(result.status, 502);
  assert.match(result.error, /PNG inválida/);
});

test("ComfyUI output proxy rejects PNG with zero or excessive IHDR dimensions", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const bytes of [pngBytes(0, 512), pngBytes(512, 9000)]) {
    globalThis.fetch = async () => new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/png" },
    });
    const result = await getComfyOutput(env, {
      filename: "NASH_00001.png", subfolder: "", type: "output",
    });
    assert.equal(result.status, 502);
    assert.match(result.error, /PNG inválida/);
  }
});
