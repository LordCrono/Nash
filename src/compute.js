const PRIVATE_HOST = /^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|\[::1\])$/i;

export function normalizePublicHttpsBase(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        PRIVATE_HOST.test(url.hostname) || !url.hostname.includes(".") ||
        url.hostname.endsWith(".local") || url.hostname.endsWith(".internal")) return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function buildComputePlan(env = {}) {
  const executors = [{
    id: "cloudflare-workers-ai",
    label: "Cloudflare Workers AI",
    kind: "managed-inference",
    status: env.AI && typeof env.AI.run === "function" ? "available" : "unavailable",
    canExecuteNow: Boolean(env.AI && typeof env.AI.run === "function"),
    persistence: "managed",
    notes: "Executor atualmente conectado para tarefas textuais e geração de imagens FLUX.",
  }];

  const comfyBase = normalizePublicHttpsBase(env.COMFYUI_BASE_URL);
  executors.push({
    id: "comfyui",
    label: "ComfyUI",
    kind: "image-generation",
    status: comfyBase ? "configured_not_connected" : "not_configured",
    canExecuteNow: false,
    persistence: "depends_on_host",
    endpointHost: comfyBase ? new URL(comfyBase).host : null,
    notes: comfyBase
      ? "Endpoint HTTPS reconhecido; o adaptador de execução ainda precisa ser implementado e validado."
      : "Precisa de um endpoint ComfyUI HTTPS autorizado. O notebook Colab manual não conta como endpoint.",
  });

  executors.push({
    id: "google-colab",
    label: "Google Colab",
    kind: "ephemeral-gpu",
    status: "manual_session_only",
    canExecuteNow: false,
    persistence: "ephemeral",
    notes: "Notebook interativo exige inicialização manual; não há integração OAuth ou executor remoto conectado.",
  });

  const available = executors.filter(item => item.canExecuteNow);
  return {
    version: 1,
    mode: "planning_only",
    selectedExecutor: available[0]?.id || null,
    failoverReady: false,
    executors,
    policy: {
      createAccountsToEvadeLimits: false,
      useAuthorizedSessionsOnly: true,
      preserveTasksBeforeSwitching: true,
      requireCostApproval: true,
    },
    limitations: [
      "O plano identifica recursos; ainda não despacha tarefas entre provedores.",
      "Não cria contas Google nem tenta contornar limites de uso.",
      "A fila atual do NASH executa tarefas textuais via Workers AI; retomada de etapas parciais ainda não existe.",
    ],
    generatedAt: new Date().toISOString(),
  };
}


export async function probeComputePlan(env = {}) {
  const plan = buildComputePlan(env);
  const comfy = plan.executors.find(item => item.id === "comfyui");
  const base = normalizePublicHttpsBase(env.COMFYUI_BASE_URL);
  if (base && typeof env.COMFYUI_API_TOKEN === "string" && env.COMFYUI_API_TOKEN.length >= 16) {
    try {
      const healthUrl = new URL("system_stats", base.endsWith("/") ? base : base + "/");
      const response = await fetch(healthUrl, {
        method: "GET",
        redirect: "manual",
        headers: { authorization: "Bearer " + env.COMFYUI_API_TOKEN },
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        comfy.status = "available";
        comfy.canExecuteNow = true;
        comfy.notes = "ComfyUI respondeu ao health check autenticado; o executor pode receber workflows.";
      } else {
        comfy.status = "unavailable";
        comfy.notes = "O endpoint respondeu, mas o health check autenticado falhou.";
      }
    } catch {
      comfy.status = "unavailable";
      comfy.notes = "O endpoint HTTPS está configurado, mas não respondeu ao health check.";
    }
  }
  const cloudflare = plan.executors.find(item => item.id === "cloudflare-workers-ai");
  const available = plan.executors.filter(item => item.canExecuteNow);
  plan.mode = available.length ? "dispatch_enabled" : "planning_only";
  plan.selectedExecutor = cloudflare?.canExecuteNow ? cloudflare.id : available[0]?.id || null;
  plan.failoverReady = Boolean(cloudflare?.canExecuteNow && comfy?.canExecuteNow);
  plan.failoverCapabilities = plan.failoverReady ? ["image"] : [];
  plan.limitations = [
    "Workers AI executa texto e FLUX; ComfyUI recebe workflows de imagem/vídeo quando o endpoint passa no health check.",
    "Failover automático atual cobre somente a rota de imagem entre Workers AI/FLUX e ComfyUI; não representa failover entre duas GPUs físicas.",
    "Colab continua sendo sessão manual temporária e não participa de despacho automático.",
    "A retomada de tarefas preserva checkpoints persistidos; workflows externos precisam suportar reenvio idempotente.",
  ];
  plan.generatedAt = new Date().toISOString();
  return plan;
}
