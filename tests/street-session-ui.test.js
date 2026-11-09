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
  assert.match(html, /games\.js\?v=nash-games-2/);
  assert.doesNotMatch(html, /iframe[^>]+(?:street-session|skate-game)/i);
});

test("Street Session module and engine are pre-cached for the installable PWA", () => {
  assert.match(serviceWorker, /nash-shell-v16/);
  assert.match(serviceWorker, /games\.js\?v=nash-games-2/);
  assert.match(serviceWorker, /street-session-engine\.js\?v=nash-games-2/);
  assert.match(gameModule, /street-session-engine\.js\?v=nash-games-2/);
  assert.match(engine, /export function stepGame/);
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

test("keyboard jump does not hijack focused buttons, links or form fields", () => {
  const keyboard = gameModule.slice(gameModule.indexOf('document.addEventListener("keydown"'));
  assert.match(keyboard, /"INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"/);
  assert.match(keyboard, /event\.code === "Space" \|\| event\.code === "ArrowUp"/);
});


test("guest Arcade route exposes only the original game, not private NASH APIs", () => {
  assert.match(html, /href="\\/arcade\\.html"/);
  assert.match(arcadeHtml, /id="games-section"/);
  assert.match(arcadeHtml, /id="skate-game"/);
  assert.match(arcadeHtml, /type="module" src="\\/games\\.js\\?v=nash-games-2"/);
  assert.match(arcadeHtml, /MODO VISITANTE/);
  assert.match(arcadeHtml, /não acessa a área privada do NASH/i);
  assert.doesNotMatch(arcadeHtml, /App\\.js|\\/api\\/|login-form|NASH_LOGIN_PASSWORD/);
});

test("PWA caches the guest Arcade page and restores the requested route offline", () => {
  assert.match(serviceWorker, /nash-shell-v16/);
  assert.match(serviceWorker, /"\\/arcade\\.html"/);
  assert.match(serviceWorker, /const cacheKey = url\\.pathname === "\\/" \\? "\\/index\\.html" : url\\.pathname/);
  assert.match(serviceWorker, /cache\\.put\\(cacheKey, response\\.clone\\(\\)\\)/);
  assert.match(serviceWorker, /caches\\.match\\(cacheKey\\)/);
});
