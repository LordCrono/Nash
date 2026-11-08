import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, css, serviceWorker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/style.css", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

test("Game Hub lists the three selected browser game candidates", () => {
  assert.match(html, /data-nash-game="vice-city"/);
  assert.match(html, /data-nash-game="gta2"/);
  assert.match(html, /data-nash-game="skate3"/);
  assert.match(html, /id="nash-game-frame"/);
});

test("game launcher uses a fixed allowlist and exact target origins", () => {
  assert.match(app, /"https:\/\/joncodeofficial\.github\.io\/gta-vice-city-wasm\//);
  assert.match(app, /"https:\/\/m1stermo\.github\.io\/gta2\//);
  assert.match(app, /"https:\/\/skate\.aaddpp\.lol\//);
  assert.match(app, /event\.origin !== activeNashGame\.origin/);
  assert.match(app, /event\.source !== gameFrame\.contentWindow/);
});

test("touch input stays disabled until a trusted game adapter handshakes", () => {
  assert.match(html, /data-nash-input="up" disabled/);
  assert.match(app, /data\.protocol !== "nash-game-bridge-v1"/);
  assert.match(app, /data\.capabilities\.touchInput !== true/);
  assert.match(app, /gameFrame\.contentWindow\.postMessage\(payload, activeNashGame\.origin\)/);
  assert.match(app, /pointerdown/);
  assert.match(app, /pointerup/);
});

test("game frame has restricted browser permissions and a new-tab fallback", () => {
  assert.match(html, /allow="autoplay; fullscreen; gamepad"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(app, /gameOpen\.href = game\.url/);
});

test("Game Hub has responsive touch controls and cache-busted assets", () => {
  assert.match(css, /\.nash-game-library/);
  assert.match(css, /@media \(max-width:620px\)/);
  assert.match(css, /touch-action:none/);
  assert.match(html, /App\.js\?v=nash-game-hub-1/);
  assert.match(html, /style\.css\?v=nash-game-hub-2/);
  assert.match(serviceWorker, /nash-shell-v43/);
  assert.match(serviceWorker, /App\.js\?v=nash-game-hub-1/);
});

test("Vice City uses its own origin instead of a cross-origin iframe", () => {
  assert.match(app, /gameId === "vice-city"/);
  assert.match(app, /nash-native-game-active/);
  assert.match(app, /Do not embed it cross-origin/);
  assert.match(app, /gameFrame\.src = "about:blank"/);
  assert.match(app, /activeNashGame\.id === "vice-city"/);
  assert.match(app, /Pré-verificação básica OK/);
  assert.match(css, /\.nash-native-game-active \.nash-touch-panel/);
  assert.match(css, /GAME HUB — interface compacta/);
  assert.match(css, /collapse unrelated Wukong panels|collapse unrelated/);
  assert.match(app, /NASH GAME HUB/);
  assert.doesNotMatch(html, /game-runtime-adapter/);
  assert.doesNotMatch(serviceWorker, /game-runtime-adapter/);
});

test("Vice City checks browser APIs and available storage before launch", () => {
  assert.match(app, /checkViceCityBrowser/);
  assert.match(app, /WebAssembly/);
  assert.match(app, /navigator\.storage\?\.getDirectory/);
  assert.match(app, /navigator\.serviceWorker/);
  assert.match(app, /navigator\.storage\.estimate/);
  assert.match(app, /Android\/iPhone ainda precisam de teste real/);
});
