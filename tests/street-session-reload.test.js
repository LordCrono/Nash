import test from "node:test";
import assert from "node:assert/strict";

test("Street Session restores a saved checkpoint after a page reload", async () => {
  const originalDescriptors = Object.fromEntries(
    ["document", "localStorage", "requestAnimationFrame", "cancelAnimationFrame"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const originalRandom = Math.random;
  const storage = new Map();
  let rafQueue = [];
  let nextFrameId = 1;

  function button() {
    const listeners = new Map();
    return {
      disabled: false,
      textContent: "",
      addEventListener(type, callback) { listeners.set(type, callback); },
      click() { listeners.get("click")?.(); },
    };
  }

  function environment() {
    const ids = ["games-section", "skate-game", "game-start", "game-pause", "game-save", "game-resume", "game-jump", "game-fullscreen", "game-score", "game-best", "game-save-status"];
    const elements = new Map(ids.map(id => [id, id === "skate-game" ? null : button()]));
    const context = {
      createLinearGradient() { return { addColorStop() {} }; },
      fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
    };
    elements.set("skate-game", { width: 900, height: 360, getContext: () => context, addEventListener() {} });
    let ready;
    const document = {
      activeElement: null,
      getElementById(id) { return elements.get(id) ?? null; },
      addEventListener(type, callback) { if (type === "DOMContentLoaded") ready = callback; },
    };
    return { document, elements, ready: () => ready() };
  }

  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem(key) { return storage.has(key) ? storage.get(key) : null; },
        setItem(key, value) { storage.set(key, String(value)); },
        removeItem(key) { storage.delete(key); },
      },
    });
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      configurable: true,
      value(callback) { const id = nextFrameId++; rafQueue.push({ id, callback }); return id; },
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      configurable: true,
      value(id) { rafQueue = rafQueue.filter(frame => frame.id !== id); },
    });
    Math.random = () => 0.99;

    const firstPage = environment();
    Object.defineProperty(globalThis, "document", { configurable: true, value: firstPage.document });
    await import("../public/games.js?reload-regression=first");
    firstPage.ready();
    firstPage.elements.get("game-start").click();
    const firstFrame = rafQueue.shift();
    assert.ok(firstFrame, "starting a game should schedule an animation frame");
    firstFrame.callback(performance.now() + 17);
    firstPage.elements.get("game-pause").click();
    firstPage.elements.get("game-save").click();

    const rawSave = storage.get("nash:street-session:save:v1");
    assert.ok(rawSave, "saving should write a checkpoint to local storage");
    const saved = JSON.parse(rawSave);
    assert.ok(saved.score > 0, "the checkpoint should retain gameplay progress");

    const reloadedPage = environment();
    Object.defineProperty(globalThis, "document", { configurable: true, value: reloadedPage.document });
    await import("../public/games.js?reload-regression=second");
    reloadedPage.ready();
    assert.equal(reloadedPage.elements.get("game-resume").disabled, false, "reload should detect the saved checkpoint and enable Continue");
    assert.match(reloadedPage.elements.get("game-save-status").textContent, /Há uma sessão salva/);

    reloadedPage.elements.get("game-resume").click();
    assert.equal(reloadedPage.elements.get("game-score").textContent, String(Math.floor(saved.score)));
    assert.match(reloadedPage.elements.get("game-save-status").textContent, /Sessão restaurada/);
  } finally {
    Math.random = originalRandom;
    for (const [name, descriptor] of Object.entries(originalDescriptors)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
