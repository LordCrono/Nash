const PROTECTED_GAME_DATA_FILENAMES = new Set(["game.tar.gz"]);

export function findProtectedGameDataFiles(paths) {
  return Array.from(paths || []).filter(value => {
    const normalized = String(value).replace(/\\\\/g, "/");
    const basename = normalized.slice(normalized.lastIndexOf("/") + 1).toLowerCase();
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
