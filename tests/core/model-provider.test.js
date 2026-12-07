import test from "node:test";
import assert from "node:assert/strict";
import {
  createExternalModelProvider, createFixedModelProvider,
  assertModelProvider, MODEL_PROVIDER_CONTRACT,
} from "../../src/core/model-provider.js";

test("model-provider: fixed provider answers its canned text and is configured", async () => {
  const provider = createFixedModelProvider({ id: "fixed", text: "olá", model: "fixed-1" });
  assert.equal(provider.contract, MODEL_PROVIDER_CONTRACT);
  assert.equal(provider.isConfigured(), true);
  const result = await provider.complete({ messages: [{ role: "user", content: "oi" }] });
  assert.deepEqual(result, { text: "olá", model: "fixed-1" });
});

test("model-provider: external provider adapts callExternalProvider's shape", async () => {
  const call = async (providerName, messages, env, systemPrompt) => {
    assert.equal(providerName, "gemini");
    assert.equal(systemPrompt, "sys");
    assert.deepEqual(messages, [{ role: "user", content: "oi" }]);
    return { answer: "resposta", model: "gemini-3.8-flash", sources: [{ url: "https://x", title: "X" }] };
  };
  const provider = createExternalModelProvider({ provider: "gemini", env: { GEMINI_API_KEY: "k" }, call });
  assert.equal(provider.isConfigured(), true);
  const result = await provider.complete({ messages: [{ role: "user", content: "oi" }], systemPrompt: "sys" });
  assert.deepEqual(result, { text: "resposta", model: "gemini-3.8-flash", sources: [{ url: "https://x", title: "X" }] });
});

test("model-provider: external provider reports unconfigured without a key", () => {
  const provider = createExternalModelProvider({ provider: "openrouter", env: {} });
  assert.equal(provider.isConfigured(), false);
});

test("model-provider: provider error is returned, never thrown", async () => {
  const call = async () => ({ error: "chave inválida", status: 401 });
  const provider = createExternalModelProvider({ provider: "groq", env: { GROQ_API_KEY: "k" }, call });
  assert.deepEqual(await provider.complete({ messages: [{ role: "user", content: "oi" }] }), { error: "chave inválida", status: 401 });
});

test("model-provider: invalid messages are rejected with 400", async () => {
  let called = false;
  const call = async () => { called = true; return { answer: "x", model: "m" }; };
  const provider = createExternalModelProvider({ provider: "groq", env: { GROQ_API_KEY: "k" }, call });
  const result = await provider.complete({ messages: [{ role: "user", content: 42 }] });
  assert.equal(result.status, 400);
  assert.equal(called, false);
});

test("model-provider: unknown provider name throws at creation", () => {
  assert.throws(() => createExternalModelProvider({ provider: "nope" }), /provedor desconhecido/);
});

test("model-provider: replaceability — a stub satisfies the contract and swaps in", async () => {
  const stub = { id: "stub", isConfigured: () => true, complete: async () => ({ text: "stub", model: "stub-1" }) };
  assert.equal(assertModelProvider(stub), true);
  const fixed = createFixedModelProvider({ text: "a" });
  const swapped = createFixedModelProvider({ text: "b" });
  assert.equal((await fixed.complete({})).text, "a");
  assert.equal((await swapped.complete({})).text, "b");
  assert.throws(() => assertModelProvider({ id: "bad", isConfigured: () => true }), /métodos ausentes: complete/);
});
