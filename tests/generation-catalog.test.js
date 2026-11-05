import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const catalog = JSON.parse(await readFile(new URL("../config/generation-models.json", import.meta.url), "utf8"));

test("generation catalog has unique stable ids and valid provider references", () => {
  assert.ok(Array.isArray(catalog.models) && catalog.models.length >= 50);
  const ids = catalog.models.map(model => model.id);
  assert.equal(new Set(ids).size, ids.length);
  const providers = new Set(catalog.providers.map(provider => provider.id));
  for (const model of catalog.models) {
    assert.ok(providers.has(model.provider), `unknown provider for ${model.id}`);
    assert.ok(["image", "video", "audio", "3d"].includes(model.modality));
    assert.ok(["connected_in_nash", "backend_in_progress", "catalog_only", "investigate"].includes(model.nashStatus));
    assert.ok(Array.isArray(model.inputs) && model.inputs.length > 0);
    assert.ok(Array.isArray(model.outputs) && model.outputs.length > 0);
  }
});

test("catalog does not overstate unconfigured providers as connected", () => {
  const connected = catalog.models.filter(model => model.nashStatus === "connected_in_nash");
  assert.deepEqual(connected.map(model => model.id), ["flux-1-schnell-cloudflare"]);
  assert.ok(catalog.models.some(model => model.id === "seedance-2-5-runway" && model.nashStatus === "catalog_only"));
  assert.ok(catalog.models.some(model => model.id === "higgsfield-genjutsu" && model.nashStatus === "catalog_only"));
  assert.ok(catalog.models.some(model => model.id === "comfyui-workflows" && model.nashStatus === "backend_in_progress"));
  assert.ok(catalog.models.some(model => model.id === "nano-banana-2-direct-google" && model.modelId === "gemini-3.1-flash-image" && model.nashStatus === "backend_in_progress"));
});
