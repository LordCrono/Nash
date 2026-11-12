import { randomUUID } from "node:crypto";
import { readdir, rename, rm } from "node:fs/promises";
import path from "node:path";

const PROTECTED_GAME_DATA_FILENAMES = new Set(["game.tar.gz"]);

export function findProtectedGameDataFiles(paths) {
  return Array.from(paths || []).filter(value => {
    const basename = String(value)
      .split("/")
      .pop()
      .split(String.fromCharCode(92))
      .pop()
      .toLowerCase();
    return PROTECTED_GAME_DATA_FILENAMES.has(basename);
  });
}

export function assertNoProtectedGameData(paths) {
  const forbidden = findProtectedGameDataFiles(paths);
  if (forbidden.length) {
    throw new Error(`Protected game data must not be included in the NASH bundle: ${forbidden.join(", ")}`);
  }
  return true;
}

export async function listRelativeFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in runtime output: ${relative}`);
    }
    if (entry.isDirectory()) {
      files.push(...await listRelativeFiles(path.join(directory, entry.name), relative));
    } else if (entry.isFile()) {
      files.push(relative);
    } else {
      throw new Error(`Unsupported filesystem entry type in runtime output: ${relative}`);
    }
  }
  return files;
}

export async function publishRuntime(source, destination) {
  const backup = `${destination}.backup-${randomUUID()}`;
  let movedPrevious = false;
  try {
    await rename(destination, backup);
    movedPrevious = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  try {
    await rename(source, destination);
  } catch (error) {
    if (movedPrevious) {
      try {
        await rename(backup, destination);
      } catch (restoreError) {
        error.message += `; previous runtime could not be restored automatically and remains at ${backup}: ${restoreError.message}`;
      }
    }
    throw error;
  }

  if (movedPrevious) {
    try {
      await rm(backup, { recursive: true, force: true });
    } catch (error) {
      console.warn(`Could not remove previous runtime backup ${backup}: ${error.message}`);
    }
  }
  return true;
}
