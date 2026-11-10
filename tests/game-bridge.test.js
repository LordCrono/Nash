import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [html, script, worker] = await Promise.all([
  read("../public/game-bridge.html"),
  read("../public/game-bridge.js"),
  read("../src/index.js"),
]);

test("Game Bridge is a guest route and does not load private NASH modules or APIs", () => {
  assert.match(html, /NASH GAME BRIDGE/);
  assert.match(html, /SEM INSTALAÇÃO LOCAL/);
  assert.doesNotMatch(html, /App\.js|\/api\/|\/mcp|NASH_LOGIN_PASSWORD|login-form/);
  assert.match(html, /meta name="robots" content="noindex,nofollow"/);
});

test("Boosteroid is loaded only after an explicit user click", () => {
  assert.match(html, /id="boosteroid-frame"/);
  assert.doesNotMatch(html, /<iframe/i, "the third-party frame must not load before user action");
  assert.match(script, /document\.createElement\("iframe"\)/);
  assert.match(html, /id="bridge-gta-connect"/);
  assert.match(script, /connectButton\?\.addEventListener\("click", openBoosteroid\)/);
  assert.match(script, /frame\.src = providerUrl\.href/);
  assert.match(script, /providerUrl\.hostname !== "cloud\.boosteroid\.com"/);
  assert.match(script, /https:\/\/cloud\.boosteroid\.com\/auth\/start/);
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|WebSocket\(/);
});

test("Boosteroid frame receives only the permissions needed for browser streaming", () => {
  assert.match(script, /setAttribute\("sandbox", "allow-forms allow-scripts allow-same-origin allow-popups/);
  assert.match(script, /setAttribute\("allow", "autoplay; fullscreen; gamepad; pointer-lock; encrypted-media"/);
  assert.match(script, /setAttribute\("referrerpolicy", "no-referrer"\)/);
  assert.match(worker, /url\.pathname === "\/game-bridge\.html"/);
  assert.match(worker, /frame-src https:\/\/cloud\.boosteroid\.com/);
  assert.match(worker, /gamepad=\(self "https:\/\/cloud\.boosteroid\.com"\)/);
  assert.doesNotMatch(worker, /frame-src[^;]*xbox\.com/);
});

test("Skate 3 uses a top-level Xbox Cloud link instead of a blocked iframe", () => {
  assert.match(html, /https:\/\/www\.xbox\.com\/pt-BR\/play\/games\/skate-3\/BNKDKQXMXRR2/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /bloqueia a incorporação por iframe/);
  assert.match(html, /Compra\/licença de Skate 3/);
});

test("the NASH bridge can explicitly stop the embedded provider frame", () => {
  assert.match(html, /id="bridge-close"/);
  assert.match(script, /function closeBoosteroid\(\)/);
  assert.match(script, /frame\?\.remove\(\)/);
  assert.match(script, /frameContainer\?\.replaceChildren\(\)/);
  assert.match(script, /pagehide/);
});

test("game progress and credentials remain with the licensed provider", () => {
  assert.match(html, /não solicita, lê, armazena ou transmite sua senha/);
  assert.match(html, /O provedor continua responsável pela conta, vídeo, áudio, comandos do jogo e saves/);
  assert.match(html, /não sincroniza o progresso dos jogos/);
});
