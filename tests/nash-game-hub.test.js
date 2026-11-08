import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, css, serviceWorker, workerSource, wrangler] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/style.css", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
  readFile(new URL("../src/index.js", import.meta.url), "utf8"),
  readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
]);

test("Game Hub lists the three selected browser game candidates", () => {
  assert.match(html, /data-nash-game="vice-city"/);
  assert.match(html, /data-nash-game="gta2"/);
  assert.match(html, /data-nash-game="skate3"/);
  assert.match(html, /id="nash-game-frame"/);
});

test("game launcher uses a fixed allowlist and exact target origins", () => {
  assert.match(app, /url: "\/games\/vice-city\//);
  assert.match(app, /origin: window\.location\.origin/);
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
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-pointer-lock"/);
  assert.match(html, /allow="autoplay; fullscreen; gamepad; pointer-lock"/);
  assert.match(app, /EXTERNAL_GAME_SANDBOX/);
  assert.ok(app.includes('gameFrame.removeAttribute("sandbox")'));
  assert.ok(app.includes('gameFrame.setAttribute("sandbox", EXTERNAL_GAME_SANDBOX)'));
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(app, /gameOpen\.href = game\.url/);
});

test("Game Hub has responsive touch controls and cache-busted assets", () => {
  assert.match(css, /\.nash-game-library/);
  assert.match(css, /@media \(max-width:620px\)/);
  assert.match(css, /touch-action:none/);
  assert.match(html, /App\.js\?v=nash-game-hub-2/);
  assert.match(html, /style\.css\?v=nash-game-hub-3/);
  assert.match(serviceWorker, /nash-shell-v44/);
  assert.match(serviceWorker, /App\.js\?v=nash-game-hub-2/);
  assert.match(serviceWorker, /games\/vice-city/);
});

test("Vice City uses its own origin instead of a cross-origin iframe", () => {
  assert.match(app, /gameId === "vice-city"/);
  assert.match(app, /nash-native-game-active/);
  assert.match(app, /const runtimePath = "\/games\/vice-city\//);
  assert.match(app, /gameFrame\.src = runtimePath/);
  assert.match(app, /gameFrame\.src = "about:blank"/);
  assert.match(app, /activeNashGame\.id === "vice-city"/);
  assert.match(app, /Pré-verificação básica OK/);
  assert.match(css, /\.nash-native-game-active \.nash-touch-panel/);
  assert.match(css, /GAME HUB — interface compacta/);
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
test("Vice City runtime is built into the NASH same-origin route with its MIT notice", async () => {
  const runtimeHtml = await readFile(new URL("../public/games/vice-city/index.html", import.meta.url), "utf8");
  const runtimeWorker = await readFile(new URL("../public/games/vice-city/sw.js", import.meta.url), "utf8");
  const runtimeGame = await readFile(new URL("../public/games/vice-city/game.js", import.meta.url), "utf8");
  const license = await readFile(new URL("../public/games/vice-city/UPSTREAM-LICENSE-MIT.txt", import.meta.url), "utf8");
  assert.match(runtimeHtml, /\/games\/vice-city\//);
  assert.match(runtimeWorker, /\/games\/vice-city\/vcbr\//);
  assert.match(runtimeWorker, /\/games\/vice-city\/vcsky\//);
  assert.match(runtimeWorker, /path\.slice\("\/games\/vice-city"\.length\)/);
  assert.match(runtimeGame, /\/games\/vice-city\/vcbr\//);
  assert.match(runtimeGame, /\/games\/vice-city\/vcsky\//);
  assert.match(license, /MIT License/);
  assert.doesNotMatch(runtimeHtml, /https:\/\/joncodeofficial\.github\.io/);
});

test("runtime build script pins upstream and never packages the proprietary game archive", async () => {
  const buildScript = await readFile(new URL("../scripts/build-vice-city.mjs", import.meta.url), "utf8");
  assert.match(buildScript, /9f47c19862fcd04b0e185649c0122d21944f4bc5/);
  assert.match(buildScript, /UPSTREAM-LICENSE-MIT\.txt/);
  const buildSafety = await readFile(new URL("../scripts/game-build-safety.mjs", import.meta.url), "utf8");
  assert.match(buildScript, /assertNoProtectedGameData/);
  assert.match(buildSafety, /Protected game data must not be included in the NASH bundle/);
  assert.match(buildScript, /preload="none"/);
  assert.match(buildScript, /run\("pnpm", \["build"\]/);
});

test("NASH routes the embedded game through a same-origin frame policy", () => {
  assert.match(wrangler, /"\/games\/vice-city\/\*"/);
  assert.match(workerSource, /url\.pathname\.startsWith\("\/games\/vice-city\/"\)/);
  assert.match(workerSource, /frame-ancestors 'self'/);
  assert.match(workerSource, /wasm-unsafe-eval/);
});
