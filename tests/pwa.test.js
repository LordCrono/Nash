import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("PWA manifest defines a standalone cloud app and icons", async () => {
  const manifest = JSON.parse(await read("../public/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some(icon => icon.src === "/icons/nash-192.png" && icon.sizes === "192x192"));
  assert.ok(manifest.icons.some(icon => icon.src === "/icons/nash-512.png" && icon.sizes === "512x512"));
  assert.match(await read("../public/index.html"), /apple-touch-icon[^>]+apple-touch-icon\\.png/);
});

test("PWA shell registers its service worker", async () => {
  const app = await read("../public/App.js");
  const html = await read("../public/index.html");
  assert.match(app, /serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
});

test("service worker never caches API, MCP, or OAuth traffic", async () => {
  const sw = await read("../public/sw.js");
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(sw, /url\.pathname === "\/mcp"/);
  assert.match(sw, /url\.pathname\.startsWith\("\/\.well-known\/"\)/);
  assert.match(sw, /request\.method !== "GET"/);
});
