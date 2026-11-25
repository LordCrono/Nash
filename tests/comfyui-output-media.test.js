import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { getComfyOutput } from "../src/comfyui.js";

const env = {
  COMFYUI_BASE_URL: "https://comfy.example.com",
  COMFYUI_API_TOKEN: "test-token-that-is-long-enough",
};
const file = { filename: "NASH_00001.mp4", subfolder: "video", type: "output" };
function pngCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set([...type].map(char => char.charCodeAt(0)), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, pngCrc32(chunk.subarray(4, 8 + data.length)), false);
  return chunk;
}

function pngBytes() {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, 1, false);
  view.setUint32(4, 1, false);
  header[8] = 8;
  header[9] = 6;
  const rawPixel = new Uint8Array([0, 0, 0, 0, 0]);
  const compressed = new Uint8Array(deflateSync(rawPixel));
  const chunks = [pngChunk("IHDR", header), pngChunk("IDAT", compressed), pngChunk("IEND", new Uint8Array())];
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const output = new Uint8Array(signature.length + chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  output.set(signature, offset);
  offset += signature.length;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

function updatePngChunkCrc(bytes, type) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const chunkType = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    const crcOffset = offset + 8 + length;
    if (chunkType === type) {
      view.setUint32(crcOffset, pngCrc32(bytes.subarray(offset + 4, crcOffset)), false);
      return crcOffset;
    }
    offset = crcOffset + 4;
  }
  throw new Error("PNG chunk not found: " + type);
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
  const bytes = pngBytes();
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

test("ComfyUI output proxy rejects PNG with an invalid IDAT CRC", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const bytes = pngBytes();
  const crcOffset = updatePngChunkCrc(bytes, "IDAT");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(crcOffset, view.getUint32(crcOffset, false) ^ 1, false);
  globalThis.fetch = async () => new Response(bytes, {
    status: 200,
    headers: { "content-type": "image/png" },
  });

  const result = await getComfyOutput(env, {
    filename: "NASH_00001.png", subfolder: "", type: "output",
  });
  assert.equal(result.status, 502);
  assert.match(result.error, /PNG inválida/);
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
  const zeroWidth = pngBytes();
  new DataView(zeroWidth.buffer).setUint32(16, 0, false);
  updatePngChunkCrc(zeroWidth, "IHDR");
  const excessiveHeight = pngBytes();
  new DataView(excessiveHeight.buffer).setUint32(20, 9000, false);
  updatePngChunkCrc(excessiveHeight, "IHDR");
  for (const bytes of [zeroWidth, excessiveHeight]) {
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
