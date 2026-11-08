import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCompanionServer } from "../companion/wukong-local/server.mjs";
import { createSaveManager } from "../companion/wukong-local/save-manager.mjs";

const origin = "https://nash.example.workers.dev";

async function withServer(run, options = {}) {
  const server = createCompanionServer({ allowedOrigin: origin, ...options });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try { await run(server.address()); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test("save routes fail closed when local save paths are not configured", async () => {
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/save/status`, { headers: { origin } });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "save_manager_not_configured");
  });
});

test("save routes enforce the exact NASH origin", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "nash-save-route-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const saveRoot = path.join(root, "save"), backupRoot = path.join(root, "backups");
  await mkdir(saveRoot);
  const manager = createSaveManager({ saveRoot, backupRoot });
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/save/status`, {
      headers: { origin: "https://attacker.example" },
    });
    assert.equal(response.status, 403);
  }, { saveManager: manager });
});

test("save routes snapshot, list and restore with explicit requests", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "nash-save-route-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const saveRoot = path.join(root, "save"), backupRoot = path.join(root, "backups");
  await mkdir(saveRoot);
  await writeFile(path.join(saveRoot, "slot.sav"), "chapter-1");
  const manager = createSaveManager({ saveRoot, backupRoot });

  await withServer(async address => {
    const base = `http://127.0.0.1:${address.port}`;
    const status = await fetch(base + "/save/status", { headers: { origin } });
    assert.equal(status.status, 200);
    assert.equal((await status.json()).configured, true);

    const snapshotResponse = await fetch(base + "/save/snapshot", {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}",
    });
    assert.equal(snapshotResponse.status, 201);
    const { snapshot } = await snapshotResponse.json();
    assert.equal(snapshot.fileCount, 1);

    const listResponse = await fetch(base + "/save/list", { headers: { origin } });
    assert.equal((await listResponse.json()).snapshots.length, 1);

    await writeFile(path.join(saveRoot, "slot.sav"), "chapter-2");
    const restoreResponse = await fetch(base + "/save/restore", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ snapshotId: snapshot.id }),
    });
    assert.equal(restoreResponse.status, 200);
    assert.equal((await readFile(path.join(saveRoot, "slot.sav"), "utf8")), "chapter-1");
  }, { saveManager: manager });
});

test("save restore rejects unexpected request fields", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "nash-save-route-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const saveRoot = path.join(root, "save"), backupRoot = path.join(root, "backups");
  await mkdir(saveRoot);
  const manager = createSaveManager({ saveRoot, backupRoot });
  await withServer(async address => {
    const response = await fetch(`http://127.0.0.1:${address.port}/save/restore`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ snapshotId: "bad", command: "arbitrary" }),
    });
    assert.equal(response.status, 400);
  }, { saveManager: manager });
});
