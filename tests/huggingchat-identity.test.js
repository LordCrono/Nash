import test from "node:test";
import assert from "node:assert/strict";
import { identityForRedirect, scopeForIdentity, GUEST_IDENTITIES, HUGGINGCHAT_SCOPE } from "../src/mcp-oauth-server.js";
import { MESSAGE_RECIPIENTS } from "../src/inbox.js";

/* HuggingChat: identidade preparada, conexão NÃO provada. Sem
 * callback OAuth oficial documentado, nenhum redirect é aceito. */
test("huggingchat identidade/escopo/destinatario preparados", () => {
  assert.ok(GUEST_IDENTITIES.includes("huggingchat"));
  assert.equal(scopeForIdentity("huggingchat"), HUGGINGCHAT_SCOPE);
  assert.ok(MESSAGE_RECIPIENTS.includes("huggingchat"));
});
test("nenhum redirect huggingface inventado é aceito", () => {
  for (const uri of [
    "https://huggingface.co/chat/login/callback",
    "https://huggingface.co/oauth/callback",
    "https://hf.co/chat/callback",
  ]) assert.equal(identityForRedirect(uri), null, uri);
});
