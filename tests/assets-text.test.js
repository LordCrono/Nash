import test from "node:test";
import assert from "node:assert/strict";
import { putTextAsset, readAssetText, convertTextAsset } from "../src/assets.js";

function createBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) {
      objects.set(key, { bytes: new Uint8Array(bytes), httpMetadata: options.httpMetadata, customMetadata: options.customMetadata });
    },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return { body: new Response(item.bytes).body, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata };
    },
    async list({ prefix }) {
      return { objects: [...objects.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({
        key, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata,
      })) };
    },
    async delete(key) { objects.delete(key); },
  };
}

test("text library stores and reads Markdown, CSV, plain text and JSON safely", async () => {
  const bucket = createBucket();
  const content = "# Plano NASH\n\n- Orquestrador\n- Memória";
  const saved = await putTextAsset(bucket, content, { name: "plano.md", mimeType: "text/markdown" });
  assert.ok(saved.id);
  assert.equal(saved.name, "plano.md");
  const read = await readAssetText(bucket, saved.id);
  assert.equal(read.content, content);
  assert.equal(read.mimeType, "text/markdown");
  assert.equal(read.size, new TextEncoder().encode(content).byteLength);
});

test("text library rejects unsupported formats, empty documents and content above 4 KB", async () => {
  const bucket = createBucket();
  assert.equal((await putTextAsset(bucket, "x", { name: "script.js", mimeType: "text/javascript" })).status, 400);
  assert.equal((await putTextAsset(bucket, " ", { name: "empty.txt", mimeType: "text/plain" })).status, 400);
  assert.equal((await putTextAsset(bucket, "x".repeat(4100), { name: "large.txt", mimeType: "text/plain" })).status, 413);
});

test("text conversion creates a new asset and preserves the original", async () => {
  const bucket = createBucket();
  const source = await putTextAsset(bucket, 'name,score\n"Smoky, A",10\nNash,20', { name: "scores.csv", mimeType: "text/csv" });
  const converted = await convertTextAsset(bucket, source.id, "application/json");
  assert.ok(converted.id);
  assert.equal(converted.sourceId, source.id);
  assert.equal(converted.name, "scores.json");
  assert.equal(converted.conversion, "text/csv -> application/json");
  const json = await readAssetText(bucket, converted.id);
  assert.deepEqual(JSON.parse(json.content), [
    { name: "Smoky, A", score: "10" },
    { name: "Nash", score: "20" },
  ]);
  assert.ok(bucket.objects.has("nash-assets/" + source.id));
});

test("text conversion rejects unsupported and malformed conversions", async () => {
  const bucket = createBucket();
  const pdf = await putTextAsset(bucket, "not really a PDF", { name: "fake.txt", mimeType: "text/plain" });
  assert.equal((await convertTextAsset(bucket, pdf.id, "application/pdf")).status, 400);
  const badJson = await putTextAsset(bucket, "{bad json", { name: "broken.json", mimeType: "application/json" });
  assert.equal((await convertTextAsset(bucket, badJson.id, "text/csv")).status, 400);
});
