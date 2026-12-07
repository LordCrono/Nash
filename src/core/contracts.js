/* NASH90s F4 — Universal Core: shared contract helpers.
 *
 * Every Universal Core contract is a plain object with a fixed set of
 * methods. A provider is replaceable when it satisfies the same contract:
 * the container never depends on a concrete class, only on these methods.
 * This module is the only shared dependency of the ten contract modules.
 */

export const CORE_CONTRACT_VERSION = 1;

/** Throws a TypeError naming every missing method; returns true otherwise. */
export function assertContract(provider, methods, contractName) {
  if (!provider || (typeof provider !== "object" && typeof provider !== "function")) {
    throw new TypeError(`${contractName}: provider inválido — esperado um objeto com métodos.`);
  }
  const missing = methods.filter(method => typeof provider[method] !== "function");
  if (missing.length) {
    throw new TypeError(`${contractName}: métodos ausentes: ${missing.join(", ")}.`);
  }
  return true;
}

/** Non-throwing version of assertContract. */
export function satisfiesContract(provider, methods) {
  try {
    return assertContract(provider, methods, "contract") === true;
  } catch {
    return false;
  }
}
