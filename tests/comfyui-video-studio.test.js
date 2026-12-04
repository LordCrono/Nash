import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("ComfyUI image generation keeps slow GPU jobs monitored and reports failures", async () => {
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  const comfyBranch = app.indexOf('else if (engine === "comfyui" || engine === "auto")');
  const imageStart = app.indexOf("let output = null;", comfyBranch);
  const imagePolling = app.slice(imageStart, app.indexOf('status.textContent = "Baixando o resultado do ComfyUI…";', imageStart));
  assert.match(imagePolling, /attempt < 225/);
  assert.match(imagePolling, /const pollDelay = Math\.min\(2000 \+ attempt \* 120, 8000\)/);
  assert.match(imagePolling, /window\.setTimeout\(resolve, pollDelay\)/);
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
