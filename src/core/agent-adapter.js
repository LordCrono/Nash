/* NASH90s F4 — Contract 1: Agent Adapter.
 *
 * An Agent Adapter is a persona + a Model Provider: it turns a conversation
 * into the agent's reply. The adapter owns NO model connection itself — it
 * delegates every completion to the injected Model Provider (contract 2),
 * so swapping the model never touches the persona. The default Nash adapter
 * reuses the existing persona prompt in src/personality.js.
 *
 * Contract (AGENT_ADAPTER_CONTRACT):
 *   id: string — stable adapter id, e.g. "nash".
 *   persona: string — short persona name shown as the message author.
 *   generate({ messages, systemPrompt, options }) -> Promise<
 *     { text, model?, sources? } | { error, status } >
 *     systemPrompt defaults to the adapter's own prompt when omitted.
 */

import { assertContract } from "./contracts.js";
import { assertModelProvider } from "./model-provider.js";
import { NASH_PERSONALITY_PROMPT } from "../personality.js";

export const AGENT_ADAPTER_CONTRACT = "nash-agent-adapter";
export const AGENT_ADAPTER_VERSION = 1;
export const AGENT_ADAPTER_METHODS = Object.freeze(["generate"]);

export function assertAgentAdapter(adapter) {
  assertContract(adapter, AGENT_ADAPTER_METHODS, AGENT_ADAPTER_CONTRACT);
  if (typeof adapter.id !== "string" || !adapter.id.trim()) {
    throw new TypeError(`${AGENT_ADAPTER_CONTRACT}: id inválido — esperado uma string não vazia.`);
  }
  if (typeof adapter.persona !== "string" || !adapter.persona.trim()) {
    throw new TypeError(`${AGENT_ADAPTER_CONTRACT}: persona inválida — esperado uma string não vazia.`);
  }
  return true;
}

/** Generic adapter: persona prompt + any Model Provider. */
export function createModelAgentAdapter({ id, persona, systemPrompt = "", modelProvider } = {}) {
  assertModelProvider(modelProvider);
  if (typeof id !== "string" || !id.trim()) throw new TypeError("Agent Adapter: id inválido.");
  if (typeof persona !== "string" || !persona.trim()) throw new TypeError("Agent Adapter: persona inválida.");
  if (typeof systemPrompt !== "string") throw new TypeError("Agent Adapter: systemPrompt inválido.");
  const adapter = {
    id,
    persona,
    contract: AGENT_ADAPTER_CONTRACT,
    version: AGENT_ADAPTER_VERSION,
    systemPrompt,
    async generate({ messages = [], systemPrompt: overridePrompt, options = {} } = {}) {
      const result = await modelProvider.complete({
        messages,
        systemPrompt: typeof overridePrompt === "string" ? overridePrompt : systemPrompt,
        options,
      });
      if (result.error) return { error: result.error, status: result.status || 502 };
      return { text: result.text, model: result.model, ...(result.sources ? { sources: result.sources } : {}) };
    },
  };
  assertAgentAdapter(adapter);
  return adapter;
}

/** The NASH adapter: trapper persona prompt + injected Model Provider. */
export function createNashAgentAdapter({ modelProvider, persona = "NASH" } = {}) {
  return createModelAgentAdapter({
    id: "nash",
    persona,
    systemPrompt: NASH_PERSONALITY_PROMPT,
    modelProvider,
  });
}
