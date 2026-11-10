import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const notebook = JSON.parse(await readFile(new URL("../colab/NASH_ComfyUI_Colab.ipynb", import.meta.url), "utf8"));
const cells = notebook.cells.map(cell => (cell.source || []).join(""));
const source = cells.join("\n");
const computeGuide = await readFile(new URL("../docs/COMPUTE_MANAGER.md", import.meta.url), "utf8");
const higgsfieldGuide = await readFile(new URL("../docs/HIGGSFIELD_COMFYUI_INTEGRATION.md", import.meta.url), "utf8");

test("managed Colab notebook does not start a public service or tunnel", () => {
  assert.doesNotMatch(source, /cloudflared|ngrok|web\.run_app|uvicorn|serve_forever|subprocess\.Popen/i);
  assert.match(source, /Não inicia servidor web nem túnel público/);
});

test("managed Colab notebook excludes Genjutsu deepfake workflow", () => {
  assert.doesNotMatch(source, /GENJUTSU_MODEL|RUN_GENJUTSU|higgsfield-genjutsu-motion-transfer-v1-0/i);
  assert.match(source, /Genjutsu não é permitido em runtimes gerenciados do Colab/);
  assert.match(source, /proíbe criar deepfakes/i);
});

test("paid Higgsfield generations remain disabled by default", () => {
  assert.match(source, /RUN_SOUL2 = False/);
  assert.match(source, /RUN_SEEDANCE = False/);
  assert.match(source, /mode="estimate_only"/);
});

test("Colab documentation separates manual Free use from Enterprise API", () => {
  assert.match(computeGuide, /notebookRuntimes/);
  assert.match(computeGuide, /notebookExecutionJobs/);
  assert.match(computeGuide, /projeto Google Cloud/);
  assert.match(computeGuide, /não iniciar ComfyUI como servidor/);
  assert.match(higgsfieldGuide, /foi removido do notebook/);
});
