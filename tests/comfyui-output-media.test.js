import test from "node:test";
import assert from "node:assert/strict";
import { getComfyOutput } from "../src/comfyui.js";

const env = {
  COMFYUI_BASE_URL: "https://comfy.example.com",
  COMFYUI_API_TOKEN: "test-token-that-is-long-enough",
};
const file = { filename: "NASH_00001.mp4", subfolder: "video", type: "output" };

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
