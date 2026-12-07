/* NASH90s F4 — Contract 8: Permission Manager.
 *
 * The Permission Manager answers the only authorization questions the
 * runtime asks before executing: is this tool allowed under these
 * permissions, and does it need an explicit human confirmation on top of
 * approveExecution? It adapts two existing sources instead of duplicating
 * them: the background allowlist in src/background-permissions.js and the
 * mission gating in src/command-channel.js (classifyMissionStep,
 * CONFIRMATION_REQUIRED_TOOLS).
 *
 * Contract (PERMISSION_MANAGER_CONTRACT):
 *   normalize(permissions) -> string[] | null — sorted, deduped grant ids;
 *     null when the input is malformed (fail-closed: callers treat null
 *     as "no permissions").
 *   allowlist(permissions) -> Set<string> — tool ids the permissions unlock.
 *     Throws on malformed permissions.
 *   isToolAllowed(toolId, permissions) -> boolean
 *   requiresConfirmation(toolId) -> string | null — the confirmation flag
 *     the step must carry ("confirmed" / "approvePaidInference"), or null.
 *   classify(toolId) -> "read_only" | "mutating" | "confirmation" | "forbidden"
 */

import { assertContract } from "./contracts.js";
import { getBackgroundToolAllowlist, normalizeBackgroundPermissions } from "../background-permissions.js";
import { classifyMissionStep, CONFIRMATION_REQUIRED_TOOLS } from "../command-channel.js";

export const PERMISSION_MANAGER_CONTRACT = "nash-permission-manager";
export const PERMISSION_MANAGER_VERSION = 1;
export const PERMISSION_MANAGER_METHODS = Object.freeze(["normalize", "allowlist", "isToolAllowed", "requiresConfirmation", "classify"]);

export function assertPermissionManager(manager) {
  assertContract(manager, PERMISSION_MANAGER_METHODS, PERMISSION_MANAGER_CONTRACT);
  return true;
}

/** Manager over the existing background-permission + command-channel rules. */
export function createBackgroundPermissionManager() {
  const manager = {
    contract: PERMISSION_MANAGER_CONTRACT,
    version: PERMISSION_MANAGER_VERSION,
    normalize(permissions) {
      return normalizeBackgroundPermissions(permissions);
    },
    allowlist(permissions) {
      return getBackgroundToolAllowlist(permissions);
    },
    isToolAllowed(toolId, permissions) {
      return getBackgroundToolAllowlist(permissions).has(toolId);
    },
    requiresConfirmation(toolId) {
      return Object.prototype.hasOwnProperty.call(CONFIRMATION_REQUIRED_TOOLS, toolId)
        ? CONFIRMATION_REQUIRED_TOOLS[toolId]
        : null;
    },
    classify(toolId) {
      return classifyMissionStep(toolId);
    },
  };
  assertPermissionManager(manager);
  return manager;
}
