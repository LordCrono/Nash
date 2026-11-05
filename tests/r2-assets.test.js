import test from "node:test";
import assert from "node:assert/strict";
import { listAssets, normalizeAssetMime, normalizeAssetName, putAsset, readAssetBytes, readAsset, removeAsset } from "../src/assets.js";

function bucketMock() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      objects.set(key, { bytes, options, uploaded: new Date() });
      return {};
    },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        body: new Response(item.bytes).body,
        size: item.bytes.byteLength,
        httpMetadata: item.options.httpMetadata,
        customMetadata: item.options.customMetadata,
      };
    },
    async head(key) { return objects.has(key) ? {} : null; },
    async delete(key) { objects.delete(key); },
    async list({ prefix, limit }) {
      return {
        objects: [...objects.entries()].filter(([key]) => key.startsWith(prefix)).slice(0, limit).map(([key, item]) => ({
          key, size: item.bytes.byteLength, uploaded: item.uploaded,
          httpMetadata: item.options.httpMetadata, customMetadata: item.options.customMetadata,
        })),
        truncated: false,
        cursor: undefined,
      };
    },
  };
}

test("asset names and MIME types reject traversal and unsupported content", () => {
  assert.equal(normalizeAssetName("../private.png"), "private.png");
  assert.equal(normalizeAssetName("  capa\nfinal.png  "), "capa final.png");
  assert.equal(normalizeAssetName(""), null);
  assert.equal(normalizeAssetMime("image/png; charset=binary"), "image/png");
  assert.equal(normalizeAssetMime("text/html"), null);
  assert.equal(normalizeAssetMime("image/svg+xml"), null);
});

test("R2 asset round-trip stores private metadata, lists, reads and deletes", async () => {
  const bucket = bucketMock();
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const uploaded = await putAsset(bucket, bytes, { name: "capa.png", mimeType: "image/png" });
  assert.equal(uploaded.name, "capa.png");
  assert.equal(uploaded.mimeType, "image/png");
  assert.equal(uploaded.size, 4);
  const listing = await listAssets(bucket);
  assert.equal(listing.assets.length, 1);
  assert.equal(listing.assets[0].id, uploaded.id);
  const fetched = await readAsset(bucket, uploaded.id);
  assert.equal(fetched.mimeType, "image/png");
  assert.equal(fetched.name, "capa.png");
  assert.deepEqual([...new Uint8Array(await new Response(fetched.body).arrayBuffer())], [...bytes]);
  assert.deepEqual(await removeAsset(bucket, uploaded.id), { deleted: true, id: uploaded.id });
  assert.equal((await readAsset(bucket, uploaded.id)).status, 404);
});

test("R2 asset adapter rejects invalid IDs, unsupported MIME, empty and oversized files", async () => {
  const bucket = bucketMock();
  assert.equal((await readAsset(bucket, "../secret")).status, 400);
  assert.equal((await removeAsset(bucket, "not-an-id")).status, 400);
  assert.equal((await putAsset(bucket, new Uint8Array([1]), { name: "x.html", mimeType: "text/html" })).status, 400);
  assert.equal((await putAsset(bucket, new Uint8Array(), { name: "empty.png", mimeType: "image/png" })).status, 413);
  assert.equal((await putAsset(bucket, new Uint8Array(25 * 1024 * 1024 + 1), { name: "large.png", mimeType: "image/png" })).status, 413);
});

test("R2 adapter reports missing bucket instead of simulating storage", async () => {
  assert.equal((await putAsset(null, new Uint8Array([1]), { name: "a.png", mimeType: "image/png" })).status, 503);
  assert.equal((await listAssets(null)).status, 503);
  assert.equal((await readAsset(null, "123e4567-e89b-42d3-a456-426614174000")).status, 503);
  assert.equal((await removeAsset(null, "123e4567-e89b-42d3-a456-426614174000")).status, 503);
});

test("R2 upload body reader enforces size while streaming", async () => {
  const request = new Request("https://nash.example/upload", { method: "POST", body: new Uint8Array([1, 2, 3]) });
  const read = await readAssetBytes(request);
  assert.deepEqual([...read.bytes], [1, 2, 3]);
  const empty = await readAssetBytes(new Request("https://nash.example/upload", { method: "POST" }));
  assert.equal(empty.status, 413);
});
