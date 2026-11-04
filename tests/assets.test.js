import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("Cloudflare serves only the dedicated public directory", async () => {
  const config = JSON.parse(await readFile(resolve(root, "wrangler.jsonc"), "utf8"));
  assert.equal(config.assets.directory, "./public");
  for (const file of ["index.html", "App.js", "style.css"]) {
    await access(resolve(root, "public", file));
  }
  for (const privatePath of ["src/index.js", "src/evolver.js", "wrangler.jsonc", "package.json", "tests/worker.test.js"]) {
    await access(resolve(root, privatePath));
    assert.equal(resolve(root, "public", privatePath).startsWith(resolve(root, "public") + "/"), false);
  }
});
