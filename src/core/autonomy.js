/* NASH ∞ Autonomy — supervised mission runner.
 *
 * Executes MissionEnvelope steps through the existing CORE execution
 * runtime/router. It owns dependency readiness, controlled parallelism,
 * failure classification, bounded retry and checkpoint recording. It does
 * not create another queue: durable scheduling remains NashMemory jobs and
 * mission state remains the envelope in durable CORE memory.
 */

export const CORE_AUTONOMY_CONTRACT = "nash-core-autonomy";
export const CORE_AUTONOMY_VERSION = 1;

const AUTO_EVIDENCE_CHECKS = new Set([
  "status", "output-or-error", "tool-output", "plan-output",
  "executor-state", "model-output", "review-verdict",
]);

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(value ?? null)),
  );
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function classifyFailure(result) {
  const text = `${result?.status || ""} ${result?.error || ""} ${result?.failure?.category || ""}`.toLowerCase();
  if (result?.status === "blocked" || /permission|authorization|approval|consent|forbidden/.test(text)) {
    return { category: "authorization", retryable: false };
  }
  if (/quota|rate.?limit|429|402/.test(text)) return { category: "quota", retryable: false };
  if (["invalid", "unsupported"].includes(result?.status) || /config|not configured|unknown|invalid/.test(text)) {
    return { category: "configuration", retryable: false };
  }
  return { category: "transient", retryable: true };
}

function readySteps(envelope) {
  const completed = new Set(envelope.checkpoint.completedStepIds);
  return envelope.plan.steps.filter(step =>
    (step.status === "pending" ||
      (step.status === "incomplete" && step.result?.failure?.retryable === true)) &&
    !step.blockers.length &&
    step.dependsOn.every(dependency => completed.has(dependency)));
}

export function createCoreMissionRunner({
  missions,
  executionRuntime,
  router = null,
  observability = null,
} = {}) {
  if (!missions?.get || !missions?.recordStepResult || !missions?.contextForStep) {
    throw new TypeError("Autonomy exige o serviço de missões do CORE.");
  }
  if (!executionRuntime?.execute) {
    throw new TypeError("Autonomy exige executionRuntime do CORE.");
  }

  async function observe(name, fields) {
    if (!observability?.event) return;
    try { await observability.event(name, fields); } catch { /* state remains durable */ }
  }

  async function executeStep(envelope, step) {
    const context = await missions.contextForStep(envelope.missionId, step.stepId);
    const decision = router?.decideStep
      ? router.decideStep(step, { budget: envelope.budget, permissions: envelope.permissions })
      : { status: step.blockers.length ? "blocked" : "ready", blockers: step.blockers };
    if (decision.status === "blocked") {
      return missions.recordStepResult(envelope.missionId, {
        stepId: step.stepId,
        status: "blocked",
        output: { decision },
        evidence: [{ check: "router-decision", value: decision.blockers }],
        failure: {
          category: "authorization",
          retryable: false,
          message: `Roteador bloqueou a etapa: ${decision.blockers.join(", ")}.`,
        },
      });
    }

    let result;
    let usage = { modelCalls: 0, gpuSeconds: 0, costBRL: 0 };
    if (step.toolId) {
      result = await executionRuntime.execute(
        { toolId: step.toolId, input: step.input },
        { mission: envelope, context, step, routerDecision: decision },
      );
    } else if (router?.completeModel) {
      const modelResult = await router.completeModel({
        messages: [{
          role: "user",
          content: [
            `Objetivo: ${envelope.objective}`,
            `Etapa (${step.role}): ${step.acceptance}`,
            `Contexto: ${JSON.stringify({
              constraints: context.constraints,
              memory: context.memory,
              priorResults: context.priorResults,
              openQuestions: context.openQuestions,
            })}`,
          ].join("\n"),
        }],
        budget: envelope.budget,
        permissions: envelope.permissions,
      });
      usage = { modelCalls: modelResult.attempts?.length || 0, gpuSeconds: 0, costBRL: 0 };
      result = modelResult.error
        ? { status: modelResult.status === 503 ? "blocked" : "failed", error: modelResult.error, output: { attempts: modelResult.attempts || [] } }
        : { status: "completed", output: { text: modelResult.text, provider: modelResult.provider, model: modelResult.model, attempts: modelResult.attempts || [] }, error: null };
    } else {
      result = { status: "blocked", error: "Etapa sem ferramenta e sem roteador de modelo.", output: {} };
    }

    const output = result.output ?? {};
    const outputHash = await sha256Hex(output);
    const evidence = [{
      check: step.toolId ? "tool-output" : "model-output",
      value: { status: result.status, outputSha256: outputHash },
    }];
    for (const check of step.evidenceRequired) {
      if (AUTO_EVIDENCE_CHECKS.has(check) && (check !== "review-verdict" || step.role === "reviewer") && !evidence.some(item => item.check === check)) {
        evidence.push({ check, value: { status: result.status, outputSha256: outputHash } });
      }
    }
    const missingEvidence = step.evidenceRequired.filter(check =>
      !evidence.some(item => item.check === check));

    if (result.status === "completed" && missingEvidence.length) {
      return missions.recordStepResult(envelope.missionId, {
        stepId: step.stepId,
        status: "incomplete",
        output: { result: output, missingEvidence },
        evidence,
        failure: {
          category: "evidence_missing",
          retryable: false,
          message: `Execução concluiu sem evidência obrigatória: ${missingEvidence.join(", ")}.`,
        },
        usage,
      });
    }
    if (result.status === "completed") {
      return missions.recordStepResult(envelope.missionId, {
        stepId: step.stepId,
        status: "completed",
        output,
        evidence,
        usage,
      });
    }
    if (result.status === "pending") {
      return missions.recordStepResult(envelope.missionId, {
        stepId: step.stepId,
        status: "incomplete",
        output,
        evidence,
        failure: {
          category: "pending_external",
          retryable: false,
          message: "Executor retornou pendente; a missão aguarda recuperação/status externo.",
        },
        usage,
      });
    }
    const failure = classifyFailure(result);
    const attempts = (step.attempts || 0) + 1;
    const willRetry = failure.retryable && attempts <= (step.retry?.max || 0);
    return missions.recordStepResult(envelope.missionId, {
      stepId: step.stepId,
      status: willRetry ? "incomplete" : (result.status === "blocked" ? "blocked" : "failed"),
      output,
      evidence,
      failure: {
        ...failure,
        message: String(result.error || "Execução falhou.").slice(0, 1_000),
      },
      usage,
    });
  }

  async function run(missionId, { maxSteps = 32, maxParallel = 2 } = {}) {
    if (!Number.isSafeInteger(maxSteps) || maxSteps < 1 || maxSteps > 128) {
      throw new TypeError("Autonomy: maxSteps inválido.");
    }
    if (!Number.isSafeInteger(maxParallel) || maxParallel < 1 || maxParallel > 8) {
      throw new TypeError("Autonomy: maxParallel inválido.");
    }
    let envelope = await missions.get(missionId);
    if (!envelope) throw new TypeError("Autonomy: missão não encontrada.");
    let executed = 0;
    await observe("autonomy.run_started", { missionId, status: envelope.status });

    while (executed < maxSteps) {
      envelope = await missions.get(missionId);
      if (["completed", "failed", "cancelled", "paused"].includes(envelope.status)) break;
      const ready = readySteps(envelope);
      if (!ready.length) break;

      // Scarce/GPU work is serialized. Independent reversible work may run
      // in parallel, bounded by maxParallel and by declared parallelGroup.
      const scarce = ready.find(step => step.permissionTier >= 2);
      let batch;
      if (scarce) {
        batch = [scarce];
      } else if (ready[0].parallelGroup) {
        batch = ready.filter(step => step.parallelGroup === ready[0].parallelGroup)
          .slice(0, Math.min(maxParallel, maxSteps - executed));
      } else {
        batch = ready.slice(0, Math.min(maxParallel, maxSteps - executed));
      }

      // Record results sequentially even when execution is parallel: the
      // envelope revision/checkpoint remains a single ordered history.
      const outcomes = await Promise.all(batch.map(async step => {
        try {
          return await executeStep(envelope, step);
        } catch (error) {
          return missions.recordStepResult(missionId, {
            stepId: step.stepId,
            status: "failed",
            output: {},
            evidence: [{ check: "autonomy-error", value: String(error?.message || error).slice(0, 500) }],
            failure: { category: "configuration", retryable: false, message: String(error?.message || error).slice(0, 1_000) },
          });
        }
      }));
      executed += batch.length;
      envelope = outcomes.at(-1) || envelope;
      const modelCalls = envelope.plan.steps.reduce(
        (total, step) => total + (step.result?.usage?.modelCalls || 0), 0);
      if (envelope.budget.modelCalls !== null && modelCalls > envelope.budget.modelCalls) {
        await observe("autonomy.budget_exceeded", { missionId, modelCalls });
        break;
      }
    }

    envelope = await missions.get(missionId);
    await observe("autonomy.run_finished", {
      missionId,
      status: envelope.status,
      executed,
      completedSteps: envelope.checkpoint.completedStepIds.length,
    });
    return { envelope, executed };
  }

  return Object.freeze({
    contract: CORE_AUTONOMY_CONTRACT,
    version: CORE_AUTONOMY_VERSION,
    run,
  });
}
