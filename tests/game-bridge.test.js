import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [html, script, worker, serviceWorker] = await Promise.all([
  read("../public/game-bridge.html"),
  read("../public/game-bridge.js"),
  read("../src/index.js"),
  read("../public/sw.js"),
]);

test("Game Bridge is a guest route and does not load private NASH modules or APIs", () => {
  assert.match(html, /NASH GAME BRIDGE/);
  assert.match(html, /SEM INSTALAÇÃO LOCAL/);
  assert.doesNotMatch(html, /App\.js|\/api\/|\/mcp|NASH_LOGIN_PASSWORD|login-form/);
  assert.match(html, /meta name="robots" content="noindex,nofollow"/);
  assert.match(html, /game-bridge\.js\?v=nash-game-bridge-3/);
});

test("GTA V and Skate 3 launch through explicit top-level provider links", () => {
  assert.match(html, /data-game-launch="gta-v"/);
  assert.match(html, /Chrome atualizado, WebRTC, H\.264 por hardware e pelo menos 2 GB de RAM/);
  assert.match(html, /14 Mbps no mínimo para 1080p\/60; 24 Mbps recomendado/);
  assert.match(html, /https:\/\/cloud\.boosteroid\.com\/auth\/start/);
  assert.match(html, /data-game-launch="skate-3"/);
  assert.match(html, /https:\/\/www\.xbox\.com\/pt-BR\/play\/games\/skate-3\/BNKDKQXMXRR2/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
});

test("Game Bridge does not attempt to embed either provider", () => {
  assert.doesNotMatch(html, /<iframe/i);
  assert.doesNotMatch(script, /createElement\("iframe"\)|WebSocket\(|fetch\(/);
  assert.doesNotMatch(worker, /GAME_BRIDGE_CSP|frame-src https:\/\/cloud\.boosteroid\.com|frame-src https:\/\/www\.xbox\.com/);
  assert.match(worker, /frame-ancestors 'none'/);
});

test("provider launch feedback is wired to user clicks", () => {
  assert.match(script, /document\.querySelectorAll\("\[data-game-launch\]"\)/);
  assert.match(script, /link\.addEventListener\("click"/);
  assert.match(script, /Abrindo/);
  assert.match(html, /id="bridge-global-status"/);
});

test("the NASH bridge keeps credentials, streaming and saves with the provider", () => {
  assert.match(html, /nenhuma senha é enviada ao NASH/);
  assert.match(html, /A autenticação, transmissão e gravação do progresso são controladas pelo Xbox/);
  assert.match(html, /não captura credenciais/);
  assert.match(html, /não sincroniza saves/);
});

test("PWA caches the browser-launch route and current bridge module", () => {
  assert.match(serviceWorker, /nash-shell-v18/);
  assert.match(serviceWorker, /"\/game-bridge\.html"/);
  assert.match(serviceWorker, /game-bridge\.js\?v=nash-game-bridge-2/);
});
