import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, arcadeHtml, serviceWorker, gameModule, engine] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/arcade.html", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
  readFile(new URL("../public/games.js", import.meta.url), "utf8"),
  readFile(new URL("../public/street-session-engine.js", import.meta.url), "utf8"),
]);

test("Street Session is embedded in the NASH page without an external game iframe", () => {
  assert.match(html, /id="games-section"/);
  assert.match(html, /id="skate-game"/);
  assert.match(html, /Street Session/);
  assert.match(html, /games\.js\?v=nash-games-4/);
  assert.doesNotMatch(html, /iframe[^>]+(?:street-session|skate-game)/i);
});

test("Street Session module and engine are pre-cached for the installable PWA", () => {
  assert.match(serviceWorker, /nash-shell-v24/);
  assert.match(serviceWorker, /games\.js\?v=nash-games-4/);
  assert.match(serviceWorker, /street-session-engine\.js\?v=nash-games-4/);
  assert.match(gameModule, /street-session-engine\.js\?v=nash-games-4/);
  assert.match(engine, /export function stepGame/);
});

test("fullscreen control uses the browser API and a safe mobile fallback", () => {
  assert.match(gameModule, /requestFullscreen/);
  assert.match(gameModule, /fullscreenchange/);
  assert.match(gameModule, /is-expanded/);
  assert.ok(html.includes('id="game-fullscreen"'));
  assert.ok(arcadeHtml.includes('id="game-fullscreen"'));
});

test("the arcade communicates local-only save behavior honestly", () => {
  assert.match(html, /salvos somente neste aparelho/);
  assert.match(html, /não há sincronização na nuvem/);
  assert.match(gameModule, /localStorage\.setItem\(STREET_SESSION_SAVE_KEY/);
  assert.match(gameModule, /localStorage\.setItem\(STREET_SESSION_BEST_KEY/);
});

test("game over and resume preserve the last saved checkpoint", () => {
  const endSession = gameModule.slice(gameModule.indexOf("function endSession()"), gameModule.indexOf("function tick", gameModule.indexOf("function endSession()")));
  const resumeSession = gameModule.slice(gameModule.indexOf("function resumeSession()"), gameModule.indexOf("function jump()", gameModule.indexOf("function resumeSession()")));
  assert.doesNotMatch(endSession, /removeItem\(STREET_SESSION_SAVE_KEY\)/);
  assert.match(endSession, /savedAvailable = Boolean\(readSave\(\)\)/);
  assert.doesNotMatch(resumeSession, /removeItem\(STREET_SESSION_SAVE_KEY\)/);
  assert.match(gameModule, /resumeButton\.disabled = !savedAvailable \|\| state\.running/);
});

test("standard gamepad input is polled with edge-triggered jump and safe fallback", () => {
  assert.match(engine, /export function isGamepadJumpPressed/);
  assert.match(gameModule, /navigator\.getGamepads/);
  assert.match(gameModule, /pressed && !gamepadJumpHeld/);
  assert.match(arcadeHtml, /controle padrão \(A\/Cross ou ↑\)/);
  assert.match(html, /controle padrão \(A\/Cross ou ↑\)/);
});

test("keyboard jump does not hijack focused buttons, links or form fields", () => {
  const keyboard = gameModule.slice(gameModule.indexOf('document.addEventListener("keydown"'));
  assert.match(keyboard, /"INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"/);
  assert.match(keyboard, /event\.code === "Space" \|\| event\.code === "ArrowUp"/);
});


test("guest Arcade route exposes only the original game, not private NASH APIs", () => {
  assert.ok(html.includes('href="/arcade.html"'));
  assert.ok(arcadeHtml.includes('id="games-section"'));
  assert.ok(arcadeHtml.includes('id="skate-game"'));
  assert.ok(arcadeHtml.includes('type="module" src="/games.js?v=nash-games-4"'));
  assert.ok(arcadeHtml.includes("MODO VISITANTE"));
  assert.ok(arcadeHtml.includes("sem acessar a área privada do NASH"));
  for (const privateReference of ["App.js", "/api/", "login-form", "NASH_LOGIN_PASSWORD"]) {
    assert.ok(!arcadeHtml.includes(privateReference), "guest Arcade must not expose " + privateReference);
  }
});

test("PWA caches the guest Arcade page and restores the requested route offline", () => {
  assert.ok(serviceWorker.includes("nash-shell-v24"));
  assert.ok(serviceWorker.includes('"/arcade.html"'));
  assert.ok(serviceWorker.includes('const cacheKey = url.pathname === "/" ? "/index.html" : url.pathname;'));
  assert.ok(serviceWorker.includes("cache.put(cacheKey, response.clone())"));
  assert.ok(serviceWorker.includes("caches.match(cacheKey)"));
});
