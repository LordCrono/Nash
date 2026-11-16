import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("ships a native ComfyUI Wan 2.1 T2V API workflow for NASH Studio", async () => {
  const raw = await readFile(new URL("../public/workflows/wan2.1-t2v-1.3b-api.json", import.meta.url), "utf8");
  const workflow = JSON.parse(raw);
  assert.equal(workflow["37"].class_type, "UNETLoader");
  assert.equal(workflow["37"].inputs.unet_name, "wan2.1_t2v_1.3B_fp16.safetensors");
  assert.equal(workflow["38"].class_type, "CLIPLoader");
  assert.equal(workflow["38"].inputs.type, "wan");
  assert.equal(workflow["39"].class_type, "VAELoader");
  assert.equal(workflow["40"].class_type, "EmptyHunyuanLatentVideo");
  assert.equal(workflow["40"].inputs.width, 832);
  assert.equal(workflow["40"].inputs.height, 480);
  assert.equal(workflow["40"].inputs.length, 33);
  assert.equal(workflow["40"].inputs.batch_size, 1);
  assert.equal(workflow["6"].inputs.text, "{{NASH_PROMPT}}");
  assert.equal(workflow["3"].inputs.steps, 30);
  assert.equal(workflow["49"].class_type, "CreateVideo");
  assert.equal(workflow["49"].inputs.fps, 16);
  assert.equal(workflow["49"].inputs.bit_depth, "auto");
  assert.equal(workflow["49"].inputs.codec, "none");
  assert.equal(workflow["49"].inputs.color_space, "sRGB");
  assert.equal(workflow["50"].class_type, "SaveVideo");
  assert.equal(workflow["50"].inputs.video[0], "49");
  assert.equal(workflow["50"].inputs.format, "auto");
  assert.equal(workflow["50"].inputs["format.codec"], "auto");
  assert.equal("codec" in workflow["50"].inputs, false);
  assert.ok(Object.values(workflow).every(node => node && typeof node.class_type === "string"));

  const nodeIds = new Set(Object.keys(workflow));
  const references = Object.values(workflow).flatMap(node =>
    Object.values(node.inputs || {}).filter(value =>
      Array.isArray(value) && value.length === 2 &&
      typeof value[0] === "string" && /^[0-9]+$/.test(value[0])
    )
  );
  assert.ok(references.length > 0, "workflow must contain connected node references");
  assert.ok(references.every(([nodeId]) => nodeIds.has(nodeId)),
    "every input link must reference a node present in the workflow");
});

test("Colab and Kaggle notebooks include an opt-in embedded Wan MP4 smoke test", async () => {
  for (const filename of ["NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"]) {
    const raw = await readFile(new URL("../notebooks/" + filename, import.meta.url), "utf8");
    const notebook = JSON.parse(raw);
    const source = notebook.cells
      .filter(cell => cell.cell_type === "code")
      .map(cell => Array.isArray(cell.source) ? cell.source.join("") : cell.source)
      .join("\n");
    assert.match(source, /if ENABLE_WAN_VIDEO:/, filename + " must keep Wan generation opt-in");
    assert.match(source, /wan_workflow = \{/, filename + " must embed the API workflow without fetching the private repo");
    assert.match(source, /wan2\.1_t2v_1\.3B_fp16\.safetensors/, filename + " must use the Wan 2.1 checkpoint");
    assert.match(source, /NASH_first_video/, filename + " must save the generated video");
    assert.match(source, /video_formats/, filename + " must validate the video MIME and signature");
    assert.match(source, /range\(900\)/, filename + " must allow a bounded long-running video job");
    assert.doesNotMatch(source, /raw\.githubusercontent\.com/, filename + " must not fetch code from the private repository");
  }
});
