/* NASH90s F4 — Contract 3: Tool Registry.
 *
 * The Tool Registry is the single catalog of tools the runtime may dispatch:
 * id, name, category, endpoint, availability and whether a live executor is
 * connected. Adapts the existing catalog in src/tool-registry.js
 * (buildToolRegistry) instead of duplicating it; register() only ADDS or
 * replaces entries on top of that catalog.
 *
 * Contract (TOOL_REGISTRY_CONTRACT):
 *   register(tool) — upserts { id, name, category, availability, dispatch? }.
 *     Throws on a malformed tool id or missing name. Returns the stored tool.
 *   get(id) -> tool | null
 *   list() -> tool[] (snapshot, in registration order)
 *   isAvailable(id) -> boolean — availability === "available" only;
 *     "configured_unverified" still needs a real test before it counts.
 *   isDispatchable(id) -> boolean — dispatch === "connected".
 *   counts() -> { total, available, configuredUnverified, blocked }
 */

import { assertContract } from "./contracts.js";
import { buildToolRegistry } from "../tool-registry.js";

export const TOOL_REGISTRY_CONTRACT = "nash-tool-registry";
export const TOOL_REGISTRY_VERSION = 1;
export const TOOL_REGISTRY_METHODS = Object.freeze(["register", "get", "list", "isAvailable", "isDispatchable", "counts"]);

const TOOL_ID_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/;

export function assertToolRegistry(registry) {
  assertContract(registry, TOOL_REGISTRY_METHODS, TOOL_REGISTRY_CONTRACT);
  return true;
}

function validateTool(tool) {
  if (!tool || typeof tool !== "object" || Array.isArray(tool)) {
    throw new TypeError("Tool Registry: ferramenta inválida — esperado um objeto.");
  }
  if (typeof tool.id !== "string" || !TOOL_ID_PATTERN.test(tool.id)) {
    throw new TypeError(`Tool Registry: id de ferramenta inválido "${String(tool.id)}".`);
  }
  if (typeof tool.name !== "string" || !tool.name.trim()) {
    throw new TypeError(`Tool Registry: ferramenta "${tool.id}" exige name.`);
  }
  if (typeof tool.category !== "string" || !tool.category.trim()) {
    throw new TypeError(`Tool Registry: ferramenta "${tool.id}" exige category.`);
  }
  return tool;
}

/** Registry seeded from the existing buildToolRegistry(env) catalog. */
export function createStaticToolRegistry({ env = {}, tools = null } = {}) {
  const seed = Array.isArray(tools) ? tools : buildToolRegistry(env).tools;
  const byId = new Map();
  for (const tool of seed) {
    validateTool(tool);
    byId.set(tool.id, { ...tool });
  }
  const registry = {
    contract: TOOL_REGISTRY_CONTRACT,
    version: TOOL_REGISTRY_VERSION,
    register(tool) {
      validateTool(tool);
      const stored = {
        availability: "blocked",
        dispatch: "not_connected",
        contractVersion: 1,
        ...tool,
      };
      byId.set(stored.id, stored);
      return { ...stored };
    },
    get(id) {
      const tool = byId.get(id);
      return tool ? { ...tool } : null;
    },
    list() {
      return [...byId.values()].map(tool => ({ ...tool }));
    },
    isAvailable(id) {
      return byId.get(id)?.availability === "available";
    },
    isDispatchable(id) {
      return byId.get(id)?.dispatch === "connected";
    },
    counts() {
      const all = [...byId.values()];
      return {
        total: all.length,
        available: all.filter(tool => tool.availability === "available").length,
        configuredUnverified: all.filter(tool => tool.availability === "configured_unverified").length,
        blocked: all.filter(tool => tool.availability === "blocked").length,
      };
    },
  };
  assertToolRegistry(registry);
  return registry;
}
