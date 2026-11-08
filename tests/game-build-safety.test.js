import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assertNoProtectedGameData, findProtectedGameDataFiles } from "../scripts/game-build-safety.mjs";

test("allows runtime files when no proprietary game archive is present", () => {
  const files = ["index.html", "game.js", "sw.js", "vcbr/engine.wasm", "vcsky/skybox.bin"];
  assert.deepEqual(findProtectedGameDataFiles(files), []);
  assert.equal(assertNoProtectedGameData(files), true);
});

test("detects the protected archive at any depth even when HTML does not reference it", () => {
  const files = ["index.html", "assets/unused/game.tar.gz", "game.js"];
  assert.deepEqual(findProtectedGameDataFiles(files), ["assets/unused/game.tar.gz"]);
  assert.throws(() => assertNoProtectedGameData(files), /assets\\/unused\\/game\\.tar\\.gz/);
});

test("detects protected archive names case-insensitively and with Windows separators", () => {
  const files = ["assets\\\\GAME.TAR.GZ", "assets/game.js"];
  assert.deepEqual(findProtectedGameDataFiles(files), ["assets\\\\GAME.TAR.GZ"]);
});

test("does not reject setup instructions that merely mention the archive name", () => {
  assert.equal(assertNoProtectedGameData(["index.html", "README.txt", "game.js"]), true);
});

test("the build scans all staged output independently of HTML references", async () => {
  const source = await readFile(new URL("../scripts/build-vice-city.mjs", import.meta.url), "utf8");
  assert.match(source, /assertNoProtectedGameData\\(await listRelativeFiles\\(staging\\)\\)/);
  assert.doesNotMatch(source, /if\\s*\\(builtHtml\\.includes\\(["']game\\.tar\\.gz["']\\)\\)/);
});

test("the build validates a staging directory before replacing the previous runtime", async () => {
  const source = await readFile(new URL("../scripts/build-vice-city.mjs", import.meta.url), "utf8");
  assert.match(source, /mkdtemp\\(path\\.join\\(gamesDir, "\\.vice-city-stage-"\\)\\)/);
  assert.match(source, /publishRuntime\\(staging, DEST\\)/);
  assert.doesNotMatch(source, /await rm\\(DEST, \\{ recursive: true, force: true \\}\\)/);
});
