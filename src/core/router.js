/* NASH ∞ CORE-5 — single routing decision for model/tool/agent/executor.
 *
 * Existing routers remain the execution mechanisms (inference.js,
 * tool-runtime.js, compute.js). This layer is the one place that decides,
 * free-first and fail-closed, which candidate may run under a mission's
 * permissions and budget. It never silently falls back to a paid/quota
 * provider and never upgrades a blocked/unverified tool to available.
 */

import { PROVIDER_CONFIG, callExternalProvider } from "../inference.js";
import { AGENT_ROLES, describeTool } from "./mission-envelope.js";

export const CORE_ROUTER_CONTRACT = "nash-core-router";
export const CORE_ROUTER_VERSION = 1;

const PROVIDER_ORDER = Object.freeze([
  "openrouter", "groq", "gemini", "deepseek", "claude", "openai",
]);
const PROVIDER_COST_CLASS = Object.freeze({
  // inference.js forces OpenRouter to openrouter/free. Other providers may
  // have free quotas, but this code cannot prove the account's billing state,
  // so they are treated as quota-or-paid rather than declared free.
  openrouter: "free-quota",
  groq: "quota-or-paid",
  gemini: "quota-or-paid",
  deepseek: "quota-or-paid",
  claude: "paid",
  openai: "paid",
});
const ROLE_BY_CATEGORY = Object.freeze({
  intelligence: "planner",
  orchestration: "planner",
  engineering: "programmer",
  autonomy: "automation",
  creative: "image",
  audio: "music",
  video: "video",
  storage: "analyst",
  integrations: "researcher",
  network: "researcher",
  development: "programmer",
  operations: "analyst",
});

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function costAllowed(costClass, { budget = {}, permissions = {} } = {}) {
  if (costClass === "free-or-local" || costClass === "free-quota") return true;
  return budget.paidInference === true &&
    permissions.paidInferenceConsent === true &&
    Number(budget.maxCostBRL || 0) > 0;
}

export function listModelCandidates(env = {}, policy = {}) {
  return PROVIDER_ORDER.map(provider => {
    const config = PROVIDER_CONFIG[provider];
    const configured = typeof env[config.key] === "string" && env[config.key].trim().length > 0;
    const costClass = PROVIDER_COST_CLASS[provider];
    const allowed = configured && costAllowed(costClass, policy);
    return {
      provider,
      model: provider === "openrouter" ? "openrouter/free" : (env[config.modelKey] || config.model),
      configured,
      costClass,
      allowed,
      reason: !configured
        ? "not_configured"
        : allowed
          ? costClass === "free-quota" ? "free_first" : "budget_and_consent"
          : "paid_or_quota_without_budget_consent",
    };
  });
}

export function createCoreRouter({
  env = {},
  toolRegistry = null,
  permissionManager = null,
  resourceManager = null,
  observability = null,
  call = callExternalProvider,
} = {}) {
  async function observe(name, fields) {
    if (!observability?.event) return;
    try {
      await observability.event(name, fields);
    } catch {
      // Routing must remain fail-closed on policy, not fail because the
      // audit sink is unavailable; the decision itself is returned.
    }
  }

  function decideModel({ preferredProvider = null, budget = {}, permissions = {} } = {}) {
    const candidates = listModelCandidates(env, { budget, permissions });
    if (preferredProvider && !PROVIDER_ORDER.includes(preferredProvider)) {
      return {
        status: "blocked",
        selected: null,
        candidates,
        blockers: ["unknown_provider"],
        policy: "free-first; paid/quota requires budget + explicit consent",
      };
    }
    const ordered = preferredProvider
      ? [
          ...candidates.filter(item => item.provider === preferredProvider),
          ...candidates.filter(item => item.provider !== preferredProvider),
        ]
      : candidates;
    const selected = ordered.find(item => item.allowed) || null;
    return {
      status: selected ? "ready" : "blocked",
      selected,
      candidates: ordered,
      blockers: selected ? [] : ["no_allowed_configured_model"],
      policy: "free-first; paid/quota requires budget + explicit consent",
    };
  }

  function decideStep(step = {}, context = {}) {
    if (!isRecord(step)) throw new TypeError("Core Router: step inválido.");
    const budget = context.budget || {};
    const permissions = context.permissions || {};
    const tool = step.toolId ? toolRegistry?.get?.(step.toolId) : null;
    const descriptor = tool ? describeTool(tool, permissionManager) : null;
    const role = step.role || ROLE_BY_CATEGORY[descriptor?.category] || "planner";
    const blockers = [...(step.blockers || [])];
    if (!AGENT_ROLES.includes(role)) blockers.push("unknown_agent_role");
    if (step.toolId && !tool) blockers.push("unknown_tool");
    if (descriptor?.dispatch !== "connected" && step.toolId) blockers.push("tool_not_dispatchable");
    if (descriptor?.availability === "blocked") blockers.push("tool_blocked");
    const tier = Math.max(step.permissionTier || 0, descriptor?.tier || 0);
    if (tier > (permissions.maxTier ?? 1)) blockers.push("permission_tier_not_granted");
    if (tier >= 3 && !step.approvalRef) blockers.push("human_approval_required");
    if (descriptor?.confirmation && !step.approvalRef &&
        !(permissions.approvals || []).includes(step.stepId)) {
      blockers.push("confirmation_required");
    }
    if (descriptor && !costAllowed(descriptor.costClass, { budget, permissions })) {
      blockers.push("paid_or_quota_without_budget_consent");
    }

    let executor = null;
    const plan = resourceManager?.plan?.() || { executors: [] };
    const runnable = (plan.executors || []).filter(item => item.canExecuteNow);
    if (descriptor?.executorKind === "external-gpu") {
      executor = runnable.find(item => item.kind === "image-generation") || null;
      if (!executor) blockers.push("gpu_executor_unavailable");
    } else if (descriptor) {
      executor = {
        id: descriptor.executor,
        kind: descriptor.executorKind,
        canExecuteNow: descriptor.dispatch === "connected" && descriptor.availability !== "blocked",
      };
    }

    const model = step.needsModel || descriptor?.toolId === "chat.reply"
      ? decideModel({ preferredProvider: step.preferredProvider, budget, permissions })
      : null;
    if (model?.status === "blocked") blockers.push(...model.blockers);

    return {
      status: [...new Set(blockers)].length ? "blocked" : "ready",
      stepId: step.stepId || null,
      role,
      tool: descriptor,
      executor,
      model,
      blockers: [...new Set(blockers)],
      policy: "free-first; availability copied honestly; no silent paid fallback",
    };
  }

  async function completeModel({
    messages = [],
    systemPrompt = "",
    options = {},
    preferredProvider = null,
    budget = {},
    permissions = {},
  } = {}) {
    const decision = decideModel({ preferredProvider, budget, permissions });
    await observe("router.model_decision", {
      status: decision.status,
      selectedProvider: decision.selected?.provider || null,
      blockers: decision.blockers,
    });
    if (!decision.selected) {
      return {
        error: "Nenhum modelo gratuito/configurado está autorizado para esta missão.",
        status: 503,
        decision,
        attempts: [],
      };
    }
    const attempts = [];
    for (const candidate of decision.candidates.filter(item => item.allowed)) {
      const result = await call(candidate.provider, messages, env, systemPrompt, options);
      attempts.push({
        provider: candidate.provider,
        model: result.model || candidate.model,
        status: result.error ? (result.status || 502) : 200,
        costClass: candidate.costClass,
      });
      if (!result.error) {
        await observe("router.model_completed", {
          provider: candidate.provider,
          model: result.model || candidate.model,
          attempts: attempts.length,
        });
        return {
          text: result.answer,
          model: result.model || candidate.model,
          provider: candidate.provider,
          ...(result.sources ? { sources: result.sources } : {}),
          decision,
          attempts,
        };
      }
      // Auth/configuration errors are not a reason to spend another
      // provider's quota; transient/quota failures may try the next
      // already-authorized candidate in free-first order.
      if ([400, 401, 403].includes(result.status)) break;
    }
    return {
      error: "Os modelos autorizados não conseguiram responder.",
      status: attempts.at(-1)?.status || 502,
      decision,
      attempts,
    };
  }

  return Object.freeze({
    contract: CORE_ROUTER_CONTRACT,
    version: CORE_ROUTER_VERSION,
    listModelCandidates: policy => listModelCandidates(env, policy),
    decideModel,
    decideStep,
    completeModel,
  });
}
