/* NASH90s F4 — Universal Core: container.
 *
 * One place that wires the ten contracts together with their default
 * providers. Every provider is replaceable: pass an override for any slot
 * and the container validates it against the same contract before use.
 * Mounted in src/index.js (getCoreContainer, warmed up per request;
 * call sites rewired in 13555f4 with fail-open fallback).
 *
 * Slots: agentAdapter, modelProvider, toolRegistry, memoryProvider,
 * storageProvider, executionRuntime, taskScheduler, permissionManager,
 * observability, resourceManager.
 */

import { assertContract } from "./contracts.js";
import { AGENT_ADAPTER_METHODS, createNashAgentAdapter } from "./agent-adapter.js";
import { MODEL_PROVIDER_METHODS, createExternalModelProvider } from "./model-provider.js";
import { TOOL_REGISTRY_METHODS, createStaticToolRegistry } from "./tool-registry.js";
import { MEMORY_PROVIDER_METHODS, createDurableObjectMemoryProvider, createInMemoryMemoryProvider } from "./memory-provider.js";
import { STORAGE_PROVIDER_METHODS, createInMemoryStorageProvider, createR2StorageProvider } from "./storage-provider.js";
import { EXECUTION_RUNTIME_METHODS, createToolRuntimeExecutor } from "./execution-runtime.js";
import { TASK_SCHEDULER_METHODS, createDurableObjectTaskScheduler, createInMemoryTaskScheduler } from "./task-scheduler.js";
import { PERMISSION_MANAGER_METHODS, createBackgroundPermissionManager } from "./permission-manager.js";
import { OBSERVABILITY_METHODS, createDurableObjectObservability, createInMemoryObservability } from "./observability.js";
import { RESOURCE_MANAGER_METHODS, createComputeResourceManager } from "./resource-manager.js";
import { createCoreMissionService } from "./mission-envelope.js";
import { createCoreRouter } from "./router.js";
import { createCoreMissionRunner } from "./autonomy.js";
import { createCoreAgentSupervisor } from "./agents.js";
import { createCoreContinuity } from "./continuity.js";
import { createCoreMultiverse } from "./multiverse.js";
import { createCoreEvolution } from "./evolution.js";
import { createCoreIndependence } from "./independence.js";
import { createCoreSingularity } from "./singularity.js";
import { buildNashPlan } from "../core.js";
import { probeComputePlan } from "../compute.js";

export const CORE_CONTAINER_VERSION = 1;

const SLOTS = Object.freeze({
  agentAdapter: AGENT_ADAPTER_METHODS,
  modelProvider: MODEL_PROVIDER_METHODS,
  toolRegistry: TOOL_REGISTRY_METHODS,
  memoryProvider: MEMORY_PROVIDER_METHODS,
  storageProvider: STORAGE_PROVIDER_METHODS,
  executionRuntime: EXECUTION_RUNTIME_METHODS,
  taskScheduler: TASK_SCHEDULER_METHODS,
  permissionManager: PERMISSION_MANAGER_METHODS,
  observability: OBSERVABILITY_METHODS,
  resourceManager: RESOURCE_MANAGER_METHODS,
});

export const CORE_SLOT_NAMES = Object.freeze(Object.keys(SLOTS));
const CONTAINER_ENV = new WeakMap();

/** Builds the container. `overrides` may replace any slot; each override
 *  is validated against its contract. `env` feeds the default providers. */
export function createCoreContainer({ env = {}, overrides = {} } = {}) {
  const modelProvider = overrides.modelProvider ?? createExternalModelProvider({ env });
  const container = {
    version: CORE_CONTAINER_VERSION,
    modelProvider,
    agentAdapter: overrides.agentAdapter ?? createNashAgentAdapter({ modelProvider }),
    toolRegistry: overrides.toolRegistry ?? createStaticToolRegistry({ env }),
    memoryProvider: overrides.memoryProvider ??
      (env.NASH_MEMORY && typeof env.NASH_MEMORY.idFromName === "function" &&
        typeof env.NASH_MEMORY.get === "function"
        ? createDurableObjectMemoryProvider({ memoryBinding: env.NASH_MEMORY })
        : createInMemoryMemoryProvider()),
    storageProvider: overrides.storageProvider ??
      (env.NASH_R2 ? createR2StorageProvider(env.NASH_R2) : createInMemoryStorageProvider()),
    executionRuntime: overrides.executionRuntime ??
      createToolRuntimeExecutor({ env, buildNashPlan, probeComputePlan }),
    taskScheduler: overrides.taskScheduler ??
      (env.NASH_MEMORY && typeof env.NASH_MEMORY.idFromName === "function" &&
        typeof env.NASH_MEMORY.get === "function"
        ? createDurableObjectTaskScheduler({ memoryBinding: env.NASH_MEMORY })
        : createInMemoryTaskScheduler()),
    permissionManager: overrides.permissionManager ?? createBackgroundPermissionManager(),
    observability: overrides.observability ??
      (env.NASH_MEMORY && typeof env.NASH_MEMORY.idFromName === "function" &&
        typeof env.NASH_MEMORY.get === "function"
        ? createDurableObjectObservability({ memoryBinding: env.NASH_MEMORY })
        : createInMemoryObservability()),
    resourceManager: overrides.resourceManager ?? createComputeResourceManager({ env }),
  };
  for (const [slot, methods] of Object.entries(SLOTS)) {
    assertContract(container[slot], methods, `core:${slot}`);
  }
  container.router = createCoreRouter({
    env,
    toolRegistry: container.toolRegistry,
    permissionManager: container.permissionManager,
    resourceManager: container.resourceManager,
    observability: container.observability,
  });
  container.missions = createCoreMissionService({
    taskScheduler: container.taskScheduler,
    memoryProvider: container.memoryProvider,
    toolRegistry: container.toolRegistry,
    permissionManager: container.permissionManager,
    observability: container.observability,
  });
  container.autonomy = createCoreMissionRunner({
    missions: container.missions,
    executionRuntime: container.executionRuntime,
    router: container.router,
    observability: container.observability,
  });
  container.agents = createCoreAgentSupervisor({
    missions: container.missions,
    autonomy: container.autonomy,
    toolRegistry: container.toolRegistry,
    observability: container.observability,
  });
  container.continuity = createCoreContinuity({
    memoryProvider: container.memoryProvider,
    missions: container.missions,
  });
  container.multiverse = createCoreMultiverse({ missions: container.missions });
  container.evolution = createCoreEvolution({
    memoryProvider: container.memoryProvider,
    observability: container.observability,
  });
  container.independence = createCoreIndependence({
    env,
    router: container.router,
    resourceManager: container.resourceManager,
  });
  container.singularity = createCoreSingularity({
    missions: container.missions,
    agents: container.agents,
    evolution: container.evolution,
    independence: container.independence,
    continuity: container.continuity,
  });
  CONTAINER_ENV.set(container, env);
  return Object.freeze(container);
}

/** Returns a new frozen container with one slot replaced (validated).
 *  The original container is untouched. */
export function replaceCoreProvider(container, slot, provider) {
  if (!Object.prototype.hasOwnProperty.call(SLOTS, slot)) {
    throw new TypeError(`Core container: slot desconhecido "${slot}".`);
  }
  assertContract(provider, SLOTS[slot], `core:${slot}`);
  const next = { ...container, [slot]: provider };
  next.router = createCoreRouter({
    env: CONTAINER_ENV.get(container) || {},
    toolRegistry: next.toolRegistry,
    permissionManager: next.permissionManager,
    resourceManager: next.resourceManager,
    observability: next.observability,
  });
  next.missions = createCoreMissionService({
    taskScheduler: next.taskScheduler,
    memoryProvider: next.memoryProvider,
    toolRegistry: next.toolRegistry,
    permissionManager: next.permissionManager,
    observability: next.observability,
  });
  next.autonomy = createCoreMissionRunner({
    missions: next.missions,
    executionRuntime: next.executionRuntime,
    router: next.router,
    observability: next.observability,
  });
  next.agents = createCoreAgentSupervisor({
    missions: next.missions,
    autonomy: next.autonomy,
    toolRegistry: next.toolRegistry,
    observability: next.observability,
  });
  next.continuity = createCoreContinuity({
    memoryProvider: next.memoryProvider,
    missions: next.missions,
  });
  next.multiverse = createCoreMultiverse({ missions: next.missions });
  next.evolution = createCoreEvolution({
    memoryProvider: next.memoryProvider,
    observability: next.observability,
  });
  next.independence = createCoreIndependence({
    env: CONTAINER_ENV.get(container) || {},
    router: next.router,
    resourceManager: next.resourceManager,
  });
  next.singularity = createCoreSingularity({
    missions: next.missions,
    agents: next.agents,
    evolution: next.evolution,
    independence: next.independence,
    continuity: next.continuity,
  });
  CONTAINER_ENV.set(next, CONTAINER_ENV.get(container) || {});
  return Object.freeze(next);
}
