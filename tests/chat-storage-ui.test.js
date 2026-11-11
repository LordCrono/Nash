import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");

test("chat UI explains that local browser storage is not an encrypted vault", () => {
  assert.match(html, /chat-storage-privacy-note/);
  assert.match(html, /não é um cofre criptografado/i);
  assert.match(html, /não guarde senhas, tokens ou chaves/i);
});

test("chat sync is serialized per conversation and bounded by an abortable timeout", () => {
  assert.match(app, /createSyncQueue/);
  assert.match(app, /new globalThis\.AbortController\(\)/);
  assert.match(app, /controller\.abort\(\), 15000/);
  assert.match(app, /signal: controller\.signal/);
  assert.match(app, /globalThis\.clearTimeout\(timeoutId\)/);
});

const ciWorkflow = await readFile(new URL("../.github/workflows/nash-ci.yml", import.meta.url), "utf8");
const testsWorkflow = await readFile(new URL("../.github/workflows/nash-tests.yml", import.meta.url), "utf8");

test("multi-chat branch and pull request base are covered by both GitHub Actions workflows", () => {
  assert.ok(ciWorkflow.includes("pull_request:\\n    branches:\\n      - feat/nash-multichat-provider-resilience"));
  assert.ok(ciWorkflow.includes("pull_request:\\n    branches:\\n      - feat/nash-multichat-provider-resilience"));
  assert.ok(testsWorkflow.includes("pull_request:\\n    branches:\\n      - feat/nash-multichat-provider-resilience"));
  assert.ok(testsWorkflow.includes("pull_request:\\n    branches:\\n      - feat/nash-multichat-provider-resilience"));
});
