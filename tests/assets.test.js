import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Script } from "node:vm";
import { listAssets } from "../src/assets.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("Cloudflare serves only the dedicated public directory", async () => {
  const config = JSON.parse(await readFile(resolve(root, "wrangler.jsonc"), "utf8"));
  assert.equal(config.assets.directory, "./public");
  assert.equal(config.exports.NashMemory.storage, "sqlite");
  assert.equal(config.durable_objects.bindings[0].name, "NASH_MEMORY");
  assert.equal(config.previews.durable_objects.bindings[0].class_name, "NashMemory");
  assert.equal(config.previews.vars.NASH_CONTROL_ENABLED, "true");
  assert.equal(config.vars?.NASH_CONTROL_ENABLED, undefined);
  const workerSource = await readFile(resolve(root, "src/index.js"), "utf8");
  assert.match(workerSource, /microphone=\(self\)/);
  const html = await readFile(resolve(root, "public/index.html"), "utf8");
  const app = await readFile(resolve(root, "public/App.js"), "utf8");
  const styles = await readFile(resolve(root, "public/style.css"), "utf8");
  assert.match(html, /id="voice-input"/);
  assert.match(html, /id="voice-toggle"/);
  assert.match(html, /id="google-search"/);
  assert.match(app, /googleSearch: Boolean\(googleSearchToggle\?\.checked\)/);
  assert.match(app, /appendResearchSources/);
  assert.match(styles, /\.message-sources/);
  assert.match(app, /SpeechRecognition \|\| window\.webkitSpeechRecognition/);
  assert.match(app, /speechSynthesis\.speak/);
  assert.match(styles, /\.voice-controls/);
  const previewWorkflow = await readFile(resolve(root, ".github/workflows/nash-preview.yml"), "utf8");
  assert.match(previewWorkflow, /GITHUB_ACTIONS_TOKEN: \$\{\{ secrets\.GITHUB_ACTIONS_TOKEN \}\}/);
  assert.match(previewWorkflow, /put_preview_secret GITHUB_ACTIONS_TOKEN/);
  assert.match(previewWorkflow, /NASH_PREVIEW_URL=\$NASH_PREVIEW_URL/);
  assert.match(previewWorkflow, /feat\/nash-chatgpt-mcp/);
  assert.ok(previewWorkflow.includes("feat/nash-multi-model-council"));
  for (const file of ["index.html", "App.js", "style.css"]) {
    await access(resolve(root, "public", file));
  }
  for (const privatePath of ["src/index.js", "src/evolver.js", "src/memory.js", "wrangler.jsonc", "package.json", "tests/worker.test.js"]) {
    await assert.rejects(access(resolve(root, "public", privatePath)));
  }
});


test("NASH frontend recovery integration is syntactically valid and wired to the recovery API", async () => {
  const app = await readFile(resolve(root, "public/App.js"), "utf8");
  const html = await readFile(resolve(root, "public/index.html"), "utf8");
  const workerSource = await readFile(resolve(root, "src/index.js"), "utf8");
  assert.doesNotThrow(() => new Script(app));
  assert.match(app, /\/api\/conversations/);
  assert.match(app, /\/api\/assets/);
  assert.match(html, /id="video-workflow-form"/);
  assert.match(html, /id="realtime-start"/);
  assert.match(html, /id="google-workspace-title"/);
  assert.match(app, /\/api\/google\/oauth\/start/);
  assert.match(app, /\/api\/google\//);
  assert.match(app, /\/api\/google\//);
  assert.match(app, /toolId: "voice\.realtime"/);
  assert.match(app, /\/api\/tools\/execute/);
  assert.match(app, /RTCPeerConnection/);
  assert.match(app, /\/api\/comfyui\/jobs/);
  assert.match(app, /injectVideoPrompt/);
  assert.match(app, /asset-upload-form/);
  assert.match(html, /id="asset-library-title"/);
  assert.match(workerSource, /NASH_R2/);
  assert.match(app, /conversation-history-load/);
  assert.match(app, /conversation-history-clear/);
  assert.match(app, /\/api\/evolution\/recover/);
  assert.match(app, /requestEvolutionRecovery\("evolution_execute"/);
  assert.match(app, /requestEvolutionRecovery\("evolution_propose"/);
});


test("ComfyUI image studio is connected to authenticated submit, status and output routes", async () => {
  const html = await readFile(resolve(root, "public/index.html"), "utf8");
  const app = await readFile(resolve(root, "public/App.js"), "utf8");
  const workerSource = await readFile(resolve(root, "src/index.js"), "utf8");
  const comfySource = await readFile(resolve(root, "src/comfyui.js"), "utf8");
  assert.match(html, /id="image-engine"/);
  assert.match(html, /value="comfyui"/);
  assert.match(app, /\/api\/comfyui\/generate/);
  assert.match(app, /\/api\/comfyui\/jobs\//);
  assert.match(app, /\/api\/comfyui\/output\?/);
  assert.match(app, /ComfyUI processando a imagem/);
  assert.match(workerSource, /COMFYUI_CHECKPOINT/);
  assert.match(workerSource, /buildComfyTxt2ImgWorkflow/);
  assert.match(comfySource, /class_type: "KSampler"/);
  assert.match(comfySource, /class_type: "SaveImage"/);
  assert.doesNotThrow(() => new Script(app));
});


test("R2 asset pagination rejects invalid cursors and malformed provider responses", async () => {
  let calls = 0;
  const bucket = { async list(options) { calls++; return { objects: [], truncated: false }; } };
  const invalidCursor = await listAssets(bucket, " ".repeat(2049));
  assert.equal(invalidCursor.status, 400);
  assert.equal(calls, 0);

  const malformedObjects = await listAssets({ async list() { return { objects: null, truncated: false }; } });
  assert.equal(malformedObjects.status, 502);
  const malformedTruncated = await listAssets({ async list() { return { objects: [], truncated: "true" }; } });
  assert.equal(malformedTruncated.status, 502);
  const missingCursor = await listAssets({ async list() { return { objects: [], truncated: true }; } });
  assert.equal(missingCursor.status, 502);
});

test("R2 asset listing exposes only valid NASH asset keys and preserves pagination cursor", async () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  let options;
  const bucket = {
    async list(input) {
      options = input;
      return {
        objects: [
          { key: "nash-assets/" + id, customMetadata: { name: "../beat.wav" }, httpMetadata: { contentType: "audio/wav" }, size: 512, uploaded: new Date("2026-11-05T12:00:00.000Z") },
          { key: "nash-assets/../../private", customMetadata: { name: "private" }, size: 12 },
          { key: "other-prefix/" + id, customMetadata: { name: "wrong prefix" }, size: 10 },
        ],
        truncated: true,
        cursor: "opaque-next-page-token",
      };
    },
  };
  const page = await listAssets(bucket, "previous-page-token");
  assert.equal(options.prefix, "nash-assets/");
  assert.equal(options.limit, 100);
  assert.equal(options.cursor, "previous-page-token");
  assert.equal(page.assets.length, 1);
  assert.equal(page.assets[0].id, id);
  assert.equal(page.assets[0].name, "beat.wav");
  assert.equal(page.assets[0].mimeType, "audio/wav");
  assert.equal(page.assets[0].size, 512);
  assert.equal(page.truncated, true);
  assert.equal(page.cursor, "opaque-next-page-token");
});
