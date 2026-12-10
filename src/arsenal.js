import { isNeonAuthConfigured } from "./neon-auth.js";

const has = (env, key) => typeof env?.[key] === "string" && env[key].trim().length > 0;
const callable = (value, method) => Boolean(value && typeof value[method] === "function");

const PROVIDER_KEYS = [
  ["openrouter", "OPENROUTER_API_KEY"],
  ["groq", "GROQ_API_KEY"],
  ["gemini", "GEMINI_API_KEY"],
  ["openai", "OPENAI_API_KEY"],
  ["claude", "ANTHROPIC_API_KEY"],
  ["deepseek", "DEEPSEEK_API_KEY"],
];

const definitions = [
  ["01", "Autenticação e sessão", "security", "auth.session", "login", "Sessão assinada e validação de acesso."],
  ["02", "Chat com NASH", "intelligence", "chat.reply", "chat", "Conversa com histórico e roteamento de inferência."],
  ["03", "Motor Cloudflare AI", "intelligence", "ai.cloudflare", "workers-ai", "Inferência gerenciada via binding AI."],
  ["04", "Múltiplos provedores de IA", "intelligence", "ai.providers", "inference-router", "Adaptadores para provedores externos autorizados."],
  ["05", "Pesquisa pública na web", "research", "search.google", "gemini-search", "Pesquisa pública via ferramenta Google Search do Gemini."],
  ["06", "Entrada por voz", "audio", "voice.input", "browser-speech-recognition", "Reconhecimento de fala fornecido pelo navegador/dispositivo."],
  ["07", "Respostas faladas", "audio", "voice.output", "browser-speech-synthesis", "Síntese de fala fornecida pelo navegador/dispositivo."],
  ["08", "PWA instalável", "interface", "pwa.install", "service-worker", "Aplicativo web instalável e shell offline."],
  ["09", "Geração de imagens", "creative", "image.generate", "comfyui-first", "ComfyUI primeiro; FLUX/Workers AI somente com consentimento por geração."],
  ["10", "Download e compartilhamento", "creative", "image.export", "browser-download-share", "Exportação local de mídia gerada."],
  ["11", "Memória persistente", "memory", "memory.persistent", "durable-object", "Memória do proprietário persistida em SQLite."],
  ["12", "Diário de aprendizagem", "memory", "memory.journal", "durable-object", "Registros de estudo persistidos."],
  ["13", "Fila persistente", "autonomy", "tasks.queue", "durable-object", "Fila durável de tarefas com estados."],
  ["14", "Executor de tarefas textuais", "autonomy", "tasks.text", "workers-ai-or-authorized-provider", "Execução de tarefas textuais com motor conectado."],
  ["15", "Retry, cancelamento e leases", "autonomy", "tasks.reliability", "durable-object-alarm", "Retentativas limitadas, cancelamento e expiração de lease."],
  ["16", "Inspeção de repositório", "development", "evolution.inspect", "github-read", "Leitura e auditoria de arquivos autorizados."],
  ["17", "Propostas de evolução de código", "development", "evolution.propose", "evolver", "Geração de propostas limitadas por allowlist."],
  ["18", "Conselho multi-modelo", "intelligence", "evolution.council", "multi-provider-review", "Revisão de propostas por mais de um modelo."],
  ["19", "Diagnóstico e recuperação supervisionada", "operations", "recovery.supervised", "recovery-engine", "Classificação de falhas e plano de recuperação."],
  ["20", "MCP e OAuth", "integrations", "mcp.oauth", "mcp-streamable-http", "Servidor MCP com validação OAuth quando configurado."],
  ["21", "Registro de capacidades e API", "operations", "capabilities.registry", "tool-registry", "Inventário autenticado de ferramentas e dependências."],
  ["22", "GitHub Actions e PRs de evolução", "development", "evolution.github-pr", "github-actions-oidc", "Workflow de evolução supervisionada e PR draft."],
  ["23", "Compute Manager e conectividade", "compute", "compute.manager", "compute-planner-and-network", "Diagnóstico de executores, acesso público por allowlist e rede privada por VPC autorizado; despacho universal ainda parcial."],
  ["24", "Executor ComfyUI", "creative", "compute.comfyui", "comfyui", "Workflows de imagem/mídia via endpoint autorizado."],
  ["25", "Runtime Google Colab", "compute", "compute.colab", "colab-session-bridge", "Sessão manual e temporária; ponte remota ainda não integrada."],
  ["26", "Geração de vídeo", "creative", "video.generate", "comfyui-video-workflow", "Workflows de vídeo dependem de nós/modelos instalados."],
  ["27", "Biblioteca persistente R2", "storage", "storage.r2", "cloudflare-r2", "Upload, listagem, leitura e exclusão de arquivos."],
  ["28", "Google OAuth, Gmail e Drive", "integrations", "google.private-data", "google-oauth-readonly", "Acesso privado somente após OAuth e escopos autorizados."],
  ["29", "Histórico integral de conversas", "memory", "conversation.archive", "durable-conversation-archive", "Arquivo paginado de turnos e conversas."],
  ["30", "Voz em tempo real", "audio", "voice.realtime", "openai-realtime-webrtc", "Sessão WebRTC com token efêmero de provedor."],
  ["31", "Checkpoint e retomada", "autonomy", "tasks.checkpoint-resume", "durable-job-checkpoints", "Retomada de trabalho parcial; atualmente limitada a checkpoints de resultado."],
  ["32", "Controle de navegador, sistema e apps", "automation", "browser.system.control", "computer-use-runtime", "Ainda não há executor de controle de interface/dispositivo conectado."],
  ["33", "Failover entre executores GPU", "compute", "compute.gpu-failover", "multi-gpu-comfyui", "Troca entre endpoints GPU independentes e saudáveis."],
];

export function buildNashArsenal(env = {}, computePlan = null) {
  const providers = PROVIDER_KEYS.filter(([, key]) => has(env, key)).map(([name]) => name);
  const ai = callable(env.AI, "run");
  const memory = callable(env.NASH_MEMORY, "get");
  const r2 = ["put", "get", "list", "delete"].every(method => callable(env.NASH_R2, method));
  const comfy = computePlan?.executors?.find(item => item.id === "comfyui");
  const comfySecondary = computePlan?.executors?.find(item => item.id === "comfyui-secondary");
  const comfyReady = Boolean(comfy?.canExecuteNow);
  const comfySecondaryReady = Boolean(comfySecondary?.canExecuteNow);
  const googleOAuth = has(env, "GOOGLE_CLIENT_ID") && has(env, "GOOGLE_CLIENT_SECRET") && has(env, "GOOGLE_REDIRECT_URI");
  const mcpOAuth = has(env, "NASH_MCP_PUBLIC_URL") && has(env, "NASH_OAUTH_ISSUER") && has(env, "NASH_MCP_AUDIENCE");
  const githubRead = has(env, "GITHUB_READ_TOKEN") || has(env, "GITHUB_EVOLUTION_TOKEN");
  const githubWrite = has(env, "GITHUB_EVOLUTION_TOKEN");
  const externalChat = providers.length > 0;
  const multiModel = Number(ai) + providers.length >= 2;
  const states = {
    "auth.session": [isNeonAuthConfigured(env) ? "available" : "blocked", "Sessão do proprietário via Neon Managed Auth; exige autenticação Neon e memória persistente."],
    "chat.reply": [ai || externalChat ? "configured_unverified" : "blocked", "Há um motor configurado; disponibilidade, saldo e quota precisam ser confirmados por chamada real."],
    "ai.cloudflare": [ai ? "configured_unverified" : "blocked", "Binding presente; disponibilidade do modelo e quota do Workers AI só são confirmadas por inferência real."],
    "ai.providers": [externalChat ? "configured_unverified" : "blocked", "Chaves presentes não comprovam modelo válido, saldo ou cota disponível."],
    "search.google": [has(env, "GEMINI_API_KEY") ? "configured_unverified" : "blocked", "Pesquisa Google pública requer Gemini e suporte da ferramenta Search."],
    "voice.input": ["browser_dependent", "Reconhecimento depende do navegador e das permissões do microfone."],
    "voice.output": ["browser_dependent", "Síntese depende das vozes instaladas no navegador/dispositivo."],
    "pwa.install": ["available", "A instalação depende dos recursos do navegador e do sistema operacional."],
    "image.generate": [ai || (comfyReady && has(env, "COMFYUI_CHECKPOINT")) ? "configured_unverified" : "blocked", "ComfyUI é tentado primeiro; FLUX exige consentimento explícito por geração. Quota e execução real ainda precisam de validação."],
    "image.export": ["available", "Download local funciona no navegador; compartilhamento depende do suporte do dispositivo."],
    "memory.persistent": [memory ? "available" : "blocked", "Requer binding Durable Object."],
    "memory.journal": [memory ? "available" : "blocked", "Diário persistido no Durable Object."],
    "tasks.queue": [memory ? "available" : "blocked", "Fila persistida no Durable Object."],
    "tasks.text": [memory && (ai || externalChat) ? "configured_unverified" : "blocked", "Fila e motor estão configurados; a execução depende da disponibilidade e quota do motor."],
    "tasks.reliability": [memory ? "available" : "blocked", "Retries, cancelamento e leases existem; a execução ainda é textual."],
    "evolution.inspect": [githubRead ? "configured_unverified" : "blocked", "Inspeção requer credencial de leitura GitHub e chamada real validada."],
    "evolution.propose": [githubWrite ? "configured_unverified" : "blocked", "Propostas requerem integração GitHub autorizada."],
    "evolution.council": [multiModel ? "configured_unverified" : "partial", "Conselho multi-modelo está no fluxo de evolução; depende de motores independentes."],
    "recovery.supervised": ["available", "Diagnóstico não contorna permissões nem aplica mudanças irreversíveis."],
    "mcp.oauth": [mcpOAuth || has(env, "NASH_MCP_TOKEN") ? "configured_unverified" : "blocked", "A configuração precisa passar por handshake OAuth/MCP real."],
    "capabilities.registry": ["available", "Registro autenticado de ferramentas disponível em /api/tools."],
    "evolution.github-pr": [githubWrite ? "configured_unverified" : "blocked", "Workflow requer OIDC, permissões GitHub e validação de PR draft."],
    "compute.manager": ["partial", "Inventaria executores e oferece fetch HTTP GET por allowlist; redes privadas exigem binding VPC e hosts explicitamente autorizados. Despacho universal e recuperação multi-runtime seguem parciais."],
    "compute.comfyui": [comfyReady ? "available" : has(env, "COMFYUI_BASE_URL") ? "configured_unverified" : "blocked", "Disponibilidade só é confirmada por health check autenticado."],
    "compute.colab": ["manual_session_only", "Colab não é servidor permanente e ainda não participa do despacho automático."],
    "video.generate": [comfyReady && has(env, "COMFYUI_API_TOKEN") ? "configured_unverified" : "blocked", "Exige workflow e nós de vídeo compatíveis instalados no ComfyUI."],
    "storage.r2": [r2 ? "available" : "blocked", "Requer binding R2 com put/get/list/delete."],
    "google.private-data": [googleOAuth && memory ? "configured_unverified" : "blocked", "Gmail/Drive exigem OAuth, consentimento e tokens armazenados com segurança."],
    "conversation.archive": [memory ? "available" : "blocked", "Arquivo de turnos paginado separado da memória de perfil."],
    "voice.realtime": [has(env, "OPENAI_API_KEY") ? "configured_unverified" : "blocked", "A sessão depende de credencial, modelo Realtime e quota do provedor."],
    "tasks.checkpoint-resume": [memory ? "partial" : "blocked", "Checkpoint atual retoma o resultado salvo; não restaura qualquer processo arbitrário no meio."],
    "browser.system.control": ["not_implemented", "Não existe executor conectado para controlar navegador, sistema operacional ou apps."],
    "compute.gpu-failover": [computePlan?.gpuFailoverReady ? "available" : "blocked", "Exige dois endpoints ComfyUI independentes e saudáveis."],
  };

  const capabilities = definitions.map(([number, name, category, id, executor, description]) => {
    const [status, reason] = states[id] || ["not_implemented", "Sem avaliação de disponibilidade."];
    return { number, id, name, category, executor, status, reason, description };
  });
  const counts = Object.fromEntries(["available", "configured_unverified", "browser_dependent", "manual_session_only", "partial", "blocked", "not_implemented"].map(status => [
    status, capabilities.filter(item => item.status === status).length,
  ]));
  return {
    version: 1,
    total: capabilities.length,
    counts,
    capabilities,
    policy: {
      noQuotaBypass: true,
      noAccountRotation: true,
      paidExecutionRequiresExplicitApproval: true,
      secretsNeverReturned: true,
    },
    generatedAt: new Date().toISOString(),
  };
}
