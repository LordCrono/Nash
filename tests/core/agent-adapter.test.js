import test from "node:test";
import assert from "node:assert/strict";
import {
  createModelAgentAdapter, createNashAgentAdapter, assertAgentAdapter,
  AGENT_ADAPTER_CONTRACT,
} from "../../src/core/agent-adapter.js";
import { createFixedModelProvider } from "../../src/core/model-provider.js";

test("agent-adapter: generate delegates to the injected model provider", async () => {
  const model = createFixedModelProvider({ text: "salve", model: "fixed-1" });
  const adapter = createModelAgentAdapter({ id: "test", persona: "Teste", systemPrompt: "sys", modelProvider: model });
  assert.equal(adapter.contract, AGENT_ADAPTER_CONTRACT);
  assert.equal(adapter.persona, "Teste");
  const result = await adapter.generate({ messages: [{ role: "user", content: "oi" }] });
  assert.deepEqual(result, { text: "salve", model: "fixed-1" });
});

test("agent-adapter: generate forwards a per-call system prompt override", async () => {
  let seenPrompt = null;
  const model = {
    id: "spy", isConfigured: () => true,
    complete: async ({ systemPrompt }) => { seenPrompt = systemPrompt; return { text: "ok", model: "spy-1" }; },
  };
  const adapter = createModelAgentAdapter({ id: "test", persona: "Teste", systemPrompt: "default", modelProvider: model });
  await adapter.generate({ messages: [], systemPrompt: "override" });
  assert.equal(seenPrompt, "override");
  await adapter.generate({ messages: [] });
  assert.equal(seenPrompt, "default");
});

test("agent-adapter: model errors surface as { error, status }", async () => {
  const model = { id: "bad", isConfigured: () => false, complete: async () => ({ error: "sem chave", status: 503 }) };
  const adapter = createModelAgentAdapter({ id: "test", persona: "Teste", modelProvider: model });
  assert.deepEqual(await adapter.generate({ messages: [] }), { error: "sem chave", status: 503 });
});

test("agent-adapter: Nash adapter uses the trapper persona prompt", async () => {
  let seenPrompt = null;
  const model = {
    id: "spy", isConfigured: () => true,
    complete: async ({ systemPrompt }) => { seenPrompt = systemPrompt; return { text: "ok", model: "spy-1" }; },
  };
  const adapter = createNashAgentAdapter({ modelProvider: model });
  assert.equal(adapter.id, "nash");
  assert.equal(adapter.persona, "NASH");
  await adapter.generate({ messages: [{ role: "user", content: "oi" }] });
  assert.match(seenPrompt, /Nike Nash/);
});

test("agent-adapter: creation requires a valid model provider", () => {
  assert.throws(() => createModelAgentAdapter({ id: "x", persona: "X", modelProvider: { id: "bad" } }), /métodos ausentes/);
  assert.throws(() => createModelAgentAdapter({ id: "x", persona: "X" }), /provider inválido/);
  assert.throws(() => createModelAgentAdapter({ id: "", persona: "X", modelProvider: createFixedModelProvider({}) }), /id inválido/);
});

test("agent-adapter: replaceability — swapping the model provider swaps the reply", async () => {
  const first = createModelAgentAdapter({ id: "a", persona: "A", modelProvider: createFixedModelProvider({ text: "um" }) });
  const second = createModelAgentAdapter({ id: "a", persona: "A", modelProvider: createFixedModelProvider({ text: "dois" }) });
  assert.equal((await first.generate({ messages: [] })).text, "um");
  assert.equal((await second.generate({ messages: [] })).text, "dois");
  assert.throws(() => assertAgentAdapter({ id: "x", persona: "X" }), /métodos ausentes: generate/);
});
