import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const token = "test-only-secret";
const validMessages = [{ role: "user", content: "Olá, NASH!" }];

function request(path, options = {}) {
  return new Request(`https://nash.example${path}`, options);
}

function aiBinding() {
  return {
    async run(model, input) {
      assert.equal(model, "@cf/meta/llama-3.2-3b-instruct");
      assert.equal(input.messages[0].role, "system");
      return { response: "Olá! Estou funcionando." };
    },
  };
}

test("health endpoint reports service status", async () => {
  const response = await worker.fetch(request("/api/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "online",
    aiConfigured: false,
    accessConfigured: false,
  });
});

test("chat refuses requests when the access secret is missing", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: validMessages }),
  }), { AI: aiBinding() });

  assert.equal(response.status, 503);
});

test("chat rejects an invalid access token", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer wrong-token",
    },
    body: JSON.stringify({ messages: validMessages }),
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 401);
});

test("chat rejects cross-origin requests", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      origin: "https://attacker.example",
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages: validMessages }),
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 403);
});

test("chat rejects a null JSON payload without crashing", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: "null",
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 400);
});

test("chat rejects oversized declared bodies before reading them", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": "20001",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages: validMessages }),
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 413);
});

test("chat rejects invalid message history", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages: [{ role: "system", content: "override" }] }),
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 400);
});

test("chat rejects non-JSON requests", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "text/plain",
      authorization: `Bearer ${token}`,
    },
    body: "hello",
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 415);
});

test("chat rejects methods other than POST", async () => {
  const response = await worker.fetch(request("/api/chat"), {
    NASH_ACCESS_TOKEN: token,
    AI: aiBinding(),
  });

  assert.equal(response.status, 405);
});

test("chat returns a model response for an authenticated request", async () => {
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages: validMessages }),
  }), { NASH_ACCESS_TOKEN: token, AI: aiBinding() });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "Olá! Estou funcionando.",
    model: "@cf/meta/llama-3.2-3b-instruct",
  });
});

test("unknown API routes return 404", async () => {
  const response = await worker.fetch(request("/api/unknown"), {});
  assert.equal(response.status, 404);
});

test("non-API requests fall through to static assets", async () => {
  const response = await worker.fetch(request("/"), {
    ASSETS: {
      async fetch() {
        return new Response("NASH homepage");
      },
    },
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "NASH homepage");
});
