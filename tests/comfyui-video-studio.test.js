import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("ComfyUI image generation keeps slow GPU jobs monitored and reports failures", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const comfyBranch = app.indexOf('else if (engine === "comfyui" || engine === "auto")');
  const imageStart = app.indexOf("let output = null;", comfyBranch);
  const imagePolling = app.slice(imageStart, app.indexOf('status.textContent = "Baixando o resultado do ComfyUI…";', imageStart));
  assert.match(imagePolling, /attempt < 225/);
  assert.match(imagePolling, /setTimeout\(resolve, 8000\)/);
  assert.match(imagePolling, /state\.state === "failed"/);
  assert.match(imagePolling, /ID da tarefa: /);
});

test("Video Studio stops polling when ComfyUI reports completion without media", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const videoPolling = app.slice(app.indexOf('const videoWorkflowForm = byId("video-workflow-form")'));
  assert.match(videoPolling, /if \(state\.state === "completed"\) \{/);
  assert.match(videoPolling, /state\.outputs\.length === 0/);
  assert.match(videoPolling, /concluiu o workflow, mas não retornou arquivos de mídia/);
  assert.match(videoPolling, /if \(state\.state === "failed"\)/);
  assert.match(videoPolling, /attempt < 240/);
  assert.match(videoPolling, /A geração não terminou dentro de 30 minutos/);
});


test("Video Studio loads the built-in Wan workflow when no custom JSON is selected", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const videoStart = app.indexOf('const videoWorkflowForm = byId("video-workflow-form")');
  const videoHandler = app.slice(videoStart);
  assert.match(videoHandler, /if \(file\) \{/);
  assert.match(videoHandler, /\/workflows\/wan2\.1-t2v-1\.3b-api\.json/);
  assert.match(videoHandler, /presetResponse\.ok/);
  assert.match(videoHandler, /workflowText = await presetResponse\.text\(\)/);
  assert.match(html, /id="video-workflow-file"[^>]*accept="application\/json,\.json">/);
  assert.match(html, /workflow Wan 2\.1 T2V 1\.3B/);
});
