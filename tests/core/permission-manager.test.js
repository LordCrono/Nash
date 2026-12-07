import test from "node:test";
import assert from "node:assert/strict";
import {
  createBackgroundPermissionManager, assertPermissionManager,
  PERMISSION_MANAGER_CONTRACT,
} from "../../src/core/permission-manager.js";

test("permission-manager: normalize dedupes and sorts, null on malformed input", () => {
  const manager = createBackgroundPermissionManager();
  assert.equal(manager.contract, PERMISSION_MANAGER_CONTRACT);
  assert.deepEqual(manager.normalize(["library.read", "network.read", "library.read"]), ["library.read", "network.read"]);
  assert.deepEqual(manager.normalize([]), []);
  assert.deepEqual(manager.normalize(undefined), []);
  assert.equal(manager.normalize(["nope"]), null);
  assert.equal(manager.normalize("library.read"), null);
});

test("permission-manager: allowlist unlocks tools only with their permission", () => {
  const manager = createBackgroundPermissionManager();
  const base = manager.allowlist([]);
  assert.equal(base.has("core.plan"), true);
  assert.equal(base.has("compute.inspect"), true);
  assert.equal(base.has("network.fetch"), false);
  const withNet = manager.allowlist(["network.read"]);
  assert.equal(withNet.has("network.fetch"), true);
  assert.equal(withNet.has("library.read"), false);
  const withLib = manager.allowlist(["library.read"]);
  assert.equal(withLib.has("library.read"), true);
  assert.equal(withLib.has("library.list"), true);
  assert.throws(() => manager.allowlist(["nope"]), /permissões da missão são inválidas/);
});

test("permission-manager: isToolAllowed is the allowlist membership check", () => {
  const manager = createBackgroundPermissionManager();
  assert.equal(manager.isToolAllowed("core.plan", []), true);
  assert.equal(manager.isToolAllowed("google.gmail.search", []), false);
  assert.equal(manager.isToolAllowed("google.gmail.search", ["google.gmail.read"]), true);
});

test("permission-manager: requiresConfirmation names the flag or null", () => {
  const manager = createBackgroundPermissionManager();
  assert.equal(manager.requiresConfirmation("comfyui.generate"), "confirmed");
  assert.equal(manager.requiresConfirmation("video.submit"), "confirmed");
  assert.equal(manager.requiresConfirmation("audio.synthesize"), "confirmed");
  assert.equal(manager.requiresConfirmation("image.generate"), "approvePaidInference");
  assert.equal(manager.requiresConfirmation("core.plan"), null);
  assert.equal(manager.requiresConfirmation("library.read"), null);
});

test("permission-manager: classify follows the command-channel gating", () => {
  const manager = createBackgroundPermissionManager();
  assert.equal(manager.classify("core.plan"), "read_only");
  assert.equal(manager.classify("library.writetext"), "mutating");
  assert.equal(manager.classify("comfyui.generate"), "confirmation");
  assert.equal(manager.classify("chat.reply"), "forbidden");
  assert.equal(manager.classify("library.delete"), "forbidden");
});

test("permission-manager: replaceability — a stub satisfies the contract", () => {
  const stub = {
    normalize: () => [], allowlist: () => new Set(),
    isToolAllowed: () => false, requiresConfirmation: () => null, classify: () => "forbidden",
  };
  assert.equal(assertPermissionManager(stub), true);
  assert.throws(() => assertPermissionManager({ normalize: () => [] }), /métodos ausentes/);
});
