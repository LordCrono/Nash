const SERVICE_WORKER_SETUP_BLOCK = [
  '    console.log("[setup] registering SW...");',
  '    await navigator.serviceWorker.register(`${BASE}sw.js`, { updateViaCache: "none" });',
  '    await navigator.serviceWorker.ready;',
  '    console.log("[setup] SW ready");',
  '',
  '    if (!navigator.serviceWorker.controller) {',
  '      console.log("[setup] SW not yet controlling page — reloading...");',
  '      window.location.reload();',
  '      return;',
  '    }',
].join("\n");

const SERVICE_WORKER_SCOPE_GUARD = [
  '    console.log("[setup] registering SW...");',
  '    await navigator.serviceWorker.register(`${BASE}sw.js`, { updateViaCache: "none" });',
  '    await navigator.serviceWorker.ready;',
  '    console.log("[setup] SW ready");',
  '',
  '    const expectedControllerPath = new URL(`${BASE}sw.js`, window.location.href).pathname;',
  '    const controllerPath = navigator.serviceWorker.controller',
  '      ? new URL(navigator.serviceWorker.controller.scriptURL).pathname',
  '      : "";',
  '    const reloadKey = `nash:vice-city:sw-controller-reload:${expectedControllerPath}`;',
  '    if (controllerPath !== expectedControllerPath) {',
  '      let canTrackReload = false;',
  '      let alreadyReloaded = false;',
  '      try {',
  '        alreadyReloaded = sessionStorage.getItem(reloadKey) === "1";',
  '        canTrackReload = true;',
  '      } catch {}',
  '      if (!canTrackReload) {',
  '        throw new Error("Cannot safely verify the nested game Service Worker controller.");',
  '      }',
  '      if (!alreadyReloaded) {',
  '        try { sessionStorage.setItem(reloadKey, "1"); }',
  '        catch { throw new Error("Cannot safely retry game Service Worker activation."); }',
  '        console.log("[setup] nested SW not yet controlling page — reloading once...");',
  '        window.location.reload();',
  '        return;',
  '      }',
  '      throw new Error(`Expected ${expectedControllerPath} to control the game page; got ${controllerPath || "none"}.`);',
  '    }',
  '    try { sessionStorage.removeItem(reloadKey); } catch {}',
].join("\n");

export function patchViceCityServiceWorkerScope(source) {
  if (typeof source !== "string") throw new TypeError("Vice City main source must be a string.");
  const matches = source.split(SERVICE_WORKER_SETUP_BLOCK).length - 1;
  if (matches !== 1) {
    throw new Error(`Expected exactly one upstream Service Worker setup block; found ${matches}.`);
  }
  return source.replace(SERVICE_WORKER_SETUP_BLOCK, SERVICE_WORKER_SCOPE_GUARD);
}
