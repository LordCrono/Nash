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
});

test("Runway Dev model IDs checked on 2026-11-08 remain catalog-only until schema and account validation", () => {
  const expected = [
    ["gpt-image-2-6-flare", "gpt_image_2_6_flare", "GPT Image 2.6 Flare"],
    ["gpt-image-2-6-sunburst", "gpt_image_2_6_sunburst", "GPT Image 2.6 Sunburst"],
    ["nano-banana-2-1-runway", "nano_banana_2.1", "Nano Banana 2.1"],
    ["ideogram-vector-runway", "ideogram_vector", "Ideogram Vector"],
    ["gemini-omni-flash-1-2", "gemini_omni_flash_1.2", "Gemini Omni 1.2 Flash"],
    ["kling-4-flash", "kling_4_flash", "Kling 4.0 Flash"],
  ];
  assert.equal(catalog.updatedAt, "2026-11-08");
  assert.equal(catalog.models.length, 61);
  for (const [id, modelId, name] of expected) {
    const model = catalog.models.find(item => item.id === id);
    assert.ok(model, "missing " + id);
    assert.equal(model.modelId, modelId);
    assert.equal(model.name, name);
    assert.equal(model.nashStatus, "catalog_only");
    assert.equal(model.modelIdVerifiedAt, "2026-11-08");
    assert.equal(model.apiSchemaVerified, false);
  }
  assert.equal(catalog.providerCatalogVerification.runway_dev.officialModelCatalogCount, 64);
});


test("catalog marks only the verified FLUX route as connected", () => {
  assert.equal(catalog.models.filter(model => model.nashStatus === "connected_in_nash").length, 1);
  assert.equal(catalog.models.find(model => model.nashStatus === "connected_in_nash")?.id, "flux-1-schnell-cloudflare");
  assert.equal(catalog.models.filter(model => model.nashStatus === "catalog_only").length, 58);
  assert.equal(catalog.models.filter(model => model.nashStatus === "investigate").length, 1);
  assert.equal(catalog.models.filter(model => model.nashStatus === "backend_in_progress").length, 1);
});
