import test from "node:test";
import assert from "node:assert/strict";
import { identityForRedirect, scopeForIdentity, GUEST_IDENTITIES, ANTIGRAVITY_SCOPE, ANTIGRAVITY_REDIRECT, ANTIGRAVITY_REMOTE_REDIRECT } from "../src/mcp-oauth-server.js";
import { MESSAGE_RECIPIENTS } from "../src/inbox.js";
test("antigravity identidade preparada", () => {
  assert.ok(GUEST_IDENTITIES.includes("antigravity"));
  assert.equal(scopeForIdentity("antigravity"), ANTIGRAVITY_SCOPE);
  assert.ok(MESSAGE_RECIPIENTS.includes("antigravity"));
});
test("so callbacks oficiais antigravity", () => {
  assert.equal(identityForRedirect(ANTIGRAVITY_REDIRECT), "antigravity");
  assert.equal(identityForRedirect(ANTIGRAVITY_REMOTE_REDIRECT), "antigravity");
  for (const uri of ["https://antigravity.google/oauth-callback/","https://www.antigravity.google/oauth-callback","http://antigravity.google/oauth-callback","https://antigravity.google.com/oauth-callback/","https://antigravity.google.evil.com/oauth-callback"]) assert.equal(identityForRedirect(uri), null, uri);
});
