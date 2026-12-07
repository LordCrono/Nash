/* NASH90s F4 — Contract 10: Resource Manager.
 *
 * The Resource Manager answers "what can run, where, right now": it plans
 * executors from the environment and probes them when asked. Adapts the
 * existing compute planner in src/compute.js (buildComputePlan,
 * probeComputePlan) instead of duplicating it. Planning is pure (no
 * network); probing performs the authenticated health checks and is the
 * only method that touches the network.
 *
 * Contract (RESOURCE_MANAGER_CONTRACT):
 *   plan() -> compute plan (pure; same shape as buildComputePlan)
 *   probe() -> Promise<compute plan> (health-checked; same shape as
 *     probeComputePlan, with mode "dispatch_enabled" when something can run)
 *   selectExecutor(kind, plan?) -> executor | null — first executor with
 *     canExecuteNow true, preferring the given kind ("image-generation",
 *     "managed-inference", "ephemeral-gpu", ...); null when none can run.
 *   failoverReady(plan?) -> boolean — true when two independent GPU
 *     executors are healthy (plan.failoverReady).
 */

import { assertContract } from "./contracts.js";
import { buildComputePlan, probeComputePlan } from "../compute.js";

export const RESOURCE_MANAGER_CONTRACT = "nash-resource-manager";
export const RESOURCE_MANAGER_VERSION = 1;
export const RESOURCE_MANAGER_METHODS = Object.freeze(["plan", "probe", "selectExecutor", "failoverReady"]);

export function assertResourceManager(manager) {
  assertContract(manager, RESOURCE_MANAGER_METHODS, RESOURCE_MANAGER_CONTRACT);
  return true;
}

/** Manager over the existing compute planner in src/compute.js. */
export function createComputeResourceManager({ env = {} } = {}) {
  const manager = {
    contract: RESOURCE_MANAGER_CONTRACT,
    version: RESOURCE_MANAGER_VERSION,
    plan() {
      return buildComputePlan(env);
    },
    async probe() {
      return probeComputePlan(env);
    },
    selectExecutor(kind, plan = buildComputePlan(env)) {
      const executors = Array.isArray(plan?.executors) ? plan.executors : [];
      const runnable = executors.filter(item => item.canExecuteNow);
      if (typeof kind === "string" && kind) {
        return runnable.find(item => item.kind === kind) || null;
      }
      return runnable[0] || null;
    },
    failoverReady(plan = buildComputePlan(env)) {
      return plan?.failoverReady === true;
    },
  };
  assertResourceManager(manager);
  return manager;
}
