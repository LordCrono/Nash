import { normalizePublicHttpsBase } from "./compute.js";
import { validateBrowserTarget } from "./browser-run.js";

const has = (env, key) => typeof env?.[key] === "string" && env[key].trim().length > 0;
const callable = (value, methods) => Boolean(value && methods.every(method => typeof value[method] === "function"));

export function buildToolRegistry(env = {}) {
  const ai = Boolean(env.AI && typeof env.AI.run === "function");
  const memory = Boolean(env.NASH_MEMORY && typeof env.NASH_MEMORY.get === "function");
  const r2 = callable(env.NASH_R2, ["put", "get", "list", "delete"]);
  const comfyEndpoint = Boolean(normalizePublicHttpsBase(env.COMFYUI_BASE_URL) && typeof env.COMFYUI_API_TOKEN === "string" && env.COMFYUI_API_TOKEN.length >= 16);
  const comfy = Boolean(comfyEndpoint && has(env, "COMFYUI_CHECKPOINT"));
  const browser = Boolean(env.BROWSER && typeof env.BROWSER.quickAction === "function" && has(env, "NASH_BROWSER_ALLOWED_HOSTS"));
  const chat = ai || ["OPENROUTER_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY"].some(key => has(env, key));
  const tools = [
    { id: "chat.reply", name: "Conversa com IA", category: "intelligence", method: "POST", endpoint: "/api/chat", availability: chat ? "available" : "blocked", executor: "inference-router", input: ["messages"], output: ["reply", "provider", "model"] },
    { id: "core.plan", name: "Planejamento de comandos", category: "intelligence", method: "POST", endpoint: "/api/core/plan", availability: true ? "available" : "blocked", executor: "nash-core", input: ["command"], output: ["intent", "steps", "risk"] },
    { id: "delta.plan", name: "Força Delta: engenharia direta, reversa e inversa", category: "engineering", method: "POST", endpoint: "/api/tools/execute", availability: "available", executor: "force-delta-planner", input: ["mode", "objective"], output: ["stages", "guardrails", "completionRule"] },
    { id: "delta.audit", name: "Força Delta: auditoria reversa do repositório", category: "engineering", method: "POST", endpoint: "/api/tools/execute", availability: ai && has(env, "GITHUB_READ_TOKEN") ? "configured_unverified" : "blocked", executor: "force-delta-readonly-audit", input: ["focus"], output: ["report", "evaluation", "branch"] },
    { id: "tasks.manage", name: "Fila persistente de tarefas", category: "autonomy", method: "GET|POST|PATCH", endpoint: "/api/jobs", availability: memory ? "available" : "blocked", executor: "durable-object", input: ["action", "title", "task", "id"], output: ["jobs", "version"] },
    { id: "image.generate", name: "Geração de imagens", category: "creative", method: "POST", endpoint: "/api/compute/execute", availability: ai ? "available" : comfy ? "configured_unverified" : "blocked", executor: "compute-dispatch", input: ["type=image", "engine", "prompt"], output: ["executor", "promptId|dataUri"] },
    { id: "comfyui.generate", name: "Workflow ComfyUI", category: "creative", method: "POST", endpoint: "/api/comfyui/generate", availability: comfy ? "configured_unverified" : "blocked", executor: "comfyui", input: ["prompt"], output: ["promptId", "state"] },
    { id: "comfyui.status", name: "Consultar e recuperar workflow ComfyUI", category: "creative", method: "GET", endpoint: "/api/comfyui/jobs/:promptId", availability: comfyEndpoint ? "configured_unverified" : "blocked", executor: "comfyui-history", input: ["promptId"], output: ["promptId", "state", "outputs"] },
    { id: "audio.transcribe", name: "Transcrever áudio da biblioteca", category: "audio", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "OPENAI_API_KEY") && r2 ? "configured_unverified" : "blocked", executor: "openai-whisper", input: ["assetId"], output: ["text", "model"] },
    { id: "audio.synthesize", name: "Sintetizar fala", category: "audio", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "OPENAI_API_KEY") ? "configured_unverified" : "blocked", executor: "openai-tts", input: ["text", "voice"], output: ["dataUri", "mimeType"] },
    { id: "voice.realtime", name: "Voz em tempo real", category: "audio", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "OPENAI_API_KEY") ? "configured_unverified" : "blocked", executor: "openai-realtime", input: [], output: ["clientSecret", "expiresAt"] },
    { id: "video.submit", name: "Enviar workflow de vídeo", category: "video", method: "POST", endpoint: "/api/tools/execute", availability: comfyEndpoint ? "configured_unverified" : "blocked", executor: "comfyui-video-workflow", input: ["workflow", "confirmed"], output: ["promptId", "state"] },
    { id: "video.status", name: "Acompanhar workflow de vídeo", category: "video", method: "POST", endpoint: "/api/tools/execute", availability: comfyEndpoint ? "configured_unverified" : "blocked", executor: "comfyui-video-history", input: ["promptId"], output: ["state", "outputs"] },
    { id: "video.retrieve", name: "Recuperar saída de vídeo", category: "video", method: "POST", endpoint: "/api/tools/execute", availability: comfyEndpoint ? "configured_unverified" : "blocked", executor: "comfyui-video-output", input: ["promptId", "file"], output: ["downloadPath", "file"] },
    { id: "library.upload", name: "Armazenar arquivo na biblioteca", category: "storage", method: "POST multipart", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-storage", input: ["file", "name", "mimeType"], output: ["id", "name", "size"] },
    { id: "library.list", name: "Listar biblioteca", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-storage", input: ["cursor"], output: ["assets", "cursor"] },
    { id: "library.read", name: "Consultar metadados e caminho do arquivo", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-storage", input: ["assetId"], output: ["downloadPath", "metadata"] },
    { id: "library.writetext", name: "Criar documento de texto", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-text-storage", input: ["name", "mimeType", "content"], output: ["id", "name", "size"] },
    { id: "library.readtext", name: "Ler documento de texto", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-text-storage", input: ["assetId"], output: ["content", "mimeType", "size", "etag"] },
    { id: "library.edittext", name: "Editar documento de texto", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-text-storage", input: ["assetId", "content", "expectedEtag"], output: ["id", "name", "mimeType", "size", "etag", "updatedAt"] },
    { id: "library.converttext", name: "Converter documento de texto", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-text-converter", input: ["assetId", "targetMimeType"], output: ["id", "name", "mimeType", "conversion"] },
    { id: "library.delete", name: "Excluir arquivo da biblioteca", category: "storage", method: "POST", endpoint: "/api/tools/execute", availability: r2 ? "available" : "blocked", executor: "r2-storage", input: ["assetId", "confirmed"], output: ["deleted"] },
    { id: "google.status", name: "Estado da conexão Google", category: "integrations", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "GOOGLE_CLIENT_ID") && has(env, "GOOGLE_CLIENT_SECRET") && has(env, "GOOGLE_REDIRECT_URI") && memory ? "configured_unverified" : "blocked", executor: "google-oauth", input: [], output: ["connected", "scopes"] },
    { id: "google.gmail.search", name: "Pesquisar Gmail", category: "integrations", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "GOOGLE_CLIENT_ID") && has(env, "GOOGLE_CLIENT_SECRET") && memory ? "configured_unverified" : "blocked", executor: "gmail-readonly", input: ["query"], output: ["messages"] },
    { id: "google.drive.search", name: "Pesquisar Drive", category: "integrations", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "GOOGLE_CLIENT_ID") && has(env, "GOOGLE_CLIENT_SECRET") && memory ? "configured_unverified" : "blocked", executor: "drive-readonly", input: ["query"], output: ["files"] },
    { id: "mission.run", name: "Orquestrar missão multi-etapas", category: "autonomy", method: "POST", endpoint: "/api/tools/execute", availability: memory ? "available" : "blocked", executor: "mission-orchestrator", input: ["steps"], output: ["steps", "completed"] },
    { id: "mission.resume", name: "Retomar missão interrompida", category: "autonomy", method: "POST", endpoint: "/api/tools/execute", availability: memory ? "available" : "blocked", executor: "mission-checkpoint-recovery", input: ["runId"], output: ["parentRunId", "resumedFromStep", "completed"] },
    { id: "compute.inspect", name: "Diagnóstico de executores", category: "operations", method: "GET", endpoint: "/api/compute/plan", availability: "available", executor: "compute-manager", input: [], output: ["executors", "selectedExecutor", "failoverReady"] },
    { id: "network.fetch", name: "Acesso HTTP autorizado à rede", category: "network", method: "POST", endpoint: "/api/tools/execute", availability: has(env, "NASH_NETWORK_ALLOWED_HOSTS") || (has(env, "NASH_PRIVATE_NETWORK_ALLOWED_HOSTS") && Boolean(env.NASH_PRIVATE_NETWORK)) ? "configured_unverified" : "blocked", executor: "allowlisted-network-fetch", input: ["url"], output: ["scope", "status", "contentType", "body"] },
    { id: "browser.inspect", name: "Navegador headless · leitura de página", category: "browser", method: "POST", endpoint: "/api/tools/execute", availability: browser ? "configured_unverified" : "blocked", executor: "cloudflare-browser-run-quick-action", input: ["url", "confirmed"], output: ["url", "markdown", "browserMsUsed"] },
    { id: "code.sandbox", name: "Executar JavaScript em sandbox isolada", category: "development", method: "POST", endpoint: "/api/tools/execute", availability: env.LOADER && typeof env.LOADER.load === "function" ? "configured_unverified" : "blocked", executor: "cloudflare-dynamic-worker", input: ["code"], output: ["result", "logs", "limits"] },
    { id: "assets.manage", name: "Biblioteca de arquivos", category: "storage", method: "GET|POST|DELETE", endpoint: "/api/assets", availability: r2 ? "available" : "blocked", executor: "r2-storage", input: ["name", "file"], output: ["assets", "metadata"] },
    { id: "google.oauth", name: "Autorização Google", category: "integrations", method: "GET", endpoint: "/api/google/oauth/start", availability: has(env, "GOOGLE_CLIENT_ID") && has(env, "GOOGLE_CLIENT_SECRET") ? "configured_unverified" : "blocked", executor: "google-oauth", input: [], output: ["authorizationUrl"] },
  ];
  const dispatchable = new Set(["browser.inspect", "network.fetch", "code.sandbox", "tasks.manage", "core.plan", "delta.plan", "delta.audit", "compute.inspect", "image.generate", "comfyui.generate", "comfyui.status", "audio.transcribe", "audio.synthesize", "voice.realtime", "video.submit", "video.status", "video.retrieve", "library.upload", "library.list", "library.read", "library.writetext", "library.readtext", "library.edittext", "library.converttext", "library.delete", "google.status", "google.gmail.search", "google.drive.search", "mission.run", "mission.resume"]);
  for (const tool of tools) {
    tool.contractVersion = 1;
    tool.dispatch = dispatchable.has(tool.id) ? "connected" : "not_connected";
  }
  return {
    version: 1,
    contract: "nash-tool-registry",
    tools,
    counts: {
      total: tools.length,
      available: tools.filter(tool => tool.availability === "available").length,
      configuredUnverified: tools.filter(tool => tool.availability === "configured_unverified").length,
      blocked: tools.filter(tool => tool.availability === "blocked").length,
    },
    rule: "A ferramenta só está disponível quando a rota e o executor correspondente existem; configured_unverified exige teste real antes de ser considerada operacional.",
  };
}
