import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const request = (authorization, body = {}) => new Request(
  "https://nash.example/api/internal/evolution/propose",
  {
    method: "POST",
    headers: {
      ...(authorization ? { authorization } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  },
);

test("internal evolution endpoint requires a GitHub OIDC bearer identity", async () => {
  const response = await worker.fetch(request("", {
    goal: "Melhorar interface",
    files: [{ path: "README.md", content: "# NASH" }],
  }), { AI: { async run() { throw new Error("must not run"); } } });
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /GitHub Actions ausente/);
});

test("internal evolution endpoint rejects an untrusted OIDC token before Workers AI", async () => {
  const response = await worker.fetch(request("Bearer malformed.jwt.token", {
    goal: "Melhorar interface",
    files: [{ path: "README.md", content: "# NASH" }],
  }), { AI: { async run() { throw new Error("must not run"); } } });
  assert.equal(response.status, 403);
});
