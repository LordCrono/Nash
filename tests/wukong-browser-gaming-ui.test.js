import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, serviceWorker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/style.css", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

test("Wukong navigation resolves to the existing game control panel", () => {
  assert.match(html, /href="#wukong-control-title" data-nash-target="wukong-control-title"/);
  assert.match(html, /id="wukong-control-title"/);
  assert.match(html, /id="wukong-control"/);
});

test("Wukong panel contains an honest browser viewport placeholder", () => {
  assert.match(html, /id="wukong-browser-stage"/);
  assert.match(html, /id="wukong-browser-title"/);
  assert.match(html, /AGUARDANDO RUNTIME/);
  assert.match(html, /Vídeo, áudio e controles do jogo ainda não estão conectados/);
  assert.match(css, /\.wukong-browser-viewport/);
});

test("Save Manager communicates that persistence is not connected yet", () => {
  assert.match(html, /id="wukong-save-manager"/);
  assert.match(html, /BACKUP NÃO CONFIGURADO/);
  assert.match(html, /Restauração: indisponível/);
  assert.match(css, /\.wukong-save-manager/);
});

test("PWA shell cache is bumped for the new browser gaming stylesheet", () => {
  assert.match(serviceWorker, /nash-shell-v39/);
  assert.match(serviceWorker, /style\.css\?v=nash-browser-gaming-1/);
});
