import test from "node:test";
import assert from "node:assert/strict";
import {
  applyOAuthAction, emptyOAuthState, identityForRedirect,
  GROK_REDIRECT, MISTRAL_REDIRECT, MISTRAL_DEBUGGER_REDIRECT,
} from "../src/mcp-oauth-server.js";
import { applyInboxAction, emptyInbox } from "../src/inbox.js";
import { NashMemory } from "../src/memory.js";

/* Grok, Mistral e Gemini na porta MCP: callbacks oficiais restritos,
 * identidade/escopo próprios, mesmas recusas de gpt/claude. */

const GEMINI_REDIRECT =
  "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1234567890-api_example_com";

const CASES = [
  ["grok", GROK_REDIRECT],
  ["mistral", MISTRAL_REDIRECT],
  ["gemini", GEMINI_REDIRECT],
];

test("callbacks oficiais aceitos; estranhos recusados", () => {
  for (const [identity, redirect] of CASES) {
    assert.equal(identityForRedirect(redirect), identity, redirect);
  }
  assert.equal(identityForRedirect(GROK_REDIRECT.slice(0, -1)), "grok");
  assert.equal(identityForRedirect(MISTRAL_DEBUGGER_REDIRECT), "mistral");
  for (const bad of [
    "https://grok.com/outro",
    "https://grok.com.evil.com/connectors-oauth-exchange-code/",
    "http://grok.com/connectors-oauth-exchange-code/",
    "https://chat.mistral.ai/v1/integrations_auth/oauth2_callback",
    "https://callback.mistral.ai/outro",
    "https://callback.mistral.ai.evil.com/v1/integrations_auth/oauth2_callback",
    "https://oauth-redirect.googleusercontent.com/r/outro",
    "https://oauth-redirect.googleusercontent.com.evil.com/r/user_bound_custom-mcp-1",
    GEMINI_REDIRECT + "?x=1",
    "https://exemplo.com/connectors-oauth-exchange-code/",
  ]) assert.equal(identityForRedirect(bad), null, bad);
});

for (const [identity, redirect] of CASES) {
  test(`DCR ${identity} emite escopo próprio e token verifica identidade`, async () => {
    const state = emptyOAuthState();
    const reg = await applyOAuthAction(state, "register-client",
      { redirect_uris: [redirect] });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.scope, "nash:" + identity);
    const verifier = "b".repeat(64);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const issued = await applyOAuthAction(state, "issue-code", {
      client_id: reg.body.client_id, redirect_uri: redirect, code_challenge: challenge,
    });
    assert.equal(issued.status, 200);
    const tokens = await applyOAuthAction(state, "exchange-code", {
      code: issued.body.code, client_id: reg.body.client_id,
      redirect_uri: redirect, code_verifier: verifier,
    });
    assert.equal(tokens.status, 200);
    assert.equal(tokens.body.scope, "nash:" + identity);
    const verified = await applyOAuthAction(state, "verify-access",
      { token: tokens.body.access_token });
    assert.equal(verified.body.identity, identity);
  });

  test(`${identity} cria missão com origem própria; claim/result/transition recusados`, () => {
    const state = emptyInbox();
    const created = applyInboxAction(state, identity, "create-mission",
      { titulo: "Oi", descricao: "Teste", idempotencyKey: "k-" + identity });
    assert.equal(created.status, 201);
    assert.equal(created.body.mission.origem, identity);
    for (const action of ["claim-mission", "result-mission", "transition-mission"]) {
      const refused = applyInboxAction(state, identity, action,
        { id: created.body.mission.id, estado: "COMPLETED", resultado: "x" });
      assert.equal(refused.status, 403, action);
    }
  });
}

/* Regressão da allowlist do DO (bug do primeiro contato Claude):
 * cada ator novo precisa passar pela borda, não só applyInboxAction. */
test("missões grok/mistral/gemini ponta a ponta pela borda do DO", async () => {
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
  for (const identity of ["grok", "mistral", "gemini"]) {
    const created = await call({ actor: identity, action: "create-mission",
      input: { titulo: "Primeiro contato " + identity, descricao: "Teste",
        idempotencyKey: "fc-" + identity } });
    assert.equal(created.status, 201, identity);
    const body = await created.json();
    assert.equal(body.mission.origem, identity);
    const refused = await call({ actor: identity, action: "claim-mission",
      input: { id: body.mission.id } });
    assert.equal(refused.status, 403, identity);
  }
  const unknown = await call({ actor: "estranho", action: "list-missions", input: {} });
  assert.equal(unknown.status, 400);
});
