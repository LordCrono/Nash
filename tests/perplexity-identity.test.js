import test from "node:test";
import assert from "node:assert/strict";
import { identityForRedirect, scopeForIdentity, GUEST_IDENTITIES, PERPLEXITY_SCOPE, PERPLEXITY_REDIRECT } from "../src/mcp-oauth-server.js";
import { MESSAGE_RECIPIENTS } from "../src/inbox.js";

/* Perplexity: identidade preparada, conexão NÃO provada. Callback
 * oficial exato do custom remote MCP connector; custom MCP é
 * Pro/Max/Enterprise (fora do R$0) — conectar exige plano que o
 * dono já tenha, nunca assinar por isto. */
test("perplexity identidade/escopo/destinatario preparados", () => {
  assert.ok(GUEST_IDENTITIES.includes("perplexity"));
  assert.equal(scopeForIdentity("perplexity"), PERPLEXITY_SCOPE);
  assert.ok(MESSAGE_RECIPIENTS.includes("perplexity"));
});
test("só o callback oficial exato vira perplexity", () => {
  assert.equal(identityForRedirect(PERPLEXITY_REDIRECT), "perplexity");
  for (const uri of [
    "https://perplexity.ai/rest/connections/oauth_callback",
    "https://www.perplexity.ai/rest/connections/oauth_callback/",
    "https://www.perplexity.ai/outro",
    "https://www.perplexity.ai.evil.com/rest/connections/oauth_callback",
    "http://www.perplexity.ai/rest/connections/oauth_callback",
    "https://enterprise.perplexity.ai/rest/connections/oauth_callback",
  ]) assert.equal(identityForRedirect(uri), null, uri);
});
