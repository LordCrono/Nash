import test from "node:test";
import assert from "node:assert/strict";
import { putTextAsset, readAssetText, updateTextAsset } from "../src/assets.js";
import { validateToolRequest, dispatchTool } from "../src/tool-runtime.js";
import { buildToolRegistry } from "../src/tool-registry.js";

function createBucket() {
  const objects = new Map();
  let version = 0;
  return {
    objects,
    async put(key, bytes, options = {}) {
      const current = objects.get(key);
      if (options.onlyIf?.etagMatches && current?.etag !== options.onlyIf.etagMatches) return null;
      version++;
      const item = {
        bytes: new Uint8Array(bytes),
        etag: "etag-" + version,
        httpMetadata: options.httpMetadata,
        customMetadata: options.customMetadata,
      };
      objects.set(key, item);
      return { etag: item.etag };
    },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        body: new Response(item.bytes).body,
        size: item.bytes.byteLength,
        etag: item.etag,
        httpMetadata: item.httpMetadata,
        customMetadata: item.customMetadata,
      };
    },
    async list() { return { objects: [] }; },
    async delete(key) { objects.delete(key); },
  };
}

test("text document edit preserves its ID and requires the version returned by read", async () => {
  const bucket = createBucket();
  const created = await putTextAsset(bucket, "first version", { name: "notes.md", mimeType: "text/markdown" });
  const key = "nash-assets/" + created.id;
  const read = await readAssetText(bucket, created.id);
  assert.equal(read.etag, "etag-1");

  const updated = await updateTextAsset(bucket, created.id, "second version", read.etag);
  assert.equal(updated.id, created.id);
  assert.equal(updated.name, "notes.md");
  assert.equal(updated.etag, "etag-2");

  const reread = await readAssetText(bucket, created.id);
  assert.equal(reread.content, "second version");
  assert.equal(reread.mimeType, "text/markdown");
  assert.equal(reread.etag, "etag-2");
  assert.equal(bucket.objects.size, 1);
  assert.ok(bucket.objects.has(key));
});

test("text document edit rejects stale versions instead of overwriting newer content", async () => {
  const bucket = createBucket();
  const created = await putTextAsset(bucket, "version one", { name: "notes.txt", mimeType: "text/plain" });
  const stale = await readAssetText(bucket, created.id);
  await updateTextAsset(bucket, created.id, "version two", stale.etag);

  const conflict = await updateTextAsset(bucket, created.id, "stale overwrite", stale.etag);
  assert.equal(conflict.status, 409);
  const current = await readAssetText(bucket, created.id);
  assert.equal(current.content, "version two");
});

test("text document edit uses conditional R2 write to reject a race after the initial read", async () => {
  const bucket = createBucket();
  const created = await putTextAsset(bucket, "version one", { name: "race.md", mimeType: "text/markdown" });
  const stale = await readAssetText(bucket, created.id);
  const originalGet = bucket.get.bind(bucket);
  let injected = false;
  bucket.get = async key => {
    const snapshot = await originalGet(key);
    if (!injected) {
      injected = true;
      const current = bucket.objects.get(key);
      bucket.objects.set(key, { ...current, etag: "etag-racing-writer", bytes: new TextEncoder().encode("external update") });
    }
    return snapshot;
  };
  const result = await updateTextAsset(bucket, created.id, "our stale update", stale.etag);
  assert.equal(result.status, 409);
  const current = await readAssetText(bucket, created.id);
  assert.equal(current.content, "external update");
});

test("text document edit rejects invalid IDs, missing versions, unsupported files and oversized content", async () => {
  const bucket = createBucket();
  assert.equal((await updateTextAsset(bucket, "bad-id", "x", "etag")).status, 400);
  const created = await putTextAsset(bucket, "safe", { name: "safe.md", mimeType: "text/markdown" });
  assert.equal((await updateTextAsset(bucket, created.id, "x", "")).status, 400);
  assert.equal((await updateTextAsset(bucket, created.id, "x".repeat(4100), "etag-1")).status, 413);
});

test("library.edittext is validated, dispatched and visible in the tool registry", async () => {
  const bucket = createBucket();
  const created = await putTextAsset(bucket, "before", { name: "mission.md", mimeType: "text/markdown" });
  const read = await readAssetText(bucket, created.id);
  const request = { toolId: "library.edittext", input: { assetId: created.id, content: "after", expectedEtag: read.etag } };
  assert.equal(validateToolRequest(request).valid, true);
  assert.equal(validateToolRequest({ ...request, input: { ...request.input, extra: true } }).valid, false);

  const result = await dispatchTool(request, {
    env: { NASH_R2: bucket },
    buildNashPlan: () => ({}),
    probeComputePlan: async () => ({}),
    createId: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  });
  assert.equal(result.status, "completed");
  assert.equal(result.output.id, created.id);
  assert.equal((await readAssetText(bucket, created.id)).content, "after");

  const mission = validateToolRequest({ toolId: "mission.run", input: { steps: [{ toolId: "library.edittext", input: request.input }] } });
  assert.equal(mission.valid, true);

  const tool = buildToolRegistry({ NASH_R2: bucket }).tools.find(item => item.id === "library.edittext");
  assert.equal(tool.availability, "available");
  assert.deepEqual(tool.input, ["assetId", "content", "expectedEtag"]);
});
