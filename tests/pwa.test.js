import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const readBytes = path => readFile(new URL(path, import.meta.url));

test("PWA manifest defines a standalone cloud app and icons", async () => {
  const manifest = JSON.parse(await read("../public/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some(icon => icon.src === "/icons/nash-192.png" && icon.sizes === "192x192"));
  assert.ok(manifest.icons.some(icon => icon.src === "/icons/nash-512.png" && icon.sizes === "512x512"));
  assert.match(await read("../public/index.html"), /apple-touch-icon[^>]+apple-touch-icon\.png/);
});


test("PWA icons are valid PNG files with the required dimensions", async () => {
  for (const [path, size] of [["../public/icons/nash-192.png", 192], ["../public/icons/nash-512.png", 512], ["../public/icons/apple-touch-icon.png", 180]]) {
    const bytes = await readBytes(path);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
  }
});

test("PWA shell registers its service worker", async () => {
  const app = await read("../public/App.js");
  const html = await read("../public/index.html");
  assert.match(app, /serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(app, /beforeinstallprompt/);
  assert.match(app, /Adicionar à Tela de Início/);
  assert.ok(html.indexOf('id="install-hint"') < html.indexOf('id="login-panel"'), "install help stays visible before login state changes");
  const chatStorage = await read("../public/chat-storage.js");
  assert.doesNotMatch(app, /localStorage|sessionStorage|indexedDB/, "the UI delegates local chat storage to its bounded module");
  assert.match(chatStorage, /MAX_CHATS = 60/);
  assert.match(chatStorage, /root\.localStorage/);
  assert.match(html, /chat-storage-privacy-note/);
});

test("service worker never caches API, MCP, or OAuth traffic", async () => {
  const sw = await read("../public/sw.js");
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(sw, /url\.pathname === "\/mcp"/);
  assert.match(sw, /url\.pathname\.startsWith\("\/\.well-known\/"\)/);
  assert.match(sw, /request\.method !== "GET"/);
  for (const asset of ["/icons/nash-192.png", "/icons/nash-512.png", "/icons/apple-touch-icon.png"]) assert.ok(sw.includes(asset), "service worker must cache " + asset);
});


test("PWA shell cache is versioned so a fresh install receives the updated app shell", async () => {
  const sw = await read("../public/sw.js");
  const html = await read("../public/index.html");
  assert.match(sw, /nash-shell-v41/);
  assert.ok(html.includes("Olá! Eu sou o <span>NASH.</span>"));
  assert.match(html, /Mais opções e ferramentas/);
  assert.match(html, /data-chat-prompt/);
  assert.match(html, /image-studio-panel/);
  assert.match(html, /text-size-toggle/);
  assert.ok(sw.includes("/style.css?v=nash-compact-chat-2"));
  assert.ok(sw.includes("/neon-auth.js?v=nash-neon-auth-1"));
  assert.ok(sw.includes("/App.js?v=nash-multichat-isolation-1"));
  assert.ok(sw.includes("/chat-storage.js?v=nash-multichat-isolation-1"));
  assert.ok(sw.includes("/icons/apple-touch-icon.png"));
  assert.ok(sw.includes("/icons/nash-192.png"));
  assert.ok(sw.includes("/icons/nash-512.png"));

});


test("new chat is not archived until it contains a valid user message", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  assert.match(html, /id="new-chat-button"/);
  assert.match(app, /chatStorage\?\.createSnapshot\?\.\(activeChatId, history\)/);
  assert.match(app, /if \(!chat\) return Promise\.resolve\(false\)/);
  assert.match(app, /newChatButton\.addEventListener\("click", createNewChat\)/);
  assert.match(app, /function createNewChat\(\) \{\s*saveActiveChat\(\)/);
});

test("realtime voice assistant responses are saved to the chat that originated the turn", async () => {
  const app = await read("../public/App.js");
  assert.ok(app.includes('payload.type === "response.done"'));
  assert.ok(app.includes("const targetChatId = liveAssistantChatId || activeChatId;"));
  assert.ok(app.includes('appendMessageToChat(targetChatId, { role: "assistant", content: responseText })'));
  assert.ok(app.includes("liveAssistantChatId = null;"));
});

test("async chat replies remain attached to the conversation that started the request", async () => {
  const app = await read("../public/App.js");
  assert.match(app, /const requestChatId = activeChatId/);
  assert.match(app, /const requestMessages = history\.slice\(-10\)/);
  assert.match(app, /appendMessageToChat\(requestChatId, replyMessage\)/);
  assert.match(app, /appendMessageToChat\(requestChatId, \{ role: "assistant", content: errorMessage \}\)/);
  assert.match(app, /function appendMessageToChat\(chatId, message\)/);
  assert.match(app, /chatStorage\?\.appendMessage\?\.\(existing, message\)/);
  assert.match(app, /monitorComfyJob\(data\.promptId, requestChatId\)/);
});

test("realtime voice turns stay with the chat active when each user transcript arrived", async () => {
  const app = await read("../public/App.js");
  assert.match(app, /liveAssistantChatId = activeChatId/);
  assert.match(app, /appendMessageToChat\(liveAssistantChatId, userMessage\)/);
  assert.match(app, /appendMessageToChat\(targetChatId, \{ role: "assistant", content: responseText \}\)/);
  assert.match(app, /if \(visibleInActiveChat && !liveAssistantNode\?\.isConnected\) addMessage\(responseText, "assistant"\)/);
});

test("every visible action control is wired to a real handler", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  const requiredBindings = [
    /text-size-toggle[\s\S]{0,180}addEventListener\("click"/,
    /installButton\.addEventListener\("click"/,
    /capability-refresh[\s\S]{0,180}addEventListener\("click"/,
    /taskRefresh\.addEventListener\("click"/,
    /taskForm\.addEventListener\("submit"/,
    /memoryLoad\.addEventListener\("click"/,
    /memorySave\.addEventListener\("click"/,
    /memoryClear\.addEventListener\("click"/,
    /inspectButton\.addEventListener\("click"/,
    /previewButton\.addEventListener\("click"/,
    /executeButton\.addEventListener\("click"/,
    /proposeButton\.addEventListener\("click"/,
    /applyButton\.addEventListener\("click"/,
    /refreshStudyJournal\.addEventListener\("click"/,
    /voiceToggleButton\.addEventListener\("click"/,
    /voiceInputButton\.addEventListener\("click"/,
    /imageForm\.addEventListener\("submit"/,
    /imageShareButton\.addEventListener\("click"/,
    /imageCopyPromptButton\.addEventListener\("click"/,
    /form\.addEventListener\("submit"/,
    /logout\.addEventListener\("click"/,
    /data-chat-prompt[\s\S]{0,220}addEventListener\("click"/,
    /data-image-prompt[\s\S]{0,220}addEventListener\("click"/
  ];
  for (const binding of requiredBindings) assert.match(app, binding, "missing UI action handler: " + binding);
  for (const id of ["text-size-toggle", "install-app", "capability-refresh", "task-refresh", "task-submit",
    "memory-load", "memory-save", "memory-clear", "evolver-inspect", "preview-deploy",
    "evolver-execute", "evolver-propose", "evolver-apply", "study-journal-refresh",
    "voice-input", "voice-toggle", "image-generate", "image-share", "image-copy-prompt", "logout-button"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing expected control: " + id);
  }
  assert.match(app, /task-cancel[\s\S]{0,400}addEventListener\("click"/, "dynamic task cancellation must be actionable");
});

test("33-capability arsenal is present in the UI and loaded from the authenticated API", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  assert.match(html, /id="arsenal-title"/);
  assert.match(html, /id="arsenal-grid"/);
  assert.match(app, /async function loadNashArsenal\(\)/);
  assert.match(app, /fetch\("\/api\/arsenal"/);
  assert.match(app, /loadNashArsenal\(\)/);
  assert.match(app, /not_implemented/);
});

test("central tool runner and history controls are wired to authenticated execution routes", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  for (const id of ["tool-execute-select", "tool-execute-command", "tool-execute-button", "tool-execute-status", "tool-execute-result", "tool-runs-refresh", "tool-runs-status", "tool-runs-list", "tool-execute-confirm"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing tool runtime UI: " + id);
  }
  assert.match(app, /toolExecuteButton\.addEventListener\("click", executeRegisteredTool\)/);
  assert.match(app, /toolRunsRefresh\.addEventListener\("click", loadToolRuns\)/);
  assert.match(app, /fetch\("\/api\/tools\/execute"/);
  assert.match(app, /fetch\("\/api\/tools\/runs"/);
  assert.match(app, /tool\.dispatch === "connected"/);
});

test("creative tool dispatch requires explicit ComfyUI confirmation and supports FLUX", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  assert.match(html, /value="image\.generate"/);
  assert.match(html, /value="comfyui\.generate"/);
  assert.match(html, /value="comfyui\.status"/);
  assert.match(html, /tool-execute-confirm/);
  assert.match(app, /\["comfyui\.generate","audio\.transcribe","audio\.synthesize","video\.submit","library\.delete"\]\.includes\(toolId\) && !confirmed/);
  assert.match(app, /toolId === "comfyui\.status"/);
  assert.match(app, /prompt: command\.trim\(\), confirmed: true/);
});

test("central runner exposes audio video library Google and multi-step mission tools", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  for (const id of ["voice.realtime", "audio.transcribe", "audio.synthesize", "video.submit", "video.status", "video.retrieve", "library.upload", "library.list", "library.read", "library.delete", "google.status", "google.gmail.search", "google.drive.search", "mission.run"]) {
    assert.ok(html.includes('value="' + id + '"'), "missing tool option: " + id);
  }
  assert.match(app, /toolId === "video.submit"/);
  assert.match(app, /toolId === "mission.run"/);
  assert.match(app, /toolId: "voice.realtime"/);
  assert.match(app, /fetch\("\/api\/tools\/execute"/);
  assert.match(app, /new FormData\(\)/);
  assert.match(app, /tool-execute-file/);
  assert.match(app, /data:audio\//);
});


test("network fetch tool is wired to the central execution panel", async () => {
  const app = await read("../public/App.js");
  assert.ok(app.includes('"network.fetch"'));
  assert.ok(app.includes('toolId === "network.fetch"'));
  assert.ok(app.includes('input = { url: command.trim() }'));
});


test("persistent notification inbox is visible and wired to authenticated notification API", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  for (const id of ["notification-title", "notification-status", "notification-list", "notification-read-all"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing notification UI: " + id);
  }
  assert.match(app, /fetch\("\/api\/notifications"/);
  assert.match(app, /notificationReadAll\.addEventListener\("click"/);
  assert.match(app, /Marcar como lida/);
});


test("PWA memory panel exposes backup export and explicit restore controls", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
  assert.match(html, /id="backup-export"/);
  assert.match(html, /id="backup-import-trigger"/);
  assert.match(html, /id="backup-file"/);
  assert.match(app, /fetch\("\/api\/backup"/);
  assert.match(app, /method: "POST", credentials: "same-origin"/);
  assert.match(app, /substituirá os dados persistentes atuais/);
  assert.match(app, /nash-backup/);
});


test("official 89-capability catalog is exposed separately from the legacy execution arsenal", async () => {
  const html = await read("../public/index.html");
  const app = await read("../public/App.js");
  const css = await read("../public/style.css");
  assert.match(html, /id="official-catalog-title"/);
  assert.match(html, /id="catalog-grid"/);
  assert.match(html, /id="catalog-refresh"/);
  assert.match(app, /async function loadOfficialCatalog\(\)/);
  assert.match(app, /fetch\("\/api\/catalog"/);
  assert.match(app, /loadOfficialCatalog\(\)/);
  assert.match(app, /implemented_awaiting_runtime_validation/);
  assert.match(app, /liveRuntimeVerified/);
  assert.match(app, /summary\.needsAudit/);
  assert.match(app, /Arquivos: /);
  assert.match(app, /Testes: /);
  assert.match(app, /Código e testes · runtime pendente/);
  assert.match(css, /#catalog-grid/);
  assert.match(html, /id="engineering-integrations-title"/);
  assert.match(app, /loadEngineeringIntegrations\(\)/);
});

test("public app JavaScript parses after catalog UI changes", async () => {
  const app = await read("../public/App.js");
  assert.doesNotThrow(() => new Script(app, { filename: "public/App.js" }));
});
