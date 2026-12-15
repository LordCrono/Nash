import test from "node:test";
import assert from "node:assert/strict";
import {
  applyOAuthAction, emptyOAuthState, isClaudeRedirect, identityForRedirect, CLAUDE_REDIRECT,
} from "../src/mcp-oauth-server.js";
import { applyInboxAction, emptyInbox } from "../src/inbox.js";
import { NashMemory } from "../src/memory.js";

/* Claude de verdade (Anthropic) na porta MCP: redirect oficial exato,
 * identidade/escopo próprios, mesmas recusas do GPT na inbox. */

test("redirect oficial do Claude aceito; estranhos recusados", () => {
  assert.equal(isClaudeRedirect(CLAUDE_REDIRECT), true);
  assert.equal(identityForRedirect(CLAUDE_REDIRECT), "claude");
  for (const bad of [
    "https://claude.ai/api/mcp/auth_callback?x=1",
    "https://claude.ai.evil.com/api/mcp/auth_callback",
    "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai/outro",
    "https://exemplo.com/api/mcp/auth_callback",
  ]) assert.equal(identityForRedirect(bad), null, bad);
});

test("DCR claude emite escopo nash:claude e token verifica identidade claude", async () => {
  const state = emptyOAuthState();
  const reg = await applyOAuthAction(state, "register-client",
    { redirect_uris: [CLAUDE_REDIRECT], client_name: "Claude" });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.scope, "nash:claude");
  const verifier = "a".repeat(64);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const issued = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: CLAUDE_REDIRECT, code_challenge: challenge,
  });
  assert.equal(issued.status, 200);
  const tokens = await applyOAuthAction(state, "exchange-code", {
    code: issued.body.code, client_id: reg.body.client_id,
    redirect_uri: CLAUDE_REDIRECT, code_verifier: verifier,
  });
  assert.equal(tokens.status, 200);
  assert.equal(tokens.body.scope, "nash:claude");
  const verified = await applyOAuthAction(state, "verify-access", { token: tokens.body.access_token });
  assert.equal(verified.body.identity, "claude");
  const refreshed = await applyOAuthAction(state, "refresh", {
    refresh_token: tokens.body.refresh_token, client_id: reg.body.client_id,
  });
  assert.equal(refreshed.body.scope, "nash:claude");
});

test("claude cria missão com origem própria; claim/result/transition recusados", () => {
  const state = emptyInbox();
  const created = applyInboxAction(state, "claude", "create-mission",
    { titulo: "Oi", descricao: "Teste", idempotencyKey: "k1" });
  assert.equal(created.status, 201);
  assert.equal(created.body.mission.origem, "claude");
  for (const action of ["claim-mission", "result-mission", "transition-mission"]) {
    const refused = applyInboxAction(state, "claude", action,
      { id: created.body.mission.id, estado: "COMPLETED", resultado: "x" });
    assert.equal(refused.status, 403, action);
  }
});

/* Regressão primeiro contato: a allowlist de atores na borda do DO
 * (memory.js /inbox) não tinha "claude" — nash_missao_enviar voltava
 * "Ação da inbox inválida." mesmo com OAuth/ferramentas ok. O teste
 * passa pela camada do DO, não só por applyInboxAction. */
test("missão via identidade claude ponta a ponta pela borda do DO", async () => {
  const data = new Map();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async transaction(callback) {
        return callback({
          get: async key => data.get(key),
          put: async (key, value) => data.set(key, structuredClone(value)),
        });
      },
    },
  }, {});
  const call = body => instance.fetch(new Request("https://nash.example/inbox", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  const created = await call({ actor: "claude", action: "create-mission",
    input: { titulo: "Primeiro contato Claude-Nash", descricao: "Teste", idempotencyKey: "fc1" } });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.mission.origem, "claude");
  assert.equal(createdBody.mission.estado, "QUEUED");
  const listed = await call({ actor: "claude", action: "list-missions", input: {} });
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).missions.length, 1);
  const refused = await call({ actor: "claude", action: "claim-mission",
    input: { id: createdBody.mission.id } });
  assert.equal(refused.status, 403);
  const unknown = await call({ actor: "estranho", action: "list-missions", input: {} });
  assert.equal(unknown.status, 400);
});
