import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("ships a native ComfyUI Wan 2.1 T2V API workflow for NASH Studio", async () => {
  const raw = await readFile(new URL("../public/workflows/wan2.1-t2v-1.3b-api.json", import.meta.url), "utf8");
  const workflow = JSON.parse(raw);
  assert.equal(workflow["37"].class_type, "UNETLoader");
  assert.equal(workflow["37"].inputs.unet_name, "wan2.1_t2v_1.3B_fp16.safetensors");
  assert.equal(workflow["38"].inputs.type, "wan");
  assert.equal(workflow["40"].class_type, "EmptyHunyuanLatentVideo");
  assert.equal(workflow["40"].inputs.width, 832);
  assert.equal(workflow["40"].inputs.height, 480);
  assert.equal(workflow["6"].inputs.text, "{{NASH_PROMPT}}");
  assert.equal(workflow["49"].class_type, "CreateVideo");
  assert.equal(workflow["50"].class_type, "SaveVideo");
  assert.equal(workflow["50"].inputs.video[0], "49");
  assert.ok(Object.values(workflow).every(node => node && typeof node.class_type === "string"));
});
