import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [html, script, styles, worker, serviceWorker, home, bridge] = await Promise.all([
  read("../public/games-catalog.html"),
  read("../public/games-catalog.js"),
  read("../public/games-catalog.css"),
  read("../src/index.js"),
  read("../public/sw.js"),
  read("../public/index.html"),
  read("../public/game-bridge.html"),
]);

test("guest Game Catalog is linked from NASH and does not load private application APIs", () => {
  assert.match(home, /href="\/games-catalog\.html"/);
  assert.match(bridge, /href="\/games-catalog\.html"/);
  assert.match(html, /NASH GAME CATALOG/);
  assert.match(html, /meta name="robots" content="noindex,nofollow"/);
  assert.doesNotMatch(html, /App\.js|\/api\/|\/mcp|NASH_LOGIN_PASSWORD|login-form/);
});

test("catalog contains the original game, the independent browser port, cloud titles and Wukong target", () => {
  for (const title of ["Street Session", "GeneralsX Web", "Grand Theft Auto V", "Skate 3", "Black Myth: Wukong"]) {
    assert.ok(script.includes(title), "missing catalog entry: " + title);
  }
  assert.match(script, /status: "playable"/);
  assert.match(script, /status: "experimental"/);
  assert.match(script, /status: "cloud"/);
  assert.match(script, /status: "planned"/);
  assert.match(script, /ALVO PRIORITÁRIO · RUNTIME PENDENTE/);
});

test("multi-game packs list their titles and distinguish external packs from NASH-hosted games", () => {
  assert.match(script, /NASH Browser Pack 01/);
  assert.match(script, /Arcade Starter Kit · 3 HTML5 Games/);
  assert.match(script, /Dash Runner/);
  assert.match(script, /Neon Arena/);
  assert.match(script, /Brick Storm/);
  assert.match(script, /Complete Collection · 12 Games/);
  for (const title of ["Sector-9", "Nexus Defense", "Hush", "Descent", "Night Shift", "Route 9", "Foglight", "Static", "Chess", "Solitaire", "3D Checkers", "Breaker"]) {
    assert.ok(script.includes(title), "missing external pack title: " + title);
  }
  assert.match(script, /não revender ou redistribuir o kit como está/);
  assert.match(script, /direitos de hospedagem e incorporação precisam ser confirmados/);
});

test("GeneralsX Web is loaded only after user interaction and from the verified origin", () => {
  assert.match(html, /id="catalog-game-frame"/);
  assert.match(html, /src="about:blank"/);
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-downloads allow-presentation"/);
  assert.match(html, /allow="fullscreen; gamepad; pointer-lock; autoplay; encrypted-media; webgpu"/);
  assert.match(script, /new URL\("https:\/\/generals\.wasm\.ltd\/"\)/);
  assert.match(script, /trustedUrl\.hostname !== "generals\.wasm\.ltd"/);
  assert.match(script, /button\.addEventListener\("click"/);
  assert.match(script, /playerFrame\.src = trustedUrl\.href/);
  assert.match(script, /playerFrame\.src = "about:blank"/);
});

test("the catalog CSP allows only GeneralsX Web as a framed third-party runtime on this route", () => {
  assert.match(worker, /url\.pathname === "\/games-catalog\.html"/);
  assert.match(worker, /frame-src 'self' https:\/\/generals\.wasm\.ltd/);
  assert.match(worker, /gamepad=\(self "https:\/\/generals\.wasm\.ltd"\)/);
  assert.match(worker, /fullscreen=\(self "https:\/\/generals\.wasm\.ltd"\)/);
  assert.ok(worker.includes('webgpu=(self "https://generals.wasm.ltd")'));
  assert.match(worker, /frame-ancestors 'none'/);
  assert.doesNotMatch(worker, /frame-src[^;]*boosteroid|frame-src[^;]*xbox\.com/);
});

test("catalog search and filters are wired to render both games and packs", () => {
  assert.match(html, /id="catalog-search"/);
  for (const filter of ["all", "playable", "packs", "cloud", "experimental"]) {
    assert.ok(html.includes('data-catalog-filter="' + filter + '"'));
  }
  assert.match(script, /searchInput\?\.addEventListener\("input", render\)/);
  assert.match(script, /document\.querySelectorAll\("\[data-catalog-filter\]"\)/);
  assert.match(script, /gameGrid\.replaceChildren/);
  assert.match(script, /packGrid\.replaceChildren/);
  assert.match(styles, /\.game-catalog-grid/);
  assert.match(styles, /@media \(max-width: 680px\)/);
});

test("PWA caches the catalog route, stylesheet and script under a new shell version", () => {
  assert.match(serviceWorker, /nash-shell-v20/);
  assert.match(serviceWorker, /"\/games-catalog\.html"/);
  assert.match(serviceWorker, /games-catalog\.css\?v=nash-catalog-1/);
  assert.match(serviceWorker, /games-catalog\.js\?v=nash-catalog-1/);
});
