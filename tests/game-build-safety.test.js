import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  assertNoProtectedGameData,
  findProtectedGameDataFiles,
  listRelativeFiles,
  publishRuntime,
} from "../scripts/game-build-safety.mjs";

test("allows runtime files when no proprietary game archive is present", () => {
  const files = ["index.html", "game.js", "sw.js", "vcbr/engine.wasm", "vcsky/skybox.bin"];
  assert.deepEqual(findProtectedGameDataFiles(files), []);
  assert.equal(assertNoProtectedGameData(files), true);
});

test("detects the protected archive at any depth even when HTML does not reference it", () => {
  const files = ["index.html", "assets/unused/game.tar.gz", "game.js"];
  assert.deepEqual(findProtectedGameDataFiles(files), ["assets/unused/game.tar.gz"]);
  assert.throws(() => assertNoProtectedGameData(files), error =>
    error instanceof Error && error.message.includes("assets/unused/game.tar.gz"));
});

test("detects protected archive names case-insensitively and with Windows separators", () => {
  const windowsPath = "assets" + String.fromCharCode(92) + "GAME.TAR.GZ";
  const files = [windowsPath, "assets/game.js"];
  assert.deepEqual(findProtectedGameDataFiles(files), [windowsPath]);
});

test("does not reject setup instructions that merely mention the archive name", () => {
  assert.equal(assertNoProtectedGameData(["index.html", "README.txt", "game.js"]), true);
});

test("the build scans all staged output independently of HTML references", async () => {
  const source = await readFile(new URL("../scripts/build-vice-city.mjs", import.meta.url), "utf8");
  assert.ok(source.includes("assertNoProtectedGameData(await listRelativeFiles(staging))"));
  assert.equal(source.includes('if (builtHtml.includes("game.tar.gz"))'), false);
});

test("the build delegates symlink rejection and rollback to tested filesystem helpers", async () => {
  const source = await readFile(new URL("../scripts/build-vice-city.mjs", import.meta.url), "utf8");
  const safety = await readFile(new URL("../scripts/game-build-safety.mjs", import.meta.url), "utf8");
  assert.ok(source.includes('mkdtemp(path.join(gamesDir, ".vice-city-stage-"))'));
  assert.ok(source.includes("publishRuntime(staging, DEST)"));
  assert.ok(source.includes("listRelativeFiles(staging)"));
  assert.ok(safety.includes("entry.isSymbolicLink()"));
  assert.ok(safety.includes("await rename(backup, destination)"));
  assert.equal(source.includes('await rm(DEST, { recursive: true, force: true })'), false);
});

test("listRelativeFiles recursively enumerates ordinary files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nash-game-safety-"));
  try {
    await mkdir(path.join(root, "assets", "nested"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "ok");
    await writeFile(path.join(root, "assets", "nested", "engine.wasm"), "wasm");
    assert.deepEqual(
      (await listRelativeFiles(root)).sort(),
      ["assets/nested/engine.wasm", "index.html"],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("listRelativeFiles rejects symlinks instead of following or packaging them", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nash-game-safety-"));
  try {
    const assets = path.join(root, "assets");
    await mkdir(assets);
    const target = path.join(root, "protected-source.bin");
    await writeFile(target, "not a game archive");
    await symlink(target, path.join(assets, "game.tar.gz"));
    await assert.rejects(
      listRelativeFiles(root),
      /Symbolic links are not allowed in runtime output: assets\/game\.tar\.gz/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("listRelativeFiles rejects socket entries instead of packaging them", async t => {
  if (process.platform === "win32") {
    t.skip("Unix domain sockets are not available on Windows.");
    return;
  }
  const root = await mkdtemp(path.join(tmpdir(), "nash-game-socket-"));
  const socketPath = path.join(root, "unexpected.sock");
  const server = createServer();
  let listening = false;
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(socketPath, resolve);
    });
    listening = true;
    await assert.rejects(
      listRelativeFiles(root),
      /Unsupported filesystem entry type in runtime output: unexpected\\.sock/,
    );
  } finally {
    if (listening) await new Promise(resolve => server.close(resolve));
    await rm(socketPath, { force: true });
    await rm(root, { recursive: true, force: true });
  }
});

test("publishRuntime replaces the staged runtime and removes the previous backup", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nash-game-publish-"));
  try {
    const destination = path.join(root, "runtime");
    const staging = path.join(root, "stage");
    await mkdir(destination);
    await mkdir(staging);
    await writeFile(path.join(destination, "old.txt"), "old");
    await writeFile(path.join(staging, "new.txt"), "new");

    assert.equal(await publishRuntime(staging, destination), true);
    assert.equal(await readFile(path.join(destination, "new.txt"), "utf8"), "new");
    await assert.rejects(readFile(path.join(destination, "old.txt"), "utf8"), { code: "ENOENT" });
    assert.deepEqual(await readdir(root), ["runtime"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publishRuntime restores the previous runtime when staging cannot be renamed", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nash-game-rollback-"));
  try {
    const destination = path.join(root, "runtime");
    const missingStaging = path.join(root, "missing-stage");
    await mkdir(destination);
    await writeFile(path.join(destination, "previous.txt"), "preserve me");

    await assert.rejects(
      publishRuntime(missingStaging, destination),
      { code: "ENOENT" },
    );
    assert.equal(await readFile(path.join(destination, "previous.txt"), "utf8"), "preserve me");
    assert.deepEqual(await readdir(root), ["runtime"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
