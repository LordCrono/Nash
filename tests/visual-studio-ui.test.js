import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, serviceWorker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

test("visual studio exposes one prompt, engine, output node and workflow controls", () => {
  for (const id of [
    "studio-canvas", "studio-connections", "studio-run", "studio-reset",
    "studio-connection-status", "studio-output-status", "image-prompt", "image-engine",
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.equal((html.match(/id="image-prompt"/g) || []).length, 1);
  assert.equal((html.match(/id="image-engine"/g) || []).length, 1);
  for (const node of ["prompt", "engine", "output"]) {
    assert.match(html, new RegExp('data-node-id="' + node + '"'));
  }
});

test("visual studio runs through the existing authenticated image form", () => {
  assert.match(app, /import\("\/studio-graph\.js\?v=nash-studio-graph-1"\)/);
  assert.match(app, /buildStudioExecutionRequest\(graph/);
  assert.match(app, /imageForm\.requestSubmit\(generateButton\)/);
});

test("PWA shell refreshes and caches the visual graph module", () => {
  assert.match(serviceWorker, /nash-shell-v35/);
  assert.match(serviceWorker, /\/studio-graph\.js\?v=nash-studio-graph-1/);
  assert.match(html, /style\.css\?v=nash-studio-graph-1/);
  assert.match(html, /App\\.js\\?v=nash-studio-graph-2/);
});


test("visual studio explicitly approves ComfyUI only after the user submits the image form", () => {
  assert.match(app, /engine === "comfyui" \|\| engine === "auto"/);
  assert.match(app, /\{ prompt, approveExecution: true \}/);
  assert.match(app, /if \(state\.state === "failed"\) throw new Error\(state\.error/);
});
