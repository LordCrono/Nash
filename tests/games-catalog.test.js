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
  const streetStart = script.indexOf('id: "street-session"');
  const streetEnd = script.indexOf('  },', streetStart);
  const streetSession = streetStart >= 0 && streetEnd >= 0 ? script.slice(streetStart, streetEnd) : "";
  assert.ok(streetSession, "Street Session entry must exist");
  assert.match(streetSession, /status: "experimental"/);
  assert.match(streetSession, /TESTES LOCAIS · E2E PENDENTE/);
  assert.doesNotMatch(streetSession, /status: "playable"/);
  assert.match(script, /status: "experimental"/);
  assert.match(script, /status: "cloud"/);
  assert.match(script, /status: "planned"/);
  assert.match(script, /ALVO PRIORITÁRIO · RUNTIME PENDENTE/);
});

test("multi-game packs use current official sources, exact counts and honest license states", () => {
  for (const title of [
    "NASH Browser Pack 01",
    "OpenGames Browser Pack · 6 jogos",
    "Retro Homebrew · 561 jogos de navegador",
    "7 HTML5 Games · Full Source Code Bundle",
    "Neon Arcade Mega Pack · 14 jogos",
    "Complete Collection · 12 jogos",
  ]) assert.ok(script.includes(title), "missing current pack: " + title);

  for (const title of ["Labyrinth", "Snake", "Memory", "Whac-A-Mole", "Flap", "Blocks"]) {
    assert.ok(script.includes(title), "missing OpenGames title: " + title);
  }
  for (const title of ["Star Forge", "Neon Dash", "Sky Stack", "Color Sort", "Swarm Survivor", "Putt Party", "Trap Step Classic"]) {
    assert.ok(script.includes(title), "missing Chiarly6 title: " + title);
  }
  for (const title of ["Neon Breaker", "Zombie Gunner", "Warzone Ops: 3D Tactical Battle", "Slingshot Siege", "Merge Watermelon", "Journey to the West: Adventure Island", "Pixel Pal", "Rift Kings", "Cute Pet Paradise", "Star Drift", "Sushi Slash", "Crystal Siege: Neon Tower Defense", "Neon Pinball", "Vine Rush: Jungle Run"]) {
    assert.ok(script.includes(title), "missing Neon Arcade title: " + title);
  }
  for (const title of ["Sector-9", "Nexus Defense", "Hush", "Descent", "Night Shift", "Route 9", "Foglight", "Static", "Chess", "Solitaire", "3D Checkers", "Breaker"]) {
    assert.ok(script.includes(title), "missing Complete Collection title: " + title);
  }
  assert.match(script, /gameCount: 561/);
  assert.match(script, /código, desenhos e sons sob MIT/);
  assert.match(script, /proíbe revender ou compartilhar o código-fonte/);
  assert.match(script, /direitos de redistribuição ou incorporação por terceiros/);
  assert.doesNotMatch(script, /Arcade Starter Kit · 3 HTML5 Games|Dash Runner|Brick Storm|arcade-starter-kit/);
  assert.match(script, /pack\.gameCount/);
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
  assert.match(serviceWorker, /nash-shell-v21/);
  assert.match(serviceWorker, /"\/games-catalog\.html"/);
  assert.match(serviceWorker, /games-catalog\.css\?v=nash-catalog-1/);
  assert.match(serviceWorker, /games-catalog\\.js\\?v=nash-catalog-2/);
  assert.match(script, /const count = Number\\.isSafeInteger\\(pack\\.gameCount\\)/);
  assert.match(script, /count \\+ " títulos no catálogo externo/);
});
