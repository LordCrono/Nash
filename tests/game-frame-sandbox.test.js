import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
]);

test("the iframe starts sandboxed with only the game permissions it needs", () => {
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-pointer-lock"/);
  assert.match(html, /allow="autoplay; fullscreen; gamepad; pointer-lock"/);
  assert.doesNotMatch(html, /allow-top-navigation|allow-popups/);
});

test("only the trusted same-origin Vice City runtime is unsandboxed", () => {
  assert.match(app, /gameId === "vice-city"\) gameFrame\.removeAttribute\("sandbox"\)/);
  assert.match(app, /gameFrame\.setAttribute\("sandbox", EXTERNAL_GAME_SANDBOX\)/);
});

test("unloading a game restores the external sandbox before navigating to about:blank", () => {
  const start = app.indexOf("function unloadNashGame()");
  const end = app.indexOf("async function checkViceCityBrowser()", start);
  const unload = app.slice(start, end);
  assert.ok(unload.indexOf('configureGameFrameSandbox("external")') < unload.indexOf('gameFrame.src = "about:blank"'));
});
