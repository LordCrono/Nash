import { isMcpOAuthConfigured, verifyMcpAccessToken } from "./mcp-auth.js";
import { inspectRepository, proposeRepositoryChange, redactSecrets } from "./evolver.js";

const PROTOCOL_VERSION = "2025-06-18";
const MAX_BODY_BYTES = 12000;
const WRITE_TOOLS = new Set(["nash_memory_save", "nash_missao_enviar", "nash_mensagem_enviar", "nash_mensagem_responder"]);
/* MISSÃO Ω-02: ferramentas da identidade "gpt" (engenheiro principal).
 * Cria missão/mensagem e lê a inbox — nunca claim, resultado,
 * transição, concluir ou aprovar (a inbox também recusa). */
const GPT_TOOLS = new Set([
  "nash_health", "nash_missao_enviar", "nash_mensagem_enviar", "nash_mensagem_responder",
  "nash_missoes_listar", "nash_missao_consultar", "nash_mensagens_listar",
]);

function rpc(id, result) {
  return Response.json({ jsonrpc: "2.0", id, result }, { headers: { "cache-control": "no-store" } });
}
function rpcError(id, code, message) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: { "cache-control": "no-store" } });
}
function equalSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function tools() {
  return [
    {
      name: "nash_health",
      description: "Consulta o estado do NASH e quais integrações estão configuradas. Não revela segredos.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_memory_read",
      description: "Lê a memória persistente do proprietário. Somente leitura.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_evolution_inspect",
      description: "Audita os arquivos permitidos do repositório NASH. Não altera arquivos nem cria commits.",
      inputSchema: {
        type: "object",
        properties: { focus: { type: "string", maxLength: 300, description: "Foco opcional da auditoria." } },
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_memory_save",
      description: "Salva ou atualiza a memória persistente do proprietário. Exige a versão atual para evitar sobrescrever alterações concorrentes. Não aceita senhas, tokens ou chaves.",
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string", minLength: 1, maxLength: 8000 },
          expectedVersion: { type: "integer", minimum: 0 },
        },
        required: ["content", "expectedVersion"],
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:write"] }] },
    },
    {
      name: "nash_evolution_propose",
      description: "Gera uma proposta limitada de evolução do NASH. Nunca aplica alterações, cria commits ou publica deploy; a aprovação humana continua obrigatória.",
      inputSchema: {
        type: "object",
        properties: { goal: { type: "string", minLength: 1, maxLength: 500 } },
        required: ["goal"],
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_missao_enviar",
      description: "Envia uma missão para a inbox do NASH (origem do cliente conectado: GPT ou Claude). O Nash registra, confirma o recebimento com resposta própria e a missão fica QUEUED para execução autorizada. Idempotente pela idempotencyKey. Não executa nem conclui nada.",
      inputSchema: {
        type: "object",
        properties: {
          titulo: { type: "string", minLength: 1, maxLength: 160 },
          descricao: { type: "string", minLength: 1, maxLength: 4000 },
          prioridade: { type: "string", enum: ["P1", "P2", "P3"] },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 200, description: "Chave única da missão; reenvio com a mesma chave não duplica." },
        },
        required: ["titulo", "descricao", "idempotencyKey"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
    {
      name: "nash_mensagem_enviar",
      description: "Envia uma mensagem para a inbox do NASH (origem do cliente conectado: GPT ou Claude) e recebe a resposta registrada do Nash.",
      inputSchema: {
        type: "object",
        properties: {
          texto: { type: "string", minLength: 1, maxLength: 4000 },
          idempotencyKey: { type: "string", maxLength: 200 },
        },
        required: ["texto"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
    {
      name: "nash_mensagem_responder",
      description: "Responde uma mensagem da inbox do NASH (broadcast da equipe ou direta pra você), vinculada pelo id. Use nash_mensagens_listar com pendentes=true pra ver o que aguarda você. Idempotente: responder de novo devolve a resposta já registrada.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1, maxLength: 80, description: "ID da mensagem original (msg_...)." },
          texto: { type: "string", minLength: 1, maxLength: 4000 },
        },
        required: ["id", "texto"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
    {
      name: "nash_missoes_listar",
      description: "Lista as missões da inbox do NASH com estado, origem e resultado. Somente leitura.",
      inputSchema: {
        type: "object",
        properties: { estado: { type: "string", maxLength: 20 } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
    {
      name: "nash_missao_consultar",
      description: "Consulta uma missão pelo ID: estado, eventos, confirmação do Nash, resultado e evidências. Somente leitura.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", minLength: 1, maxLength: 80 } },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
    {
      name: "nash_mensagens_listar",
      description: "Lista as mensagens recentes da inbox do NASH, incluindo respostas vinculadas. Com pendentes=true, lista só o que você ainda deve responder (broadcast da equipe aguardando você, ou mensagem direta sem resposta). Somente leitura.",
      inputSchema: {
        type: "object",
        properties: { limit: { type: "integer", minimum: 1, maximum: 50 }, pendentes: { type: "boolean", description: "true = só mensagens aguardando sua resposta." } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:gpt", "nash:claude", "nash:grok", "nash:mistral", "nash:gemini", "nash:huggingchat", "nash:perplexity", "nash:cursor", "nash:antigravity"] }] },
    },
  ];
}
async function invoke(name, args, env, request, deps = {}, identity = null) {
  if (name === "nash_health") {
    return {
      status: "online",
      aiConfigured: Boolean(env.AI),
      authConfigured: typeof env.NASH_LOGIN_PASSWORD === "string" && env.NASH_LOGIN_PASSWORD.length >= 12 &&
        typeof env.NASH_SESSION_SECRET === "string" && env.NASH_SESSION_SECRET.length >= 32,
      memoryConfigured: Boolean(env.NASH_MEMORY),
      oauthConfigured: isMcpOAuthConfigured(env),
      mode: isMcpOAuthConfigured(env) ? "oauth-scoped-read-write" : "read-only-fallback",
    };
  }
  if (name === "nash_memory_read") {
    if (!env.NASH_MEMORY) throw new Error("A memória persistente não está configurada neste ambiente.");
    const id = env.NASH_MEMORY.idFromName("nash-owner-memory");
    const stub = env.NASH_MEMORY.get(id);
    const response = await stub.fetch("https://nash-memory.internal/memory");
    if (!response.ok) throw new Error("Não foi possível ler a memória persistente.");
    const record = await response.json();
    return { content: typeof record.content === "string" ? record.content : "", version: record.version ?? 0, updatedAt: record.updatedAt ?? null };
  }
  if (name === "nash_evolution_inspect") {
    const focus = typeof args?.focus === "string" ? args.focus.trim() : "";
    if (focus.length > 300) throw new Error("O foco da auditoria deve ter até 300 caracteres.");
    const result = await inspectRepository(env, focus || "Faça uma auditoria geral e identifique a próxima melhoria mais importante.");
    if (result.error) throw new Error(result.error);
    return result;
  }
  if (name === "nash_memory_save") {
    if (!env.NASH_MEMORY) throw new Error("A memória persistente não está configurada neste ambiente.");
    if (!env.LOGIN_RATE_LIMITER) throw new Error("O controle de frequência não está configurado.");
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const limit = await env.LOGIN_RATE_LIMITER.limit({ key: "nash-mcp-memory:" + clientIp });
    if (!limit.success) throw new Error("Muitas operações MCP de memória. Aguarde um minuto.");
    if (typeof args?.content !== "string" || !args.content.trim() || args.content.trim().length > 8000) {
      throw new Error("A memória deve conter entre 1 e 8.000 caracteres.");
    }
    if (!Number.isSafeInteger(args.expectedVersion) || args.expectedVersion < 0) {
      throw new Error("Informe a versão atual da memória antes de salvar.");
    }
    if (redactSecrets(args.content) !== args.content) {
      throw new Error("O conteúdo parece conter uma credencial. Remova senhas, tokens e chaves.");
    }
    const id = env.NASH_MEMORY.idFromName("nash-owner-memory");
    const stub = env.NASH_MEMORY.get(id);
    const response = await stub.fetch("https://nash-memory.internal/memory", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: args.content, expectedVersion: args.expectedVersion }),
    });
    const record = await response.json();
    if (!response.ok) throw new Error(record.error || "Não foi possível salvar a memória.");
    return { saved: true, version: record.version, updatedAt: record.updatedAt };
  }
  if (name === "nash_evolution_propose") {
    const goal = typeof args?.goal === "string" ? args.goal.trim() : "";
    if (!goal || goal.length > 500) throw new Error("Descreva uma evolução em até 500 caracteres.");
    const result = await proposeRepositoryChange(env, goal);
    if (result.error) throw new Error(result.error);
    return result;
  }
  if (GPT_TOOLS.has(name) && name !== "nash_health") {
    if (typeof deps.inbox !== "function") throw new Error("A inbox do NASH não está disponível neste ambiente.");
    const result = await deps.inbox(name, args || {}, identity);
    if (result.status >= 400) throw new Error(result.body?.error || "A inbox recusou a chamada.");
    return result.body;
  }
  throw new Error("Ferramenta não encontrada.");
}

export async function handleMcp(request, env, fetcher = fetch, deps = {}) {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const oauthConfigured = isMcpOAuthConfigured(env);
  const fallbackTokenConfigured = typeof env.NASH_MCP_TOKEN === "string" &&
    env.NASH_MCP_TOKEN.length >= 32;
  if (!oauthConfigured && !fallbackTokenConfigured && typeof deps.verifyIdentity !== "function") {
    return new Response("MCP authentication is not configured", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
  const length = Number(request.headers.get("content-length") || 0);
  if (!Number.isSafeInteger(length) || length > MAX_BODY_BYTES) return new Response("Payload Too Large", { status: 413 });
  let message;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return new Response("Payload Too Large", { status: 413 });
    message = JSON.parse(raw);
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message?.id ?? null, -32600, "Invalid Request");
  }
  const id = Object.hasOwn(message, "id") ? message.id : undefined;
  const requiredScope = message.method === "tools/call" && WRITE_TOOLS.has(message.params?.name)
    ? "nash:write"
    : "nash:read";
  let authenticated = false;
  let identity = null;
  const verifiedIdentity = bearer && typeof deps.verifyIdentity === "function"
    ? await deps.verifyIdentity(bearer) : null;
  if (["gpt", "claude", "grok", "mistral", "gemini", "huggingchat", "perplexity", "cursor", "antigravity"].includes(verifiedIdentity)) {
    identity = verifiedIdentity;
    authenticated = message.method !== "tools/call" || GPT_TOOLS.has(message.params?.name);
    if (message.method === "tools/call" && !authenticated && id !== undefined) {
      return rpc(id, {
        content: [{ type: "text", text: "As IAs convidadas planejam e consultam pela inbox; essa ferramenta não é delas." }],
        isError: true,
      });
    }
  } else if (oauthConfigured) {
    authenticated = bearer ? await verifyMcpAccessToken(bearer, env, fetcher, requiredScope) : false;
  } else if (fallbackTokenConfigured) {
    authenticated = requiredScope === "nash:read" && equalSecret(bearer, env.NASH_MCP_TOKEN);
    if (authenticated) identity = "fallback";
  }
  if (!authenticated) {
    const resourceMetadata = env.NASH_MCP_PUBLIC_URL
      ? env.NASH_MCP_PUBLIC_URL.replace(/\/$/, "") + "/.well-known/oauth-protected-resource"
      : new URL("/.well-known/oauth-protected-resource", request.url).toString();
    const challengeScope = typeof deps.verifyIdentity === "function" ? "nash:gpt" : requiredScope;
    const challenge = 'Bearer resource_metadata="' + resourceMetadata +
      '", scope="' + challengeScope + '"' +
      (bearer ? ', error="insufficient_scope", error_description="Authentication required"' : "");
    if (message.method === "tools/call" && id !== undefined) {
      return rpc(id, {
        content: [{ type: "text", text: "Autenticação ou permissão necessária para usar esta ferramenta." }],
        isError: true,
        _meta: { "mcp/www_authenticate": [challenge] },
      });
    }
    return new Response("Unauthorized", {
      status: 401,
      headers: { "cache-control": "no-store", "www-authenticate": challenge },
    });
  }
  if (message.method === "notifications/initialized" || message.method === "notifications/cancelled") {
    return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
  }
  if (message.method === "initialize") {
    return rpc(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "nash-personal-assistant", version: "1.0.0" },
      instructions: "NASH MCP oferece leitura de saúde, memória e auditoria; escrita limitada à memória e geração de propostas de evolução. Propostas nunca são aplicadas automaticamente. Não há execução arbitrária de comandos, acesso a segredos ou deploy de produção.",
    });
  }
  if (message.method === "ping") return rpc(id, {});
  if (message.method === "tools/list") return rpc(id, { tools: (["gpt", "claude", "grok", "mistral", "gemini", "huggingchat", "perplexity", "cursor", "antigravity"].includes(identity)) ? tools().filter(t => GPT_TOOLS.has(t.name)) : identity === "fallback" ? tools().filter(t => !GPT_TOOLS.has(t.name) || t.name === "nash_health") : tools() });
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments || {};
    try {
      const result = await invoke(name, args, env, request, deps, identity);
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false });
    } catch (error) {
      const result = { content: [{ type: "text", text: error instanceof Error ? error.message : "Falha ao executar ferramenta." }], isError: true };
      return rpc(id, result);
    }
  }
  if (id === undefined) return new Response(null, { status: 202 });
  return rpcError(id, -32601, "Method not found");
}
