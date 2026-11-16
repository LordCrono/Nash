import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
