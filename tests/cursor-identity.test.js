import test from "node:test";
import assert from "node:assert/strict";
import { identityForRedirect, scopeForIdentity, GUEST_IDENTITIES, CURSOR_SCOPE, CURSOR_REDIRECT, CURSOR_DESKTOP_REDIRECT } from "../src/mcp-oauth-server.js";
import { MESSAGE_RECIPIENTS } from "../src/inbox.js";
test("cursor identidade preparada", () => {
  assert.ok(GUEST_IDENTITIES.includes("cursor"));
  assert.equal(scopeForIdentity("cursor"), CURSOR_SCOPE);
  assert.ok(MESSAGE_RECIPIENTS.includes("cursor"));
});
test("só callbacks oficiais cursor", () => {
  assert.equal(identityForRedirect(CURSOR_REDIRECT), "cursor");
  assert.equal(identityForRedirect(CURSOR_DESKTOP_REDIRECT), "cursor");
  for (const uri of ["https://cursor.com/agents/mcp/oauth/callback","https://www.cursor.com/agents/mcp/oauth/callback/","http://localhost:8787/callback/","http://localhost:9999/callback","https://www.cursor.com.evil.com/agents/mcp/oauth/callback"]) assert.equal(identityForRedirect(uri), null, uri);
});
