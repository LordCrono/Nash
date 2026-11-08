export const COLAB_MCP_ENDPOINT = "https://colaboratory.googleapis.com/mcp";
export const COLAB_API_BASE = "https://colaboratory.googleapis.com/v1beta";
export const COLAB_REQUIRED_SCOPE = "https://www.googleapis.com/auth/colaboratory";
export const COLAB_MAX_CODE_CHARS = 12000;
export const COLAB_MAX_OUTPUT_BYTES = 12 * 1024 * 1024;

const COLAB_TOOLS = new Set([
  "get_subscription", "list_runtime_specs", "list_runtimes", "get_runtime",
  "create_runtime", "create_session", "list_sessions", "execute_code",
  "delete_session", "delete_runtime",
]);

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function toolError(payload) {
  if (payload?.error) {
    const message = typeof payload.error.message === "string" ? payload.error.message : "Colab API returned an error.";
    return new Error(message.slice(0, 500));
  }
  const result = payload?.result;
  if (result?.isError) {
    const message = Array.isArray(result.content)
      ? result.content.filter(item => item?.type === "text").map(item => item.text || "").join("\n")
      : "";
    return new Error((message || "Colab MCP tool returned an error.").slice(0, 500));
  }
  return null;
}

export function parseColabMcpResponse(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("Colab MCP returned an empty response.");
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    const blocks = raw.split(/\r?\n\r?\n/);
    let finalMessage = null;
    for (const block of blocks) {
      const data = block.split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trim())
        .join("\n");
      if (!data || data === "[DONE]") continue;
      try {
        const candidate = JSON.parse(data);
        if (candidate?.result || candidate?.error) finalMessage = candidate;
      } catch {}
    }
    payload = finalMessage;
  }
  if (!payload || typeof payload !== "object") throw new Error("Colab MCP response format is invalid.");
  const error = toolError(payload);
  if (error) throw error;
  const result = payload.result || payload;
  const structured = result.structuredContent || result.structured_content || null;
  const text = Array.isArray(result.content)
    ? result.content.filter(item => item?.type === "text").map(item => item.text || "").join("\n")
    : "";
  return { structured, text, outputTruncated: Boolean(structured?.outputTruncated || structured?.output_truncated) };
}

export async function callColabMcpTool(accessToken, name, args = {}, options = {}) {
  if (typeof accessToken !== "string" || accessToken.length < 20 || /\s/.test(accessToken)) {
    throw new Error("A autorização Colab não está disponível.");
  }
  if (!COLAB_TOOLS.has(name)) throw new Error("Ferramenta Colab não permitida.");
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Argumentos Colab inválidos.");
  const fetchImpl = options.fetchImpl || fetch;
  const requestId = options.requestId || crypto.randomUUID();
  const response = await fetchImpl(COLAB_MCP_ENDPOINT, {
    method: "POST",
    headers: {
      authorization: "Bearer " + accessToken,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: requestId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) throw new Error("Colab API indisponível (HTTP " + response.status + ").");
  return parseColabMcpResponse(await response.text());
}

export async function getColabSubscription(accessToken, options = {}) {
  const result = await callColabMcpTool(accessToken, "get_subscription", {}, options);
  const tier = result.structured?.tier || result.structured?.subscription?.tier || "";
  return { ...result, tier };
}

export async function listColabRuntimeSpecs(accessToken, options = {}) {
  const result = await callColabMcpTool(accessToken, "list_runtime_specs", {}, options);
  const specs = result.structured?.runtimeSpecs || result.structured?.runtime_specs || [];
  return { ...result, specs: Array.isArray(specs) ? specs : [] };
}

export async function getColabRuntime(accessToken, runtimeName, options = {}) {
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]+$/.test(runtimeName)) throw new Error("Runtime Colab inválido.");
  const result = await callColabMcpTool(accessToken, "get_runtime", { name: runtimeName }, options);
  return result.structured?.runtime || result.structured || null;
}

export async function listColabRuntimes(accessToken, options = {}) {
  const result = await callColabMcpTool(accessToken, "list_runtimes", {}, options);
  const runtimes = result.structured?.runtimes || [];
  return { ...result, runtimes: Array.isArray(runtimes) ? runtimes : [] };
}

export async function listColabSessions(accessToken, runtimeName, options = {}) {
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]+$/.test(runtimeName)) {
    throw new Error("Runtime Colab inválido.");
  }
  const result = await callColabMcpTool(accessToken, "list_sessions", { parent: runtimeName }, options);
  const sessions = result.structured?.sessions || [];
  return { ...result, sessions: Array.isArray(sessions) ? sessions : [] };
}

export function selectEligibleGpuSpec(specs, preference = ["T4", "L4", "A100"]) {
  if (!Array.isArray(specs)) return null;
  const eligible = specs.filter(item =>
    item?.eligible === true &&
    item?.key?.variant === "VARIANT_GPU" &&
    typeof item?.key?.accelerator === "string" &&
    ["SHAPE_STANDARD", "SHAPE_HIGHMEM"].includes(item?.key?.shape)
  );
  for (const accelerator of preference) {
    const match = eligible.find(item => item.key.accelerator.toUpperCase() === accelerator.toUpperCase());
    if (match) return { ...match.key };
  }
  return eligible.length ? { ...eligible[0].key } : null;
}

const COLAB_AUTHORIZATION_BRAND = Symbol("nash-colab-authorization");

function requireColabAuthorization(authorization) {
  if (authorization?.[COLAB_AUTHORIZATION_BRAND] !== true ||
      authorization?.subscriptionVerified !== true ||
      !authorization?.allowed ||
      !["SUBSCRIPTION_TIER_PRO", "SUBSCRIPTION_TIER_PRO_PLUS", "PRO", "PRO_PLUS"].includes(authorization.tier) ||
      authorization.positiveComputeUnitsConfirmed !== true ||
      authorization.userConfirmed !== true) {
    throw new Error("A execução Colab exige assinatura verificada pelo MCP, plano Pro/Pro+, unidades positivas declaradas e confirmação explícita por tarefa.");
  }
}

function requireColabSessionCleanupAuthorization(authorization) {
  if (authorization?.ownedSession !== true && authorization?.userConfirmedSessionDeletion !== true) {
    throw new Error("O encerramento de sessão Colab exige sessão criada pelo NASH ou confirmação explícita do usuário.");
  }
}

function requireColabRuntimeDeletionAuthorization(authorization) {
  if (authorization?.userConfirmedRuntimeDeletion !== true && authorization?.runtimeLimitReached !== true) {
    throw new Error("A exclusão de runtime exige solicitação explícita do usuário ou erro TOO_MANY_ACTIVE_RUNTIMES.");
  }
}

export async function createColabRuntime(accessToken, runtimeSpec, authorization, options = {}) {
  requireColabAuthorization(authorization);
  if (!runtimeSpec || runtimeSpec.variant !== "VARIANT_GPU" ||
      typeof runtimeSpec.accelerator !== "string" ||
      !["SHAPE_STANDARD", "SHAPE_HIGHMEM"].includes(runtimeSpec.shape)) {
    throw new Error("Especificação de runtime GPU inválida.");
  }
  const requestId = options.requestId || crypto.randomUUID();
  if (!isUuid(requestId)) throw new Error("requestId UUID v4 é obrigatório para criação idempotente.");
  return callColabMcpTool(accessToken, "create_runtime", {
    runtime: { runtimeSpec },
    requestId,
    ...(options.runtimeId ? { runtimeId: options.runtimeId } : {}),
  }, options);
}

export function isColabConnectionExpiring(runtime, now = Date.now(), skewMs = 60000) {
  const expiry = runtime?.connectionInfo?.expireTime || runtime?.connection_info?.expireTime ||
    runtime?.connectionInfo?.expire_time || runtime?.connection_info?.expire_time;
  const time = typeof expiry === "string" ? Date.parse(expiry) : NaN;
  return !Number.isFinite(time) || time <= now + skewMs;
}

export function validateColabExecutionAuthorization({ tier, positiveComputeUnitsConfirmed, userConfirmed }) {
  const normalizedTier = typeof tier === "string" ? tier.toUpperCase() : "";
  if (normalizedTier === "SUBSCRIPTION_TIER_FREE" || normalizedTier === "FREE") {
    return { allowed: false, reason: "free_tier_not_allowed_for_external_web_ui" };
  }
  if (!["SUBSCRIPTION_TIER_PRO", "SUBSCRIPTION_TIER_PRO_PLUS", "PRO", "PRO_PLUS"].includes(normalizedTier)) {
    return { allowed: false, reason: "subscription_tier_unverified" };
  }
  if (positiveComputeUnitsConfirmed !== true || userConfirmed !== true) {
    return { allowed: false, reason: "explicit_user_confirmation_required" };
  }
  return {
    allowed: true,
    tier: normalizedTier,
    positiveComputeUnitsConfirmed: true,
    userConfirmed: true,
  };
}

export async function authorizeColabExecution(accessToken, {
  positiveComputeUnitsConfirmed,
  userConfirmed,
} = {}, options = {}) {
  const subscription = await getColabSubscription(accessToken, options);
  const checked = validateColabExecutionAuthorization({
    tier: subscription.tier,
    positiveComputeUnitsConfirmed,
    userConfirmed,
  });
  if (!checked.allowed) return { ...checked, subscription };
  const authorization = {
    ...checked,
    subscriptionVerified: true,
    subscription: subscription.structured?.subscription || { tier: subscription.tier },
  };
  Object.defineProperty(authorization, COLAB_AUTHORIZATION_BRAND, { value: true });
  return authorization;
}

export function buildColabExecutionRequest({ code, session, executionId, authorization }) {
  if (!authorization?.allowed) return { error: "A execução Colab não foi autorizada.", reason: authorization?.reason || "not_authorized" };
  try { requireColabAuthorization(authorization); }
  catch (error) { return { error: error.message, reason: "authorization_unverified" }; }
  if (typeof code !== "string" || !code.trim() || code.length > COLAB_MAX_CODE_CHARS) {
    return { error: "Código vazio ou acima do limite de 12.000 caracteres." };
  }
  if (typeof session !== "string" || !/^runtimes\/[a-z0-9-]+\/sessions\/[a-z0-9-]+$/.test(session)) {
    return { error: "Informe uma sessão Colab válida para permitir retomada segura." };
  }
  if (!isUuid(executionId)) return { error: "executionId UUID v4 é obrigatório para permitir retomada." };
  return {
    authorization,
    request: {
      code,
      session,
      executionId,
    },
  };
}

export async function executeColabCode(accessToken, builtRequest, options = {}) {
  requireColabAuthorization(builtRequest?.authorization);
  const request = builtRequest?.request;
  if (!request || typeof request.code !== "string" || typeof request.session !== "string" || !isUuid(request.executionId)) {
    throw new Error("Solicitação de execução Colab inválida.");
  }
  return callColabMcpTool(accessToken, "execute_code", {
    code: request.code,
    session: request.session,
    executionId: request.executionId,
  }, options);
}

export async function createColabSession(accessToken, runtimeName, sessionId, authorization, options = {}) {
  requireColabAuthorization(authorization);
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]+$/.test(runtimeName)) {
    throw new Error("Runtime Colab inválido.");
  }
  if (sessionId !== undefined && (typeof sessionId !== "string" || !/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(sessionId))) {
    throw new Error("Identificador de sessão Colab inválido.");
  }
  const args = { parent: runtimeName };
  if (sessionId) args.sessionId = sessionId;
  return callColabMcpTool(accessToken, "create_session", args, options);
}

export async function deleteColabSession(accessToken, sessionName, authorization, options = {}) {
  requireColabSessionCleanupAuthorization(authorization);
  if (typeof sessionName !== "string" || !/^runtimes\/[a-z0-9-]+\/sessions\/[a-z0-9-]+$/.test(sessionName)) {
    throw new Error("Sessão Colab inválida.");
  }
  return callColabMcpTool(accessToken, "delete_session", { name: sessionName }, options);
}


export async function deleteColabRuntime(accessToken, runtimeName, authorization, options = {}) {
  requireColabRuntimeDeletionAuthorization(authorization);
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]+$/.test(runtimeName)) {
    throw new Error("Runtime Colab inválido.");
  }
  return callColabMcpTool(accessToken, "delete_runtime", { name: runtimeName }, options);
}
function safeColabOutputPath(value) {
  if (typeof value !== "string") return null;
  const path = value.replace(/^\/+/, "");
  if (!path.startsWith("content/nash-output/")) return null;
  const segments = path.split("/");
  if (segments.some(segment => !segment || segment === "." || segment === ".." || !/^[A-Za-z0-9._-]+$/.test(segment))) return null;
  return segments.map(encodeURIComponent).join("/");
}

export async function fetchColabRuntimeFile(runtime, filePath, options = {}) {
  const runtimeUrl = runtime?.connectionInfo?.url || runtime?.connection_info?.url;
  const proxyToken = runtime?.connectionInfo?.token || runtime?.connection_info?.token;
  if (typeof runtimeUrl !== "string" || typeof proxyToken !== "string" || proxyToken.length < 16) {
    throw new Error("Conexão autenticada do runtime Colab indisponível.");
  }
  const safePath = safeColabOutputPath(filePath);
  if (!safePath) throw new Error("O arquivo precisa estar em content/nash-output e ter um nome seguro.");
  let base;
  try { base = new URL(runtimeUrl); } catch { throw new Error("URL do runtime Colab inválida."); }
  const host = base.hostname.toLowerCase();
  const trustedHost = host === "colab.research.google.com" ||
    host.endsWith(".googleusercontent.com") || host.endsWith(".colab.research.google.com");
  if (base.protocol !== "https:" || !trustedHost || base.username || base.password || base.hash) {
    throw new Error("Host do runtime Colab não reconhecido.");
  }
  base.search = "";
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = new URL("files/" + safePath, base);
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(url.href, {
    method: "GET",
    headers: { "X-Colab-Runtime-Proxy-Token": proxyToken },
    redirect: "error",
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) throw new Error("Não foi possível recuperar o arquivo do runtime (HTTP " + response.status + ").");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > COLAB_MAX_OUTPUT_BYTES) throw new Error("Arquivo de saída excede o limite de 12 MB.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > COLAB_MAX_OUTPUT_BYTES) throw new Error("Arquivo de saída excede o limite de 12 MB.");
  return {
    bytes,
    contentType: response.headers.get("content-type") || "application/octet-stream",
    size: bytes.byteLength,
  };
}
