import test from "node:test";
import assert from "node:assert/strict";
import { verifyGitHubActionsToken } from "../src/github-oidc.js";

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function signedToken(claimOverrides = {}) {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "nash-test-key";
  const now = Math.floor(Date.now() / 1000);
  const ref = claimOverrides.ref || "refs/heads/feat/nash-multi-model-council";
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "nash-evolution",
    repository: "LordCrono/Nash",
    repository_id: "1444960242",
    event_name: "workflow_dispatch",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@" + ref,
    ref,
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    ...claimOverrides,
  };
  const input = encode({ alg: "RS256", kid: jwk.kid, typ: "JWT" }) + "." + encode(claims);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input),
  );
  return { token: input + "." + Buffer.from(signature).toString("base64url"), jwk };
}

test("GitHub OIDC rejects missing, malformed and wrong-audience tokens before network access", async () => {
  assert.equal((await verifyGitHubActionsToken("")).valid, false);
  assert.equal((await verifyGitHubActionsToken("not-a-jwt")).valid, false);
  const payload = encode({
    iss: "https://token.actions.githubusercontent.com",
    aud: "another-service",
    repository: "LordCrono/Nash",
    repository_id: "1444960242",
    event_name: "workflow_dispatch",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/feat/nash-multi-model-council",
    ref: "refs/heads/feat/nash-multi-model-council",
    exp: Math.floor(Date.now() / 1000) + 300,
  });
  const token = encode({ alg: "RS256", kid: "unused" }) + "." + payload + ".signature";
  assert.equal((await verifyGitHubActionsToken(token)).valid, false);
});

test("GitHub OIDC accepts a signed manual dispatch from the authorized development branch", async t => {
  const { token, jwk } = await signedToken();
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(String(url), "https://token.actions.githubusercontent.com/.well-known/jwks");
    return Response.json({ keys: [jwk] });
  });
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, true);
  assert.equal(result.claims.repository, "LordCrono/Nash");
  assert.equal(result.claims.ref, "refs/heads/feat/nash-multi-model-council");
  assert.equal(result.claims.eventName, "workflow_dispatch");
});

test("GitHub OIDC accepts a manual dispatch from main when the workflow file is on main", async t => {
  const { token, jwk } = await signedToken({
    event_name: "workflow_dispatch",
    ref: "refs/heads/main",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/main",
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ keys: [jwk] }));
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, true);
  assert.equal(result.claims.ref, "refs/heads/main");
  assert.equal(result.claims.workflowRef, "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/main");
  assert.equal(result.claims.eventName, "workflow_dispatch");
});

test("GitHub OIDC accepts manual dispatch from the supervised fix branch", async t => {
  const ref = "refs/heads/fix/nash-evolver-json-fallback-and-oidc-triggers";
  const { token, jwk } = await signedToken({ ref });
  t.mock.method(globalThis, "fetch", async () => Response.json({ keys: [jwk] }));
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, true);
  assert.equal(result.claims.ref, ref);
  assert.equal(result.claims.workflowRef, "LordCrono/Nash/.github/workflows/nash-evolve.yml@" + ref);
  assert.equal(result.claims.eventName, "workflow_dispatch");
});

test("GitHub OIDC still rejects automatic pushes from the supervised fix branch", async () => {
  const ref = "refs/heads/fix/nash-evolver-json-fallback-and-oidc-triggers";
  const { token } = await signedToken({ event_name: "push", ref });
  assert.equal((await verifyGitHubActionsToken(token)).valid, false);
});

test("GitHub OIDC accepts automatic mission pushes only from main", async t => {
  const { token, jwk } = await signedToken({
    event_name: "push",
    ref: "refs/heads/main",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/main",
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ keys: [jwk] }));
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, true);
  assert.equal(result.claims.ref, "refs/heads/main");
  assert.equal(result.claims.eventName, "push");
});

test("GitHub OIDC rejects automatic pushes from development or untrusted branches before network access", async () => {
  const { token } = await signedToken({ event_name: "push" });
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, false);
});

test("GitHub OIDC rejects expired tokens and tokens from other refs", async () => {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "nash-evolution",
    repository: "LordCrono/Nash",
    repository_id: "1444960242",
    event_name: "workflow_dispatch",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/untrusted",
    ref: "refs/heads/untrusted",
    exp: now - 10,
  };
  const token = encode({ alg: "RS256", kid: "unused" }) + "." + encode(claims) + ".signature";
  assert.equal((await verifyGitHubActionsToken(token)).valid, false);
});

test("GitHub OIDC rejects a main push with a workflow_ref from another branch", async () => {
  const { token } = await signedToken({
    event_name: "push",
    ref: "refs/heads/main",
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@refs/heads/feat/nash-multi-model-council",
  });
  assert.equal((await verifyGitHubActionsToken(token)).valid, false);
});


test("GitHub OIDC accepts only the dedicated smoke workflow on its exact test branch", async t => {
  const ref = "refs/heads/test/nash-evolver-oidc-smoke";
  const { token, jwk } = await signedToken({
    event_name: "push",
    ref,
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve-smoke.yml@" + ref,
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ keys: [jwk] }));
  const result = await verifyGitHubActionsToken(token);
  assert.equal(result.valid, true);
  assert.equal(result.claims.ref, ref);
  assert.equal(result.claims.workflowRef, "LordCrono/Nash/.github/workflows/nash-evolve-smoke.yml@" + ref);
});

test("GitHub OIDC rejects the smoke branch when the workflow path or event differs", async () => {
  const ref = "refs/heads/test/nash-evolver-oidc-smoke";
  const { token } = await signedToken({
    event_name: "push",
    ref,
    workflow_ref: "LordCrono/Nash/.github/workflows/nash-evolve.yml@" + ref,
  });
  assert.equal((await verifyGitHubActionsToken(token)).valid, false);
});
