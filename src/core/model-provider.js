/* NASH90s F4 — Contract 2: Model Provider.
 *
 * A Model Provider turns a chat transcript into model text. It is the only
 * place that talks to a concrete inference API. Adapts the existing router
 * in src/inference.js (callExternalProvider) instead of duplicating it.
 *
 * Contract (MODEL_PROVIDER_CONTRACT):
 *   id: string — stable provider id, e.g. "openrouter", "gemini".
 *   isConfigured(): boolean — true when the provider has what it needs
 *     (API key present) to answer; false means "not configured", never an
 *     exception.
 *   complete({ messages, systemPrompt, options }) -> Promise<
 *     { text, model, sources? } | { error, status } >
 *     messages: [{ role: "user"|"assistant"|"system", content: string }]
 *     Returns { error, status } (never throws) when the provider cannot
 *     answer, mirroring callExternalProvider's existing shape.
 */

import { assertContract } from "./contracts.js";
import { callExternalProvider, PROVIDER_CONFIG } from "../inference.js";

export const MODEL_PROVIDER_CONTRACT = "nash-model-provider";
export const MODEL_PROVIDER_VERSION = 1;
export const MODEL_PROVIDER_METHODS = Object.freeze(["isConfigured", "complete"]);

export function assertModelProvider(provider) {
  assertContract(provider, MODEL_PROVIDER_METHODS, MODEL_PROVIDER_CONTRACT);
  if (typeof provider.id !== "string" || !provider.id.trim()) {
    throw new TypeError(`${MODEL_PROVIDER_CONTRACT}: id inválido — esperado uma string não vazia.`);
  }
  return true;
}

/** Adapter over the existing multi-provider router in src/inference.js. */
export function createExternalModelProvider({ provider = "openrouter", env = {}, call = callExternalProvider } = {}) {
  const config = PROVIDER_CONFIG[provider];
  if (!config) throw new TypeError(`Model Provider: provedor desconhecido "${provider}".`);
  const modelProvider = {
    id: provider,
    contract: MODEL_PROVIDER_CONTRACT,
    version: MODEL_PROVIDER_VERSION,
    isConfigured() {
      return typeof env[config.key] === "string" && env[config.key].trim().length > 0;
    },
    async complete({ messages = [], systemPrompt = "", options = {} } = {}) {
      if (!Array.isArray(messages) || messages.some(item => !item || typeof item.content !== "string")) {
        return { error: "Mensagens inválidas para o provedor de modelo.", status: 400 };
      }
      const result = await call(provider, messages, env, systemPrompt, options);
      if (result.error) return { error: result.error, status: result.status || 502 };
      return { text: result.answer, model: result.model, ...(result.sources ? { sources: result.sources } : {}) };
    },
  };
  assertModelProvider(modelProvider);
  return modelProvider;
}

/** Deterministic provider that always answers the same text. Useful as a
 *  free local fallback and as the replaceability double in tests. */
export function createFixedModelProvider({ id = "fixed", text = "", model = "fixed-1" } = {}) {
  const modelProvider = {
    id,
    contract: MODEL_PROVIDER_CONTRACT,
    version: MODEL_PROVIDER_VERSION,
    isConfigured() {
      return true;
    },
    async complete() {
      return { text, model };
    },
  };
  assertModelProvider(modelProvider);
  return modelProvider;
}
