import { mkdtemp, mkdir, readFile, rm, cp, writeFile, readdir, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assertNoProtectedGameData } from "./game-build-safety.mjs";
import { patchViceCityServiceWorkerScope } from "./vice-city-patches.mjs";

const ROOT = process.cwd();
const UPSTREAM = "https://github.com/joncodeofficial/gta-vice-city-wasm.git";
const REVISION = "9f47c19862fcd04b0e185649c0122d21944f4bc5";
const DEST = path.join(ROOT, "public", "games", "vice-city");
const temp = await mkdtemp(path.join(tmpdir(), "nash-vice-city-"));
let staging = null;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? result.signal})`);
}

async function listRelativeFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in runtime output: ${relative}`);
    }
    if (entry.isDirectory()) {
      files.push(...await listRelativeFiles(path.join(directory, entry.name), relative));
    } else {
      files.push(relative);
    }
  }
  return files;
}

async function publishRuntime(source, destination) {
  const backup = `${destination}.backup-${process.pid}-${Date.now()}`;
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
}

try {
  run("git", ["clone", "--filter=blob:none", "--no-checkout", UPSTREAM, temp]);
  run("git", ["checkout", "--detach", REVISION], { cwd: temp });

  const viteConfig = path.join(temp, "vite.config.js");
  let viteSource = await readFile(viteConfig, "utf8");
  const upstreamBase = 'base: "/gta-vice-city-wasm/"';
  if (!viteSource.includes(upstreamBase)) throw new Error("Expected upstream Vite base path not found.");
  viteSource = viteSource.replace(upstreamBase, 'base: "/games/vice-city/"');
  await writeFile(viteConfig, viteSource);

  const htmlFile = path.join(temp, "index.html");
  let html = await readFile(htmlFile, "utf8");
  const videoTag = '<video class="intro" src="/intro.mp4"></video>';
  if (!html.includes(videoTag)) throw new Error("Expected intro video tag not found.");
  html = html.replace(videoTag, '<video class="intro" preload="none" src="/intro.mp4"></video>');
  await writeFile(htmlFile, html);

  const prefix = "/games/vice-city";
  for (const file of ["src/main.js", "public/sw.js", "public/game.js"]) {
    const full = path.join(temp, file);
    let source = await readFile(full, "utf8");
    if (file === "src/main.js") source = patchViceCityServiceWorkerScope(source);
    const patched = source
      .replaceAll('"/vcbr/', `"${prefix}/vcbr/`)
      .replaceAll("'/vcbr/", `'${prefix}/vcbr/`)
      .replaceAll('"/vcsky/', `"${prefix}/vcsky/`)
      .replaceAll("'/vcsky/", `'${prefix}/vcsky/`);
    let finalSource = patched;
    if (file === "public/sw.js") {
      const originalServe = "serveFromOPFS(event.request, path)";
      if (!finalSource.includes(originalServe)) throw new Error("Could not isolate OPFS paths in the nested Service Worker.");
      finalSource = finalSource.replace(originalServe, 'serveFromOPFS(event.request, path.slice("/games/vice-city".length))');
    }
    if (finalSource === source) throw new Error(`No runtime paths patched in ${file}`);
    await writeFile(full, finalSource);
  }

  run("pnpm", ["install", "--frozen-lockfile"], { cwd: temp });
  run("pnpm", ["build"], { cwd: temp });

  const gamesDir = path.dirname(DEST);
  await mkdir(gamesDir, { recursive: true });
  staging = await mkdtemp(path.join(gamesDir, ".vice-city-stage-"));
  await cp(path.join(temp, "dist"), staging, { recursive: true });
  await cp(path.join(temp, "LICENSE"), path.join(staging, "UPSTREAM-LICENSE-MIT.txt"));

  const builtHtml = await readFile(path.join(staging, "index.html"), "utf8");
  const builtWorker = await readFile(path.join(staging, "sw.js"), "utf8");
  const builtGame = await readFile(path.join(staging, "game.js"), "utf8");
  if (!builtHtml.includes("/games/vice-city/")) throw new Error("Vite output does not use the NASH runtime prefix.");
  if (!builtWorker.includes("/games/vice-city/vcbr/") || !builtWorker.includes("/games/vice-city/vcsky/") ||
      !builtWorker.includes('path.slice("/games/vice-city".length)')) {
    throw new Error("The nested Service Worker paths were not rewritten or OPFS prefix stripping is missing.");
  }
  if (!builtGame.includes("/games/vice-city/vcbr/") || !builtGame.includes("/games/vice-city/vcsky/")) {
    throw new Error("The WASM engine asset paths were not rewritten.");
  }

  assertNoProtectedGameData(await listRelativeFiles(staging));
  await publishRuntime(staging, DEST);
  console.log(`Vice City runtime built from ${REVISION} into public/games/vice-city (no game data archive included).`);
} finally {
  if (staging) await rm(staging, { recursive: true, force: true });
  await rm(temp, { recursive: true, force: true });
}
