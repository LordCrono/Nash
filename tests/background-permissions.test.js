import test from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_PERMISSION_IDS, getBackgroundToolAllowlist, normalizeBackgroundPermissions } from "../src/background-permissions.js";

test("background permissions default to no external data access", () => {
  assert.deepEqual(normalizeBackgroundPermissions(undefined), []);
  const allowed = getBackgroundToolAllowlist();
  for (const tool of ["core.plan", "delta.plan", "compute.inspect", "code.sandbox", "google.status"]) {
    assert.equal(allowed.has(tool), true, tool);
  }
  for (const tool of ["delta.audit", "network.fetch", "comfyui.status", "video.status", "library.list", "library.read", "library.readtext", "google.gmail.search", "google.drive.search"]) {
    assert.equal(allowed.has(tool), false, tool);
  }
});

test("background permissions are normalized, deduplicated and mapped narrowly", () => {
  assert.deepEqual(
    normalizeBackgroundPermissions(["network.read", "google.gmail.read", "network.read"]),
    ["google.gmail.read", "network.read"]
  );
  const gmail = getBackgroundToolAllowlist(["google.gmail.read"]);
  assert.equal(gmail.has("google.gmail.search"), true);
  assert.equal(gmail.has("google.drive.search"), false);
  const library = getBackgroundToolAllowlist(["library.read"]);
  assert.equal(library.has("library.list"), true);
  assert.equal(library.has("library.readtext"), true);
  assert.equal(library.has("library.writetext"), false);
  const media = getBackgroundToolAllowlist(["media.status"]);
  assert.equal(media.has("comfyui.status"), true);
  assert.equal(media.has("video.status"), true);
  const repository = getBackgroundToolAllowlist(["repository.read"]);
  assert.equal(repository.has("delta.audit"), true);
  assert.equal(repository.has("network.fetch"), false);
});

test("unknown, null and oversized permission grants fail closed", () => {
  assert.equal(normalizeBackgroundPermissions(null), null);
  assert.equal(normalizeBackgroundPermissions(["admin"]), null);
  assert.equal(normalizeBackgroundPermissions([...BACKGROUND_PERMISSION_IDS, "extra"]), null);
  assert.throws(() => getBackgroundToolAllowlist(["admin"]), /NASH_BACKGROUND_BLOCKED_AUTHORIZATION/);
});

test("even the full read permission set never enables mutating tools", () => {
  const allowed = getBackgroundToolAllowlist(BACKGROUND_PERMISSION_IDS);
  for (const tool of ["tasks.manage", "library.delete", "library.writetext", "library.edittext", "video.submit", "audio.synthesize", "audio.transcribe", "image.generate"]) {
    assert.equal(allowed.has(tool), false, tool);
  }
});


test("read-only Google grants never authorize sending or modifying Gmail", () => {
  const allowed = getBackgroundToolAllowlist(["google.gmail.read"]);
  for (const tool of ["google.gmail.send", "google.gmail.modify", "google.gmail.delete", "google.gmail.reply"]) {
    assert.equal(allowed.has(tool), false, tool);
  }
  assert.equal(allowed.has("google.gmail.search"), true);
});
