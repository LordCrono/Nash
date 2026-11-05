import { classifyCommand, getCommandCapability } from "./command-router.js";

const SENSITIVE_ACTION = /\b(apague|apagar|exclua|excluir|delete|remova|remover|envie|enviar|publique|publicar|compre|comprar|contrate|contratar|transfira|transferir|altere senha|troque senha|mude senha|cancele|cancelar)\b/i;

function configured(env, key) {
  return typeof env?.[key] === "string" && env[key].trim().length > 0;
}

export function buildNashPlan(command, env = {}) {
  const classified = classifyCommand(command);
  if (classified.intent === "invalid") {
    return {
      version: 1,
      status: "invalid",
      intent: "invalid",
      summary: "O comando está vazio ou ultrapassa o limite permitido.",
      steps: [],
      requiresConfirmation: false,
    };
  }

  const intent = classified.intent;
  const capability = getCommandCapability(intent, env);
  const hasOpenRouter = configured(env, "OPENROUTER_API_KEY");
  const hasExternalChat = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "DEEPSEEK_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"]
    .some(key => configured(env, key));
  let available = capability.available;
  let route = capability.route;
  let execution = "provider_required";

  if (intent === "conversation") {
    available = Boolean(env.AI || hasExternalChat);
    route = "/api/chat";
    execution = available ? "chat" : "blocked";
  } else if (intent === "task_management") {
    available = Boolean(env.NASH_MEMORY && (env.AI || configured(env, "OPENROUTER_API_KEY") ||
      (configured(env, "GEMINI_API_KEY") && env.NASH_ALLOW_GEMINI_FALLBACK === "true") ||
      (configured(env, "GROQ_API_KEY") && env.NASH_ALLOW_GROQ_FALLBACK === "true")));
    route = "/api/jobs";
    execution = available ? "durable_queue" : "blocked";
  } else if (intent === "image_generation") {
    available = Boolean(env.AI);
    route = "/api/command";
    execution = available ? "flux" : "blocked";
  } else if (intent === "web_search") {
    available = configured(env, "GEMINI_API_KEY");
    route = "/api/chat";
    execution = available ? "web_search" : "blocked";
  } else if (intent === "gmail_search" || intent === "drive_search") {
    const oauthConfigured = configured(env, "GOOGLE_CLIENT_ID") && configured(env, "GOOGLE_CLIENT_SECRET");
    available = false;
    route = intent === "gmail_search" ? "/api/google/gmail" : "/api/google/drive";
    execution = oauthConfigured ? "user_authorization_required" : "blocked";
  } else if (intent === "comfyui_generation" || intent === "video_generation") {
    available = Boolean(configured(env, "COMFYUI_BASE_URL") && configured(env, "COMFYUI_API_TOKEN") &&
      (intent === "video_generation" || configured(env, "COMFYUI_CHECKPOINT")));
    route = "/api/comfyui/generate";
    execution = available ? "comfyui" : "blocked";
  } else if (intent === "browser_control") {
    available = false;
    route = null;
    execution = "blocked";
  }

  const requiresConfirmation = SENSITIVE_ACTION.test(classified.command);
  const steps = [
    { id: "understand", action: "Interpretar o pedido e identificar a habilidade necessária.", state: "ready" },
    { id: "check", action: available ? "Verificar integração, permissões e recursos disponíveis." : "Identificar a integração ou autorização ausente.", state: available ? "ready" : "blocked" },
  ];
  if (requiresConfirmation) {
    steps.push({ id: "confirm", action: "Solicitar confirmação explícita antes de qualquer ação sensível.", state: "requires_confirmation" });
  }
  steps.push({
    id: "execute",
    action: available ? "Executar somente pela rota autorizada e registrar o resultado." : "Não executar nem declarar sucesso enquanto o bloqueio existir.",
    state: available ? (requiresConfirmation ? "waiting_confirmation" : "ready") : "blocked",
  });
  steps.push({ id: "verify", action: "Conferir o retorno real da ferramenta e registrar evidências.", state: "pending" });

  return {
    version: 1,
    status: requiresConfirmation ? "requires_confirmation" : !available ? "blocked" : "ready",
    intent,
    summary: requiresConfirmation && !available
      ? "A ação sensível exige confirmação, mas também está bloqueada até que a integração e a autorização necessárias estejam disponíveis."
      : requiresConfirmation
        ? "O plano está pronto, mas exige confirmação antes da ação sensível."
        : !available
          ? "O NASH identificou o pedido, mas falta uma integração ou autorização para executá-lo."
          : "O pedido pode seguir pela capacidade identificada; a conclusão só será declarada após verificação.",
    available,
    route,
    execution,
    providerFallbackConfigured: hasOpenRouter,
    requiresAuthorization: (intent === "gmail_search" || intent === "drive_search") && execution === "user_authorization_required",
    requiresConfirmation,
    risk: requiresConfirmation ? "review" : (available ? "low" : "blocked"),
    steps,
  };
}
