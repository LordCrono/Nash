/* Supervised specialized agents.
 *
 * A role is not a catalog label: the supervisor checks role/tool
 * compatibility and reviewer independence before Autonomy may dispatch a
 * step, then summarizes real recorded outcomes by role.
 */

export const CORE_AGENT_PROFILES = Object.freeze({
  planner: Object.freeze({ toolPrefixes: ["core.", "singularity.", "mission."], categories: ["intelligence", "orchestration"] }),
  researcher: Object.freeze({ toolPrefixes: ["network.", "google.gmail.", "google.drive.", "library.read"], categories: ["network", "integrations"] }),
  programmer: Object.freeze({ toolPrefixes: ["code.", "delta.", "library."], categories: ["development", "engineering"] }),
  analyst: Object.freeze({ toolPrefixes: ["compute.", "core.", "library.read"], categories: ["operations", "intelligence"] }),
  music: Object.freeze({ toolPrefixes: ["audio.", "voice."], categories: ["audio"] }),
  image: Object.freeze({ toolPrefixes: ["image.", "comfyui."], categories: ["creative"] }),
  video: Object.freeze({ toolPrefixes: ["video.", "comfyui."], categories: ["video", "creative"] }),
  automation: Object.freeze({ toolPrefixes: ["tasks.", "mission.", "google."], categories: ["autonomy", "integrations"] }),
  reviewer: Object.freeze({ toolPrefixes: ["core.", "compute.", "library.read"], categories: ["intelligence", "operations"] }),
});

function compatible(step, descriptor) {
  if (!step.toolId) return true; // model-only work is supervised by router/budget
  const profile = CORE_AGENT_PROFILES[step.role];
  if (!profile || !descriptor) return false;
  return profile.toolPrefixes.some(prefix => step.toolId.startsWith(prefix)) ||
    profile.categories.includes(descriptor.category);
}

export function inspectAgentAssignments(envelope, toolRegistry) {
  const byId = new Map(envelope.plan.steps.map(step => [step.stepId, step]));
  const findings = [];
  for (const step of envelope.plan.steps) {
    const descriptor = step.toolId ? toolRegistry?.get?.(step.toolId) : null;
    if (!CORE_AGENT_PROFILES[step.role]) {
      findings.push({ stepId: step.stepId, code: "unknown_role" });
    } else if (!compatible(step, descriptor)) {
      findings.push({ stepId: step.stepId, code: "role_tool_mismatch", role: step.role, toolId: step.toolId });
    }
    if (step.role === "reviewer") {
      if (!step.dependsOn.length) {
        findings.push({ stepId: step.stepId, code: "reviewer_without_subject" });
      }
      for (const dependencyId of step.dependsOn) {
        const subject = byId.get(dependencyId);
        if (subject?.role === "reviewer") {
          findings.push({ stepId: step.stepId, code: "reviewer_reviews_reviewer", dependencyId });
        }
        if (step.toolId && subject?.toolId === step.toolId) {
          findings.push({ stepId: step.stepId, code: "reviewer_not_independent", dependencyId, toolId: step.toolId });
        }
      }
      if (!step.evidenceRequired.includes("review-verdict")) {
        findings.push({ stepId: step.stepId, code: "reviewer_evidence_missing" });
      }
    }
  }
  return findings;
}

export function createCoreAgentSupervisor({ missions, autonomy, toolRegistry, observability = null } = {}) {
  if (!missions?.get || !missions?.recordStepResult) throw new TypeError("Supervisor exige missões do CORE.");
  if (!autonomy?.run) throw new TypeError("Supervisor exige Autonomy.");
  if (!toolRegistry?.get) throw new TypeError("Supervisor exige registry de ferramentas.");

  async function run(missionId, options = {}) {
    let envelope = await missions.get(missionId);
    if (!envelope) throw new TypeError("Supervisor: missão não encontrada.");
    const findings = inspectAgentAssignments(envelope, toolRegistry);
    const invalidStepIds = new Set(findings.map(finding => finding.stepId));
    for (const stepId of invalidStepIds) {
      const step = envelope.plan.steps.find(candidate => candidate.stepId === stepId);
      if (!step || ["completed", "failed", "blocked"].includes(step.status)) continue;
      envelope = await missions.recordStepResult(missionId, {
        stepId,
        status: "blocked",
        output: { findings: findings.filter(finding => finding.stepId === stepId) },
        evidence: [{ check: "agent-supervision", value: findings.filter(finding => finding.stepId === stepId) }],
        failure: {
          category: "configuration",
          retryable: false,
          message: "Atribuição de agente rejeitada pela supervisão antes do despacho.",
        },
      });
    }
    const result = await autonomy.run(missionId, options);
    const byRole = {};
    for (const step of result.envelope.plan.steps) {
      byRole[step.role] ||= { total: 0, completed: 0, blocked: 0, failed: 0, incomplete: 0, pending: 0 };
      byRole[step.role].total += 1;
      if (byRole[step.role][step.status] !== undefined) byRole[step.role][step.status] += 1;
    }
    if (observability?.event) {
      try {
        await observability.event("agents.supervised_run", {
          missionId,
          findings: findings.length,
          status: result.envelope.status,
          byRole,
        });
      } catch { /* mission state is durable */ }
    }
    return { ...result, findings, byRole };
  }

  return Object.freeze({
    profiles: CORE_AGENT_PROFILES,
    inspect: envelope => inspectAgentAssignments(envelope, toolRegistry),
    run,
  });
}
