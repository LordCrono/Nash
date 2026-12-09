import test from "node:test";
import assert from "node:assert/strict";
import { dispatchPreviewDeployment } from "../src/control-plane.js";

/* NASHVERSE Fase 5 (hub, auditoria §8.1): o dispatch de Preview deve
 * apontar para a linha de consolidação
 * (fix/comfyui-first-png-lcm-fast-path-v1), nunca para a branch antiga
 * (feat/nash-chatgpt-mcp). O fetch é mockado: nenhum chamado real ao
 * GitHub acontece aqui. */

const TOKEN = "ghp_tokendeTesteComMaisDe20Caracteres";

async function withMockFetch(status, run) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return { status };
  };
  try {
    return { outcome: await run(), calls };
  } finally {
    globalThis.fetch = original;
  }
}

test("control-plane dispatches the preview workflow on the consolidation branch", async () => {
  const { outcome, calls } = await withMockFetch(204, () =>
    dispatchPreviewDeployment({ GITHUB_ACTIONS_TOKEN: TOKEN }));
  assert.equal(outcome.accepted, true);
  assert.equal(outcome.workflow, "nash-preview.yml");
  assert.equal(outcome.branch, "fix/comfyui-first-png-lcm-fast-path-v1");
  assert.equal(outcome.productionTouched, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/repos\/LordCrono\/Nash\/actions\/workflows\/nash-preview\.yml\/dispatches/);
  assert.equal(calls[0].init.method, "POST");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.ref, "fix/comfyui-first-png-lcm-fast-path-v1");
  assert.notEqual(body.ref, "feat/nash-chatgpt-mcp");
});

test("control-plane refuses dispatch without a configured token", async () => {
  const { outcome, calls } = await withMockFetch(204, () =>
    dispatchPreviewDeployment({}));
  assert.equal(outcome.status, 503);
  assert.equal(outcome.error, "O controle remoto ainda não foi configurado no Preview.");
  assert.equal(calls.length, 0, "sem token, nenhum chamado ao GitHub");

  const short = await dispatchPreviewDeployment({ GITHUB_ACTIONS_TOKEN: "curto" });
  assert.equal(short.status, 503);
});

test("control-plane maps GitHub refusals to honest errors", async () => {
  const { outcome: denied } = await withMockFetch(403, () =>
    dispatchPreviewDeployment({ GITHUB_ACTIONS_TOKEN: TOKEN }));
  assert.equal(denied.status, 502);
  assert.match(denied.error, /permissão do controle remoto/);

  const { outcome: missing } = await withMockFetch(404, () =>
    dispatchPreviewDeployment({ GITHUB_ACTIONS_TOKEN: TOKEN }));
  assert.equal(missing.status, 502);
  assert.match(missing.error, /não foi encontrado/);

  const { outcome: limited } = await withMockFetch(429, () =>
    dispatchPreviewDeployment({ GITHUB_ACTIONS_TOKEN: TOKEN }));
  assert.equal(limited.status, 429);
});
