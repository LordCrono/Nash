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
      ? "Endpoint HTTPS reconhecido; o health check autenticado determina se pode receber workflows."
      : "Precisa de um endpoint ComfyUI HTTPS autorizado. O notebook Colab manual não conta como endpoint.",
  });

  const secondaryBase = normalizePublicHttpsBase(env.COMFYUI_SECONDARY_BASE_URL);
  executors.push({
    id: "comfyui-secondary",
    label: "ComfyUI GPU secundária",
    kind: "image-generation",
    status: secondaryBase ? "configured_not_connected" : "not_configured",
    canExecuteNow: false,
    persistence: "depends_on_host",
    endpointHost: secondaryBase ? new URL(secondaryBase).host : null,
    notes: secondaryBase ? "Segundo executor ComfyUI; requer token e health check autenticado." : "Configure COMFYUI_SECONDARY_BASE_URL e COMFYUI_SECONDARY_API_TOKEN para failover entre GPUs.",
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
      "A retomada de tarefas preserva checkpoints; a retomada de workflows externos arbitrários depende de reenvio idempotente suportado pelo executor.",
    ],
    generatedAt: new Date().toISOString(),
  };
}


async function probeComputePlanUncached(env = {}) {
  const plan = buildComputePlan(env);
  const configs = [
    {
      id: "comfyui",
      base: normalizePublicHttpsBase(env.COMFYUI_BASE_URL),
      token: env.COMFYUI_API_TOKEN,
    },
    {
      id: "comfyui-secondary",
      base: normalizePublicHttpsBase(env.COMFYUI_SECONDARY_BASE_URL),
      token: env.COMFYUI_SECONDARY_API_TOKEN,
    },
  ];
  await Promise.all(configs.map(async config => {
    const executor = plan.executors.find(item => item.id === config.id);
    if (!config.base || typeof config.token !== "string" || config.token.length < 16) return;
    try {
      const healthUrl = new URL("system_stats", config.base.endsWith("/") ? config.base : config.base + "/");
      const response = await fetch(healthUrl, {
        method: "GET",
        redirect: "manual",
        headers: { authorization: "Bearer " + config.token },
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        executor.status = "available";
        executor.canExecuteNow = true;
        executor.notes = "ComfyUI respondeu ao health check autenticado e pode receber workflows.";
      } else {
        executor.status = "unavailable";
        executor.notes = "O endpoint respondeu, mas o health check autenticado falhou.";
      }
    } catch {
      executor.status = "unavailable";
      executor.notes = "O endpoint HTTPS está configurado, mas não respondeu ao health check.";
    }
  }));
  const cloudflare = plan.executors.find(item => item.id === "cloudflare-workers-ai");
  const primary = plan.executors.find(item => item.id === "comfyui");
  const secondary = plan.executors.find(item => item.id === "comfyui-secondary");
  const available = plan.executors.filter(item => item.canExecuteNow);
  plan.mode = available.length ? "dispatch_enabled" : "planning_only";
  plan.selectedExecutor = cloudflare?.canExecuteNow ? cloudflare.id : available[0]?.id || null;
  plan.imageFallbackReady = Boolean(cloudflare?.canExecuteNow && (primary?.canExecuteNow || secondary?.canExecuteNow));
  plan.gpuFailoverReady = Boolean(primary?.canExecuteNow && secondary?.canExecuteNow);
  plan.failoverReady = plan.gpuFailoverReady;
  plan.failoverCapabilities = plan.gpuFailoverReady ? ["image", "video_workflow"] : [];
  plan.limitations = [
    "Workers AI executa texto e FLUX; os dois endpoints ComfyUI executam workflows de imagem/vídeo quando passam no health check.",
    "Failover entre GPUs só fica pronto quando os dois endpoints ComfyUI independentes estão conectados e saudáveis.",
    "FLUX é fallback de inferência gerenciada, não uma segunda GPU do usuário.",
    "Colab continua sendo sessão manual temporária e não participa de despacho automático.",
    "A retomada de tarefas preserva checkpoints persistidos; workflows externos precisam suportar reenvio idempotente.",
  ];
  plan.generatedAt = new Date().toISOString();
  return plan;
}


const PROBE_CACHE_TTL_MS = 15000;
let probeCache = null;
let probeInFlight = null;

async function computeProbeFingerprint(env) {
  const input = [
    normalizePublicHttpsBase(env.COMFYUI_BASE_URL) || "",
    typeof env.COMFYUI_API_TOKEN === "string" ? env.COMFYUI_API_TOKEN : "",
    normalizePublicHttpsBase(env.COMFYUI_SECONDARY_BASE_URL) || "",
    typeof env.COMFYUI_SECONDARY_API_TOKEN === "string" ? env.COMFYUI_SECONDARY_API_TOKEN : "",
    Boolean(env.AI && typeof env.AI.run === "function"),
  ].join("\\0");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function clonePlan(plan) {
  return JSON.parse(JSON.stringify(plan));
}

export async function probeComputePlan(env = {}) {
  const key = await computeProbeFingerprint(env);
  const now = Date.now();
  if (probeCache?.key === key && now - probeCache.at < PROBE_CACHE_TTL_MS) {
    return clonePlan(probeCache.plan);
  }
  if (probeInFlight?.key === key) return clonePlan(await probeInFlight.promise);

  const promise = probeComputePlanUncached(env).then(plan => {
    probeCache = { key, at: Date.now(), plan: clonePlan(plan) };
    return plan;
  });
  probeInFlight = { key, promise };
  try {
    return await promise;
  } finally {
    if (probeInFlight?.promise === promise) probeInFlight = null;
  }
}
