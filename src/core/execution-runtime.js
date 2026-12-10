/* NASH90s F4 — Contract 6: Execution Runtime.
 *
 * The Execution Runtime dispatches one tool call and returns a normalized
 * result envelope. It owns validation, dispatch and failure classification —
 * never the tools themselves. Adapts the existing dispatcher in
 * src/tool-runtime.js (dispatchTool + normalizeToolResult) instead of
 * duplicating it.
 *
 * Contract (EXECUTION_RUNTIME_CONTRACT):
 *   execute({ toolId, input }, context = {}) -> Promise<{
 *     contractVersion, runId, toolId,
 *     status: "completed" | "pending" | "failed" | "invalid" | "unsupported" | "blocked",
 *     output, error, failure?, timestamps: { startedAt, completedAt } }>
 *     The envelope is exactly normalizeToolResult's shape, so a stub
 *     executor is indistinguishable from the real one to callers.
 */

import { assertContract } from "./contracts.js";
import { dispatchTool, normalizeToolResult } from "../tool-runtime.js";

export const EXECUTION_RUNTIME_CONTRACT = "nash-execution-runtime";
export const EXECUTION_RUNTIME_VERSION = 1;
export const EXECUTION_RUNTIME_METHODS = Object.freeze(["execute"]);

export function assertExecutionRuntime(runtime) {
  assertContract(runtime, EXECUTION_RUNTIME_METHODS, EXECUTION_RUNTIME_CONTRACT);
  return true;
}

/** Adapter over the existing dispatchTool in src/tool-runtime.js. */
export function createToolRuntimeExecutor({ env = {}, buildNashPlan, probeComputePlan, createId, onCheckpoint, assetBytes, resumeState } = {}) {
  const runtime = {
    contract: EXECUTION_RUNTIME_CONTRACT,
    version: EXECUTION_RUNTIME_VERSION,
    async execute(request, context = {}) {
      return dispatchTool(request, {
        env: context.env ?? env,
        buildNashPlan: context.buildNashPlan ?? buildNashPlan,
        probeComputePlan: context.probeComputePlan ?? probeComputePlan,
        createId: context.createId ?? createId,
        onCheckpoint: context.onCheckpoint ?? onCheckpoint,
        assetBytes: context.assetBytes ?? assetBytes,
        resumeState: context.resumeState ?? resumeState,
      });
    },
  };
  assertExecutionRuntime(runtime);
  return runtime;
}

/** Executor driven by an injected handler. The handler returns a partial
 *  result ({ status, output, error, failure? }); the envelope is normalized
 *  with the same normalizeToolResult the real runtime uses, so swapping
 *  executors never changes the result shape. */
export function createStubExecutor(handler, { createId = () => crypto.randomUUID() } = {}) {
  if (typeof handler !== "function") throw new TypeError("Execution Runtime: handler inválido — esperado uma função.");
  const runtime = {
    contract: EXECUTION_RUNTIME_CONTRACT,
    version: EXECUTION_RUNTIME_VERSION,
    async execute(request, context = {}) {
      const startedAt = new Date().toISOString();
      const partial = await handler(request, context);
      return normalizeToolResult({
        runId: typeof partial?.runId === "string" ? partial.runId : createId(),
        toolId: typeof request?.toolId === "string" ? request.toolId : "unknown",
        status: partial?.status || "completed",
        output: partial?.output ?? null,
        error: partial?.error ?? null,
        failure: partial?.failure ?? null,
        startedAt,
        completedAt: new Date().toISOString(),
      });
    },
  };
  assertExecutionRuntime(runtime);
  return runtime;
}
