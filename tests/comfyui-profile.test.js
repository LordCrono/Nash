import test from "node:test";
import assert from "node:assert/strict";
import { buildComfyTxt2ImgWorkflow } from "../src/comfyui.js";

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
