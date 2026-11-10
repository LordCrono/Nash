import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createSaveManager } from "../companion/wukong-local/save-manager.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "nash-save-test-"));
  const saveRoot = path.join(root, "game-save");
  const backupRoot = path.join(root, "snapshots");
  await mkdir(saveRoot, { recursive: true });
  await writeFile(path.join(saveRoot, "slot1.sav"), "progress-one");
  await t.after(() => rm(root, { recursive: true, force: true }));
  return { saveRoot, backupRoot, manager: createSaveManager({ saveRoot, backupRoot }) };
}

test("creates a versioned snapshot and lists it", async t => {
  const { manager } = await fixture(t);
  const created = await manager.snapshot();
  assert.equal(created.fileCount, 1);
  assert.equal(created.totalBytes, Buffer.byteLength("progress-one"));
  const listed = await manager.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, created.id);
});

test("restores a snapshot and creates a rollback snapshot first", async t => {
  const { saveRoot, manager } = await fixture(t);
  const snapshot = await manager.snapshot();
  await writeFile(path.join(saveRoot, "slot1.sav"), "new-progress");
  const result = await manager.restore(snapshot.id);
  assert.equal(result.restored, true);
  assert.equal(await readFile(path.join(saveRoot, "slot1.sav"), "utf8"), "progress-one");
  assert.ok(result.rollbackSnapshotId);
  assert.equal((await manager.list()).length, 2);
});

test("rejects tampered snapshot data without changing the live save", async t => {
  const { saveRoot, backupRoot, manager } = await fixture(t);
  const snapshot = await manager.snapshot();
  await writeFile(path.join(backupRoot, snapshot.id, "data", "slot1.sav"), "tampered");
  await writeFile(path.join(saveRoot, "slot1.sav"), "live-progress");
  await assert.rejects(manager.restore(snapshot.id), /snapshot_integrity_failed/);
  assert.equal(await readFile(path.join(saveRoot, "slot1.sav"), "utf8"), "live-progress");
});

test("rejects overlapping save and backup roots", () => {
  assert.throws(() => createSaveManager({
    saveRoot: "/tmp/nash/game",
    backupRoot: "/tmp/nash/game/backups",
  }), /save_and_backup_paths_must_be_separate/);
});

test("rejects traversal and malformed snapshot identifiers", async t => {
  const { manager } = await fixture(t);
  await assert.rejects(manager.restore("../outside"), /invalid_snapshot_id/);
});
