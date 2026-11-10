import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [html, script, styles, worker, serviceWorker, home, arcade, bridge] = await Promise.all([
  read("../public/game-catalog.html"),
  read("../public/game-catalog.js"),
  read("../public/game-catalog.css"),
  read("../src/index.js"),
  read("../public/sw.js"),
  read("../public/index.html"),
  read("../public/arcade.html"),
  read("../public/game-bridge.html"),
]);

test("Game Catalog is a guest route without private NASH modules or APIs", () => {
  assert.match(html, /NASH GAME LAB/);
  assert.match(html, /meta name="robots" content="noindex,nofollow"/);
  for (const privateReference of ["App.js", "/api/", "/mcp", "NASH_LOGIN_PASSWORD", "login-form"]) {
    assert.ok(!html.includes(privateReference), "catalog must not expose " + privateReference);
  }
  assert.match(html, /game-catalog\.js\?v=nash-game-catalog-1/);
  assert.match(html, /game-catalog\.css\?v=nash-game-catalog-1/);
});

test("Browser Starter Pack contains the original game and six MIT OpenGames", () => {
  for (const id of ["street-session", "labyrinth", "snake", "memory", "whac-a-mole", "flap", "blocks"]) {
    assert.match(script, new RegExp('id: "' + id + '"'));
  }
  assert.equal((script.match(/license: "MIT"/g) || []).length, 6);
  assert.match(script, /license: "Original NASH"/);
  assert.match(html, /Browser Starter Pack/);
  assert.match(html, /Retro Homebrew/);
  assert.match(html, /85 jogos de navegador com licenças livres/);
});

test("OpenGames embeds are loaded only after user interaction and from the approved origin", () => {
  assert.match(html, /src="about:blank"/);
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock"/);
  assert.match(html, /allow="autoplay; fullscreen; gamepad; pointer-lock"/);
  assert.match(script, /launchEmbeddedGame\(game\)/);
  assert.match(script, /playerFrame\.src/);
  assert.match(script, /url\.hostname !== "opengames-dev\.github\.io"/);
  assert.match(script, /game\.launch === "embed"/);
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|WebSocket\(/);
});

test("catalog search, genre filter, packs and player close are wired", () => {
  assert.match(script, /searchInput\?\.addEventListener\("input", renderCatalog\)/);
  assert.match(script, /genreSelect\?\.addEventListener\("change", renderCatalog\)/);
  assert.match(script, /data-pack-filter/);
  assert.match(script, /function closePlayer\(\)/);
  assert.match(script, /playerFrame\.src = "about:blank"/);
  assert.match(html, /id="game-catalog-search"/);
  assert.match(html, /id="game-catalog-genre"/);
  assert.match(html, /id="game-player-close"/);
});

test("only the catalog route receives the OpenGames iframe permission", () => {
  assert.match(worker, /GAME_CATALOG_SECURITY_HEADERS/);
  assert.match(worker, /url\.pathname === "\/game-catalog\.html"/);
  assert.match(worker, /frame-src https:\/\/opengames-dev\.github\.io/);
  assert.match(worker, /frame-ancestors 'none'/);
  assert.doesNotMatch(worker, /frame-src[^;]*xbox\.com|frame-src[^;]*boosteroid\.com/);
});

test("catalog and embedded game assets are included in the versioned PWA shell", () => {
  assert.match(serviceWorker, /nash-shell-v20/);
  assert.match(serviceWorker, /"\/game-catalog\.html"/);
  assert.match(serviceWorker, /game-catalog\.js\?v=nash-game-catalog-1/);
  assert.match(serviceWorker, /game-catalog\.css\?v=nash-game-catalog-1/);
});

test("main NASH, Arcade and Game Bridge expose the catalog route", () => {
  assert.match(home, /href="\/game-catalog\.html"/);
  assert.match(arcade, /href="\/game-catalog\.html"/);
  assert.match(bridge, /href="\/game-catalog\.html"/);
});

test("catalog explains commercial licensing and does not package protected game files", () => {
  assert.match(html, /não copia ROMs comerciais/);
  assert.match(script, /Licença comercial necessária/);
  assert.match(html, /Licenças e origem são exibidas em cada cartão/);
});



test("independent multi-game bundles are current, external-only, and carry their license boundaries", () => {
  assert.match(html, /href="https:\/\/chiarly6\.itch\.io\/html5-games-source-code-bundle" target="_blank" rel="noopener noreferrer"/);
  for (const title of ["Star Forge", "Neon Dash", "Sky Stack", "Color Sort", "Swarm Survivor", "Putt Party", "Trap Step Classic"]) {
    assert.ok(html.includes(title), "missing Chiarly6 bundle title: " + title);
  }
  assert.match(html, /href="https:\/\/cjlucky2026\.itch\.io\/neon-arcade-mega-pack-14-browser-games" target="_blank" rel="noopener noreferrer"/);
  for (const title of ["Neon Breaker", "Zombie Gunner", "Warzone Ops", "Slingshot Siege", "Merge Watermelon", "Journey to the West", "Pixel Pal", "Rift Kings", "Cute Pet Paradise", "Star Drift", "Sushi Slash", "Crystal Siege", "Neon Pinball", "Vine Rush"]) {
    assert.ok(html.includes(title), "missing Neon Arcade Mega Pack title: " + title);
  }
  assert.match(html, /href="https:\/\/cyberlab\.itch\.io\/complete-collection" target="_blank" rel="noopener noreferrer"/);
  for (const title of ["Sector-9", "Nexus Defense", "Hush", "Descent", "Night Shift", "Route 9", "Foglight", "Static", "Chess", "Solitaire", "3D Checkers", "Breaker"]) {
    assert.ok(html.includes(title), "missing Complete Collection title: " + title);
  }
  assert.match(html, /proíbe revender ou compartilhar o código-fonte/);
  assert.match(html, /a página não apresenta licença de redistribuição/);
  assert.match(html, /licença de hospedagem ou incorporação não foi confirmada/);
  assert.match(html, /NASH não baixa, hospeda nem distribui os ZIPs/);
  assert.doesNotMatch(html, /href="https:\/\/nullkornett\.itch\.io\/arcade-starter-kit"/);
  assert.doesNotMatch(html, /<iframe[^>]+src="https:\/\/(?:chiarly6|cjlucky2026|cyberlab)\.itch\.io/);
});
