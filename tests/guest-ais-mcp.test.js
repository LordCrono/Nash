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

/* Regressão 2026-12-15: registro cheio (20 clientes de validações e
 * tentativas) fazia o DCR do Mistral retornar 429 sempre. Reuso
 * idempotente por redirect + despejo de cliente sem token vivo. */
test("DCR repetido do Mistral reusa cliente, não enche o registro", async () => {
  const state = emptyOAuthState();
  const payload = {
    client_name: "Mistral", redirect_uris: [MISTRAL_REDIRECT],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"], token_endpoint_auth_method: "none",
    scope: "nash:mistral",
  };
  const first = await applyOAuthAction(state, "register-client", payload);
  const second = await applyOAuthAction(state, "register-client", payload);
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(second.body.client_id, first.body.client_id);
  assert.equal(second.body.scope, "nash:mistral");
  assert.equal(state.clients.length, 1);
});

test("registro cheio despeja cliente sem token vivo e aceita Mistral", async () => {
  const state = emptyOAuthState();
  for (let i = 0; i < 50; i++) {
    state.clients.push({
      client_id: "velho-" + i, identity: "gpt",
      redirect_uris: ["https://chatgpt.com/connector/oauth/id" + i],
      client_name: "ChatGPT", criadoEm: new Date(0).toISOString(),
    });
  }
  /* cliente conectado de verdade (token vivo) é preservado */
  state.tokens.push({
    hash: "x", tipo: "refresh", client_id: "velho-0", identity: "gpt",
    scope: "nash:gpt", expiraEm: Date.now() + 60_000,
  });
  const reg = await applyOAuthAction(state, "register-client", {
    redirect_uris: [MISTRAL_REDIRECT], scope: "nash:mistral",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.scope, "nash:mistral");
  assert.ok(state.clients.some(c => c.client_id === "velho-0"));
  assert.ok(state.clients.length <= 50);
});

/* Clientes estáticos Mistral/Gemini (ID+segredo fixos no formulário):
 * segredo confere por hash, redirect oficial da identidade, token
 * com identidade própria; segredo errado e redirect trocado recusam. */
test("cliente estático mistral/gemini: fluxo completo com segredo", async () => {
  const secret = "segredo-de-teste";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const secretHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  const statics = {
    "nash-mistral": { identity: "mistral", secretHash },
    "nash-gemini": { identity: "gemini", secretHash },
  };
  const verifier = "c".repeat(64);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  for (const [client_id, redirect, identity] of [
    ["nash-mistral", MISTRAL_REDIRECT, "mistral"],
    ["nash-gemini", GEMINI_REDIRECT, "gemini"],
  ]) {
    const state = emptyOAuthState();
    const wrong = await applyOAuthAction(state, "issue-code", {
      client_id, redirect_uri: "https://exemplo.com/cb", code_challenge: challenge,
    }, Date.now(), statics);
    assert.equal(wrong.status, 400, client_id);
    const issued = await applyOAuthAction(state, "issue-code", {
      client_id, redirect_uri: redirect, code_challenge: challenge,
    }, Date.now(), statics);
    assert.equal(issued.status, 200, client_id);
    const badSecret = await applyOAuthAction(state, "exchange-code", {
      code: issued.body.code, client_id, client_secret: "errado",
      redirect_uri: redirect, code_verifier: verifier,
    }, Date.now(), statics);
    assert.equal(badSecret.status, 401, client_id);
    const tokens = await applyOAuthAction(state, "exchange-code", {
      code: issued.body.code, client_id, client_secret: secret,
      redirect_uri: redirect, code_verifier: verifier,
    }, Date.now(), statics);
    assert.equal(tokens.status, 200, client_id);
    assert.equal(tokens.body.scope, "nash:" + identity);
    const refreshed = await applyOAuthAction(state, "refresh", {
      refresh_token: tokens.body.refresh_token, client_id, client_secret: secret,
    }, Date.now(), statics);
    assert.equal(refreshed.status, 200, client_id);
  }
});

/* Regressão 2026-12-15 (Mistral): authorize veio scope=nash:gpt (o
 * primeiro escopo anunciado) — escopo deriva do cliente registrado,
 * pedido incompatível é ignorado; redirect de outra identidade com
 * cliente Mistral é recusado. DCR confidencial (Gemini) emite
 * segredo e exige no token. */
test("mistral com scope=nash:gpt emite token nash:mistral, nunca gpt", async () => {
  const state = emptyOAuthState();
  const reg = await applyOAuthAction(state, "register-client", {
    client_name: "Mistral", redirect_uris: [MISTRAL_REDIRECT],
    grant_types: ["authorization_code", "refresh_token", "client_credentials"],
    response_types: ["code", "token"], token_endpoint_auth_method: "none",
    scope: "nash:gpt",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.scope, "nash:mistral");
  const verifier = "d".repeat(64);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const cross = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id,
    redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
    code_challenge: challenge, scope: "nash:gpt",
  });
  assert.equal(cross.status, 400);
  const issued = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: MISTRAL_REDIRECT,
    code_challenge: challenge, scope: "nash:gpt",
  });
  assert.equal(issued.status, 200);
  const tokens = await applyOAuthAction(state, "exchange-code", {
    code: issued.body.code, client_id: reg.body.client_id,
    redirect_uri: MISTRAL_REDIRECT, code_verifier: verifier, scope: "nash:gpt",
  });
  assert.equal(tokens.status, 200);
  assert.equal(tokens.body.scope, "nash:mistral");
});

test("DCR confidencial gemini: segredo emitido, exigido e escopo próprio", async () => {
  const state = emptyOAuthState();
  const reg = await applyOAuthAction(state, "register-client", {
    client_name: "Gemini", redirect_uris: [GEMINI_REDIRECT],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "client_secret_basic", scope: "",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.scope, "nash:gemini");
  assert.equal(reg.body.token_endpoint_auth_method, "client_secret_basic");
  assert.ok(reg.body.client_secret?.length >= 32);
  const verifier = "e".repeat(64);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const issued = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: GEMINI_REDIRECT,
    code_challenge: challenge,
  });
  assert.equal(issued.status, 200);
  const noSecret = await applyOAuthAction(state, "exchange-code", {
    code: issued.body.code, client_id: reg.body.client_id,
    redirect_uri: GEMINI_REDIRECT, code_verifier: verifier,
  });
  assert.equal(noSecret.status, 401);
  const tokens = await applyOAuthAction(state, "exchange-code", {
    code: issued.body.code, client_id: reg.body.client_id,
    client_secret: reg.body.client_secret,
    redirect_uri: GEMINI_REDIRECT, code_verifier: verifier,
  });
  assert.equal(tokens.status, 200);
  assert.equal(tokens.body.scope, "nash:gemini");
});

/* Regressão 2026-12-15 (Mistral): authorize com
 * code_challenge_method=S256 SEM code_challenge era 400. Challenge
 * ausente emite código e troca sem verifier; com challenge, verifier
 * continua obrigatório. */
test("mistral sem PKCE: issue+exchange sem verifier; com challenge exige verifier", async () => {
  const state = emptyOAuthState();
  const reg = await applyOAuthAction(state, "register-client", {
    redirect_uris: [MISTRAL_REDIRECT], client_name: "Mistral",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"], token_endpoint_auth_method: "none",
  });
  assert.equal(reg.status, 201);
  const issued = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: MISTRAL_REDIRECT,
    code_challenge: "",
  });
  assert.equal(issued.status, 200);
  const tokens = await applyOAuthAction(state, "exchange-code", {
    code: issued.body.code, client_id: reg.body.client_id,
    redirect_uri: MISTRAL_REDIRECT, code_verifier: "",
  });
  assert.equal(tokens.status, 200);
  assert.equal(tokens.body.scope, "nash:mistral");

  const verifier = "f".repeat(64);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const issuedPkce = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: MISTRAL_REDIRECT,
    code_challenge: challenge,
  });
  assert.equal(issuedPkce.status, 200);
  const semVerifier = await applyOAuthAction(state, "exchange-code", {
    code: issuedPkce.body.code, client_id: reg.body.client_id,
    redirect_uri: MISTRAL_REDIRECT, code_verifier: "",
  });
  assert.equal(semVerifier.status, 400);
});

/* Regressão 2026-12-15 (Gemini): DCR registra SEIS redirects
 * (3 hosts Google × /r/+/a/); aceitar só produção rejeitava tudo. */
test("gemini DCR com seis redirects oficiais registra e emite código", async () => {
  const id = "user_bound_custom-mcp-1234567890-nash_example";
  const redirects = [
    "oauth-redirect.googleusercontent.com",
    "oauth-redirect-sandbox.googleusercontent.com",
    "oauth-redirect-test.googleusercontent.com",
  ].flatMap(host => [`https://${host}/r/${id}`, `https://${host}/a/${id}`]);
  for (const uri of redirects) assert.equal(identityForRedirect(uri), "gemini", uri);
  assert.equal(identityForRedirect(
    "https://oauth-redirect-sandbox.googleusercontent.com/r/outro"), null);
  const state = emptyOAuthState();
  const reg = await applyOAuthAction(state, "register-client", {
    redirect_uris: redirects, client_name: "Gemini",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"], token_endpoint_auth_method: "none",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.scope, "nash:gemini");
  const issued = await applyOAuthAction(state, "issue-code", {
    client_id: reg.body.client_id, redirect_uri: redirects[0], code_challenge: "",
  });
  assert.equal(issued.status, 200);
});

/* Diagnóstico: rejeição DCR/authorize fica registrada com motivo,
 * host/path do redirect e campos — sem segredo/query. */
test("diagnóstico registra rejeição e última rejeição é consultável", async () => {
  const state = emptyOAuthState();
  const bad = await applyOAuthAction(state, "register-client", {
    redirect_uris: ["https://exemplo.com/cb?segredo=1"],
    token_endpoint_auth_method: "none", scope: "nash:gemini",
  });
  assert.equal(bad.status, 400);
  await applyOAuthAction(state, "record-rejection", {
    etapa: "authorize-get", motivo: "invalid_request: state ausente.",
    campos: ["client_id", "redirect_uri"],
    redirect_uri: GEMINI_REDIRECT + "?code=nao-gravar",
    client_id: "nash-gemini", temChallenge: false, temState: false,
  });
  const diag = await applyOAuthAction(state, "get-diagnostics", {});
  assert.equal(diag.status, 200);
  assert.equal(diag.body.diagnosticos.length, 2);
  assert.match(diag.body.ultimaRejeicao.motivo, /state ausente/);
  assert.equal(diag.body.ultimaRejeicao.redirect.host,
    "oauth-redirect.googleusercontent.com");
  assert.ok(!JSON.stringify(diag.body).includes("nao-gravar"));
  assert.ok(!JSON.stringify(diag.body).includes("segredo=1"));
});
