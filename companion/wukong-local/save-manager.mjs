import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, copyFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_FILES = 2000;
const MAX_BYTES = 512 * 1024 * 1024;
const MANIFEST = "nash-save-manifest.json";

const sha256 = async file => createHash("sha256").update(await readFile(file)).digest("hex");
const inside = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative));
};
const safeRelative = value => typeof value === "string" && value.length > 0 &&
  !path.isAbsolute(value) && value.split(/[\\/]/).every(part => part && part !== "." && part !== "..");

async function scanFiles(root, current = root, result = [], totals = { bytes: 0 }) {
  const entries = await readdir(current, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    const info = await lstat(absolute);
    if (info.isSymbolicLink()) throw new Error("save_symlink_not_allowed");
    if (info.isDirectory()) {
      await scanFiles(root, absolute, result, totals);
    } else if (info.isFile()) {
      const relative = path.relative(root, absolute);
      if (!safeRelative(relative)) throw new Error("unsafe_save_path");
      totals.bytes += info.size;
      result.push({ path: relative, size: info.size });
      if (result.length > MAX_FILES || totals.bytes > MAX_BYTES) throw new Error("save_limit_exceeded");
    } else {
      throw new Error("unsupported_save_entry");
    }
  }
  return { files: result, bytes: totals.bytes };
}

async function copyManifestFiles(sourceRoot, destinationRoot, files) {
  for (const file of files) {
    if (!safeRelative(file.path)) throw new Error("unsafe_save_path");
    const source = path.join(sourceRoot, file.path);
    const destination = path.join(destinationRoot, file.path);
    if (!inside(sourceRoot, source) || !inside(destinationRoot, destination)) throw new Error("unsafe_save_path");
    const info = await lstat(source);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("save_file_changed");
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}

export function createSaveManager({ saveRoot, backupRoot }) {
  if (typeof saveRoot !== "string" || typeof backupRoot !== "string" || !saveRoot || !backupRoot) {
    throw new Error("save_paths_not_configured");
  }
  const sourceRoot = path.resolve(saveRoot);
  const snapshotsRoot = path.resolve(backupRoot);
  if (inside(sourceRoot, snapshotsRoot) || inside(snapshotsRoot, sourceRoot)) {
    throw new Error("save_and_backup_paths_must_be_separate");
  }

  async function snapshot() {
    const sourceInfo = await lstat(sourceRoot);
    if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink()) throw new Error("save_root_unavailable");
    await mkdir(snapshotsRoot, { recursive: true });
    const { files, bytes } = await scanFiles(sourceRoot);
    const id = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID().slice(0, 8);
    const temporary = path.join(snapshotsRoot, ".tmp-" + id);
    const destination = path.join(snapshotsRoot, id);
    await mkdir(path.join(temporary, "data"), { recursive: true });
    try {
      await copyManifestFiles(sourceRoot, path.join(temporary, "data"), files);
      const manifest = {
        format: "nash-save-snapshot-v1",
        id,
        createdAt: new Date().toISOString(),
        files: await Promise.all(files.map(async file => ({
          ...file,
          sha256: await sha256(path.join(temporary, "data", file.path)),
        }))),
        totalBytes: bytes,
      };
      await writeFile(path.join(temporary, MANIFEST), JSON.stringify(manifest, null, 2), { flag: "wx" });
      await rename(temporary, destination);
      return { id, fileCount: files.length, totalBytes: bytes, manifest };
    } catch (error) {
      await rm(temporary, { recursive: true, force: true });
      throw error;
    }
  }

  async function list() {
    await mkdir(snapshotsRoot, { recursive: true });
    const entries = await readdir(snapshotsRoot, { withFileTypes: true });
    const snapshots = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".tmp-")) continue;
      try {
        const manifest = JSON.parse(await readFile(path.join(snapshotsRoot, entry.name, MANIFEST), "utf8"));
        if (manifest.format === "nash-save-snapshot-v1" && manifest.id === entry.name) {
          snapshots.push({ id: manifest.id, createdAt: manifest.createdAt, fileCount: manifest.files.length, totalBytes: manifest.totalBytes });
        }
      } catch { /* Ignore incomplete or unrecognized snapshot folders. */ }
    }
    return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function restore(id) {
    if (typeof id !== "string" || !/^[0-9TZ:-]+-[a-f0-9-]{8,36}$/i.test(id)) throw new Error("invalid_snapshot_id");
    const snapshotRoot = path.resolve(snapshotsRoot, id);
    if (!inside(snapshotsRoot, snapshotRoot) || snapshotRoot === snapshotsRoot) throw new Error("invalid_snapshot_id");
    const manifest = JSON.parse(await readFile(path.join(snapshotRoot, MANIFEST), "utf8"));
    if (manifest.format !== "nash-save-snapshot-v1" || manifest.id !== id ||
        !Array.isArray(manifest.files) || manifest.files.length > MAX_FILES) throw new Error("invalid_snapshot_manifest");
    let total = 0;
    const seenPaths = new Set();
    for (const file of manifest.files) {
      if (!safeRelative(file.path) || seenPaths.has(file.path) ||
          !Number.isSafeInteger(file.size) || file.size < 0 ||
          typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error("invalid_snapshot_manifest");
      seenPaths.add(file.path);
      total += file.size;
      if (total > MAX_BYTES) throw new Error("save_limit_exceeded");
      const absolute = path.join(snapshotRoot, "data", file.path);
      if (!inside(path.join(snapshotRoot, "data"), absolute)) throw new Error("unsafe_save_path");
      const info = await lstat(absolute);
      if (!info.isFile() || info.isSymbolicLink() || info.size !== file.size ||
          await sha256(absolute) !== file.sha256) throw new Error("snapshot_integrity_failed");
    }
    if (manifest.totalBytes !== total) throw new Error("invalid_snapshot_manifest");
    const before = await snapshot();
    const parent = path.dirname(sourceRoot);
    const staged = path.join(parent, ".nash-save-restore-" + randomUUID());
    const previous = path.join(parent, ".nash-save-previous-" + randomUUID());
    await mkdir(staged, { recursive: true });
    try {
      await copyManifestFiles(path.join(snapshotRoot, "data"), staged, manifest.files);
      await rename(sourceRoot, previous);
      try {
        await rename(staged, sourceRoot);
      } catch (error) {
        await rename(previous, sourceRoot);
        throw error;
      }
      await rm(previous, { recursive: true, force: true });
      return { restored: true, snapshotId: id, rollbackSnapshotId: before.id };
    } catch (error) {
      await rm(staged, { recursive: true, force: true });
      throw error;
    }
  }

  return Object.freeze({ snapshot, list, restore });
}
