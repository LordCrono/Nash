import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Script } from "node:vm";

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


test("chat synchronization serializes writes and restores remote chats before archive fallback", async () => {
  const app = await readFile(resolve(root, "public/App.js"), "utf8");
  assert.doesNotThrow(() => new Script(app));
  assert.match(app, /const chatSyncQueue = new Map\\(\\)/);
  assert.match(app, /previous\\.catch\\(\\(\\) => false\\)\\.then/);
  assert.match(app, /chatRestorePromise = loadSyncedChats\\(\\)/);
  assert.match(app, /await chatRestorePromise/);
  assert.match(app, /Conversa salva e sincronizada com sua conta/);
  assert.match(app, /não foi possível confirmar a recuperação remota/);
  assert.match(app, /Recuperação parcial · uma ou mais conversas ainda não foram confirmadas pelo servidor/);
  assert.match(app, /synchronizationConfirmed/);
  assert.match(app, /Não foi possível listar as conversas · HTTP/);
  assert.match(app, /índice de conversas inválido/);
  assert.match(app, /validRemoteChats\\.length === payload\\.chats\\.length/);
  assert.match(app, /remote\\.id !== meta\\.id/);
  assert.match(app, /Number\\.isFinite\\(Date\\.parse\\(remote\\.updatedAt\\)\\)/);
  assert.doesNotMatch(app, /seus dados locais foram preservados|seus chats locais continuam preservados/);
});


test("NASH core prompt includes the continuous execution and evidence policy", async () => {
  const workerSource = await readFile(resolve(root, "src/index.js"), "utf8");
  assert.match(workerSource, /NASH_CONTINUOUS_EXECUTION_POLICY/);
  assert.match(workerSource, /NASH_MUSIC_CREATIVE_PROMPT/);
});
