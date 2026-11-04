import test from "node:test";
import assert from "node:assert/strict";
import { verifyMcpAccessToken, mcpResourceMetadata } from "../src/mcp-auth.js";

const encoder = new TextEncoder();
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function encode(value) { return b64url(encoder.encode(JSON.stringify(value))); }

test("Auth0 JWT verifier accepts valid RS256 token with issuer, audience, expiry and read scope", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "test-key";
  jwk.use = "sig";
  jwk.alg = "RS256";
  const issuer = "https://nash-test.us.auth0.com/";
  const audience = "https://nash-preview.example.workers.dev";
  const header = encode({ alg: "RS256", typ: "JWT", kid: "test-key" });
  const payload = encode({ iss: issuer, aud: audience, scope: "nash:read", exp: Math.floor(Date.now() / 1000) + 300 });
  const signingInput = header + "." + payload;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, encoder.encode(signingInput));
  const token = signingInput + "." + b64url(new Uint8Array(signature));
  const env = { NASH_OAUTH_ISSUER: issuer, NASH_MCP_PUBLIC_URL: audience, NASH_MCP_AUDIENCE: audience };
  const fetcher = async url => {
    assert.equal(String(url), issuer + ".well-known/jwks.json");
    return Response.json({ keys: [jwk] });
  };
  assert.equal(await verifyMcpAccessToken(token, env, fetcher), true);
  assert.equal(await verifyMcpAccessToken(token, env, fetcher, "nash:write"), false);

  const writePayload = encode({ iss: issuer, aud: audience, scope: "nash:write", exp: Math.floor(Date.now() / 1000) + 300 });
  const writeInput = header + "." + writePayload;
  const writeSignature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, encoder.encode(writeInput));
  const writeToken = writeInput + "." + b64url(new Uint8Array(writeSignature));
  assert.equal(await verifyMcpAccessToken(writeToken, env, fetcher, "nash:write"), true);
  assert.equal(await verifyMcpAccessToken(writeToken, env, fetcher, "nash:read"), false);
});

test("Auth0 JWT verifier rejects wrong audience, issuer, expired token and missing scope", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "test-key", use: "sig", alg: "RS256" });
  const issuer = "https://nash-test.us.auth0.com/";
  const audience = "https://nash-preview.example.workers.dev";
  const env = { NASH_OAUTH_ISSUER: issuer, NASH_MCP_PUBLIC_URL: audience, NASH_MCP_AUDIENCE: audience };
  const fetcher = async () => Response.json({ keys: [jwk] });
  async function issue(claims) {
    const input = encode({ alg: "RS256", typ: "JWT", kid: "test-key" }) + "." + encode(claims);
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, encoder.encode(input));
    return input + "." + b64url(new Uint8Array(signature));
  }
  const base = { iss: issuer, aud: audience, scope: "nash:read", exp: Math.floor(Date.now() / 1000) + 300 };
  assert.equal(await verifyMcpAccessToken(await issue({ ...base, aud: "https://wrong.example" }), env, fetcher), false);
  assert.equal(await verifyMcpAccessToken(await issue({ ...base, iss: "https://wrong.example/" }), env, fetcher), false);
  assert.equal(await verifyMcpAccessToken(await issue({ ...base, exp: 1 }), env, fetcher), false);
  assert.equal(await verifyMcpAccessToken(await issue({ ...base, scope: "profile" }), env, fetcher), false);
});

test("protected resource metadata rejects an audience that differs from the canonical resource", () => {
  assert.equal(mcpResourceMetadata({
    NASH_MCP_PUBLIC_URL: "https://nash.example",
    NASH_MCP_AUDIENCE: "https://other.example",
    NASH_OAUTH_ISSUER: "https://tenant.auth0.com/",
  }), null);
});

test("protected resource metadata requires HTTPS issuer and resource", () => {
  assert.equal(mcpResourceMetadata({ NASH_MCP_PUBLIC_URL: "http://nash.example", NASH_MCP_AUDIENCE: "http://nash.example", NASH_OAUTH_ISSUER: "https://tenant.auth0.com/" }), null);
  assert.deepEqual(mcpResourceMetadata({
    NASH_MCP_PUBLIC_URL: "https://nash.example",
    NASH_MCP_AUDIENCE: "https://nash.example",
    NASH_OAUTH_ISSUER: "https://tenant.auth0.com/",
  }), {
    resource: "https://nash.example",
    authorization_servers: ["https://tenant.auth0.com/"],
    scopes_supported: ["nash:read", "nash:write"],
    resource_documentation: "https://nash.example/",
  });
});
