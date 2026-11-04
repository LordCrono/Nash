import { isMcpOAuthConfigured, verifyMcpAccessToken } from "./mcp-auth.js";
import { inspectRepository, proposeRepositoryChange, redactSecrets } from "./evolver.js";

const PROTOCOL_VERSION = "2025-06-18";
const MAX_BODY_BYTES = 12000;
const MAX_MEMORY_CHARS = 8000;
const WRITE_TOOLS = new Set(["nash_memory_write", "nash_memory_clear"]);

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
      description: "Executa uma auditoria somente leitura dos arquivos permitidos do repositório NASH. Não altera arquivos nem cria commits.",
      inputSchema: {
        type: "object",
        properties: { focus: { type: "string", maxLength: 300, description: "Foco opcional da auditoria." } },
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_evolution_propose",
      description: "Gera uma proposta de melhoria do NASH para revisão humana. Não altera arquivos, não cria commits e não publica código.",
      inputSchema: {
        type: "object",
        properties: { goal: { type: "string", minLength: 1, maxLength: 500, description: "Objetivo da melhoria." } },
        required: ["goal"],
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:read"] }] },
    },
    {
      name: "nash_memory_write",
      description: "Salva ou substitui a memória persistente do proprietário. Exige expectedVersion atual; rejeita conteúdo semelhante a credenciais.",
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string", minLength: 1, maxLength: MAX_MEMORY_CHARS },
          expectedVersion: { type: "integer", minimum: 0 },
        },
        required: ["content", "expectedVersion"],
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:write"] }] },
    },
    {
      name: "nash_memory_clear",
      description: "Apaga a memória persistente do proprietário. Exige a versão atual para evitar apagar alterações recentes.",
      inputSchema: {
        type: "object",
        properties: { expectedVersion: { type: "integer", minimum: 0 } },
        required: ["expectedVersion"],
        additionalProperties: false,
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["nash:write"] }] },
    },
  ];
}
async function invoke(name, args, env, request) {
  if (name === "nash_health") {
    return {
      status: "online",
      aiConfigured: Boolean(env.AI),
      authConfigured: typeof env.NASH_LOGIN_PASSWORD === "string" && env.NASH_LOGIN_PASSWORD.length >= 12 &&
        typeof env.NASH_SESSION_SECRET === "string" && env.NASH_SESSION_SECRET.length >= 32,
      memoryConfigured: Boolean(env.NASH_MEMORY),
      oauthConfigured: isMcpOAuthConfigured(env),
      mode: "scoped-read-write",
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
  if (name === "nash_evolution_propose") {
    if (!env.LOGIN_RATE_LIMITER) throw new Error("O controle de frequência não está configurado.");
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const limit = await env.LOGIN_RATE_LIMITER.limit({ key: "nash-mcp-evolver:" + clientIp });
    if (!limit.success) throw new Error("Muitas propostas MCP em sequência. Aguarde um minuto.");
    const goal = typeof args?.goal === "string" ? args.goal.trim() : "";
    if (!goal || goal.length > 500) throw new Error("Informe um objetivo de até 500 caracteres.");
    const result = await proposeRepositoryChange(env, goal);
    if (result.error) throw new Error(result.error);
    return result;
  }
  if (WRITE_TOOLS.has(name)) {
    if (!env.NASH_MEMORY) throw new Error("A memória persistente não está configurada neste ambiente.");
    if (!env.LOGIN_RATE_LIMITER) throw new Error("O controle de frequência não está configurado.");
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const limit = await env.LOGIN_RATE_LIMITER.limit({ key: "nash-mcp-memory:" + clientIp });
    if (!limit.success) throw new Error("Muitas operações MCP de memória. Aguarde um minuto.");
    if (!Number.isSafeInteger(args?.expectedVersion) || args.expectedVersion < 0) {
      throw new Error("expectedVersion deve ser a versão atual da memória.");
    }
    let method = "PUT";
    let body;
    if (name === "nash_memory_write") {
      if (typeof args.content !== "string" || !args.content.trim() || args.content.trim().length > MAX_MEMORY_CHARS) {
        throw new Error("A memória deve conter entre 1 e 8.000 caracteres.");
      }
      if (redactSecrets(args.content) !== args.content) throw new Error("O conteúdo parece conter uma credencial. Não salve senhas, tokens ou chaves.");
      body = { content: args.content.trim(), expectedVersion: args.expectedVersion };
    } else {
      method = "DELETE";
      body = { expectedVersion: args.expectedVersion };
    }
    const id = env.NASH_MEMORY.idFromName("nash-owner-memory");
    const stub = env.NASH_MEMORY.get(id);
    const response = await stub.fetch("https://nash-memory.internal/memory", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "A operação de memória falhou.");
    return result;
  }
  throw new Error("Ferramenta não encontrada.");
}

export async function handleMcp(request, env, fetcher = fetch) {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const oauthConfigured = isMcpOAuthConfigured(env);
  const fallbackTokenConfigured = typeof env.NASH_MCP_TOKEN === "string" &&
    env.NASH_MCP_TOKEN.length >= 32;
  if (!oauthConfigured && !fallbackTokenConfigured) {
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
  let authenticated = false;
  const requestedTool = message.params?.name;
  const requiredScope = message.method === "tools/call" && WRITE_TOOLS.has(requestedTool)
    ? "nash:write" : "nash:read";
  if (oauthConfigured) {
    authenticated = bearer ? await verifyMcpAccessToken(bearer, env, fetcher, requiredScope) : false;
  } else {
    authenticated = requiredScope === "nash:read" && fallbackTokenConfigured && equalSecret(bearer, env.NASH_MCP_TOKEN);
  }
  if (!authenticated) {
    const resourceMetadata = env.NASH_MCP_PUBLIC_URL
      ? env.NASH_MCP_PUBLIC_URL.replace(/\/$/, "") + "/.well-known/oauth-protected-resource"
      : new URL("/.well-known/oauth-protected-resource", request.url).toString();
    const challenge = 'Bearer resource_metadata="' + resourceMetadata +
      '", scope="' + requiredScope + '", error="insufficient_scope", error_description="Authentication required"';
    if (message.method === "tools/call" && id !== undefined) {
      return rpc(id, {
        content: [{ type: "text", text: "Autenticação necessária para usar esta ferramenta." }],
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
      serverInfo: { name: "nash-personal-assistant", version: "0.2.0" },
      instructions: "NASH MCP oferece leitura de estado, memória e auditoria; pode salvar ou apagar a memória somente com escopo nash:write e versão esperada. Propostas de evolução nunca aplicam código nem publicam deploys. Não há ferramenta para alterar produção.",
    });
  }
  if (message.method === "ping") return rpc(id, {});
  if (message.method === "tools/list") return rpc(id, { tools: tools() });
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments || {};
    try {
      const result = await invoke(name, args, env, request);
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false });
    } catch (error) {
      const result = { content: [{ type: "text", text: error instanceof Error ? error.message : "Falha ao executar ferramenta." }], isError: true };
      return rpc(id, result);
    }
  }
  if (id === undefined) return new Response(null, { status: 202 });
  return rpcError(id, -32601, "Method not found");
}
