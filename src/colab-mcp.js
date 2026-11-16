const MCP_ENDPOINT = "https://colaboratory.googleapis.com/mcp";
const MCP_DEFAULT_TIMEOUT_MS = 30000;
const MCP_EXECUTION_TIMEOUT_MS = 600000;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validToken(token) {
  return typeof token === "string" && token.length >= 20 && token.length <= 8192 && !/[\r\n]/.test(token);
}

function parseSsePayload(text) {
  const blocks = text.split(/\r?\n\r?\n/).filter(Boolean);
  for (let index = blocks.length - 1; index >= 0; index--) {
    const data = blocks[index].split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trim())
      .join("\n");
    if (!data || data === "[DONE]") continue;
    try { return JSON.parse(data); } catch { /* inspect earlier event */ }
  }
  return null;
}

function unwrapToolResult(envelope) {
  if (!envelope || typeof envelope !== "object") {
    return { error: "O Colab MCP retornou uma resposta inválida.", status: 502 };
  }
  if (envelope.error) {
    return { error: "O Colab MCP recusou a operação.", status: 502 };
  }
  const result = envelope.result;
  if (!result || typeof result !== "object") {
    return { error: "O Colab MCP não retornou resultado.", status: 502 };
  }
  if (result.isError) {
    const message = Array.isArray(result.content)
      ? result.content.filter(item => item && item.type === "text").map(item => String(item.text || "")).join(" ").slice(0, 500)
      : "";
    return { error: message || "A operação Colab falhou.", status: 502 };
  }
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return { data: result.structuredContent };
  }
  if (Array.isArray(result.content)) {
    const textBlock = result.content.find(item => item && item.type === "text" && typeof item.text === "string");
    if (textBlock) {
      try { return { data: JSON.parse(textBlock.text) }; } catch { return { data: { text: textBlock.text.slice(0, 4000) } }; }
    }
  }
  return { data: result };
}

export async function callColabMcpTool(accessToken, name, args, requestId = 1, timeoutMs = MCP_DEFAULT_TIMEOUT_MS) {
  if (!validToken(accessToken)) return { error: "Autorização Google indisponível.", status: 401 };
  if (!["list_runtime_specs", "list_runtimes", "create_runtime", "get_runtime", "create_session", "execute_code", "delete_session"].includes(name)) {
    return { error: "Ferramenta Colab não permitida.", status: 400 };
  }
  let response;
  try {
    response = await fetch(MCP_ENDPOINT, {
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
        params: { name, arguments: args || {} },
      }),
      signal: AbortSignal.timeout(Math.max(1000, Math.min(600000, Number(timeoutMs) || MCP_DEFAULT_TIMEOUT_MS))),
      redirect: "error",
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { error: timedOut ? "A operação Colab excedeu o tempo de resposta." : "Não foi possível acessar o Colab MCP.", status: timedOut ? 504 : 502, retryable: true };
  }
  const raw = await response.text().catch(() => "");
  if (!response.ok) {
    return {
      error: response.status === 401 || response.status === 403
        ? "O Colab MCP não autorizou o acesso. Verifique o consentimento OAuth e a configuração do MCP no projeto Google Cloud."
        : "O Colab MCP retornou uma falha HTTP.",
      status: response.status,
      retryable: response.status >= 500 || response.status === 429,
    };
  }
  let envelope;
  try {
    envelope = response.headers.get("content-type")?.includes("text/event-stream")
      ? parseSsePayload(raw)
      : JSON.parse(raw);
  } catch {
    return { error: "O Colab MCP retornou uma resposta que não pôde ser interpretada.", status: 502 };
  }
  return unwrapToolResult(envelope);
}

export async function createColabSession(accessToken, runtimeName, sessionId) {
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]{1,63}$/.test(runtimeName)) {
    return { error: "Identificador de runtime inválido.", status: 400 };
  }
  if (sessionId !== undefined && (typeof sessionId !== "string" || !/^[a-z][a-z0-9-]{0,62}$/.test(sessionId))) {
    return { error: "Identificador de sessão inválido.", status: 400 };
  }
  const args = { parent: runtimeName };
  if (sessionId) args.sessionId = sessionId;
  const result = await callColabMcpTool(accessToken, "create_session", args);
  if (result.error) return result;
  const name = result.data?.name;
  if (typeof name !== "string" || !name.startsWith(runtimeName + "/sessions/")) {
    return { error: "Colab não retornou uma sessão válida.", status: 502 };
  }
  return { session: name };
}

export async function executeColabCode(accessToken, session, code, executionId) {
  if (typeof session !== "string" || !/^runtimes\/[a-z0-9-]{1,63}\/sessions\/[a-z0-9-]{1,63}$/.test(session)) {
    return { error: "Identificador de sessão inválido.", status: 400 };
  }
  if (typeof code !== "string" || !code.trim() || code.length > 100000) {
    return { error: "Código de execução inválido ou acima de 100 KB.", status: 400 };
  }
  if (!UUID4.test(executionId || "")) {
    return { error: "A execução exige um identificador UUID4 para permitir retomada segura.", status: 400 };
  }
  const result = await callColabMcpTool(accessToken, "execute_code", {
    session,
    code,
    executionId,
  }, 1, MCP_EXECUTION_TIMEOUT_MS);
  if (result.error) return result;
  const data = result.data;
  if (data.executionError) {
    return {
      error: "A execução Python no Colab falhou.",
      executionId,
      executionError: {
        name: String(data.executionError.name || "ExecutionError").slice(0, 100),
        value: String(data.executionError.value || "").slice(0, 500),
      },
      stdout: String(data.stdout || "").slice(-4000),
      stderr: String(data.stderr || "").slice(-4000),
    };
  }
  return {
    session: typeof data.session === "string" ? data.session : session,
    executionId: data.executionId || executionId,
    executionCount: Number.isInteger(data.executionCount) ? data.executionCount : null,
    stdout: String(data.stdout || "").slice(-4000),
    stderr: String(data.stderr || "").slice(-4000),
    result: String(data.result || "").slice(0, 1000),
    outputTruncated: data.outputTruncated === true,
  };
}

export function isColabUuid4(value) {
  return UUID4.test(value || "");
}

function normalizeRuntimeConnection(data) {
  const info = data?.connectionInfo || data?.connection_info;
  if (!info || typeof info.url !== "string" || typeof info.token !== "string" ||
      info.token.length < 12 || typeof info.expireTime !== "string" && typeof info.expire_time !== "string") return null;
  let url;
  try { url = new URL(info.url); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password ||
      !url.hostname.toLowerCase().endsWith(".googleusercontent.com")) return null;
  return { url: url.href.replace(/\/$/, ""), token: info.token };
}

export async function downloadColabPng(accessToken, runtimeName, relativePath) {
  if (typeof runtimeName !== "string" || !/^runtimes\/[a-z0-9-]{1,63}$/.test(runtimeName)) {
    return { error: "Identificador de runtime inválido.", status: 400 };
  }
  if (typeof relativePath !== "string" || relativePath.length > 240 ||
      relativePath.startsWith("/") || relativePath.split("/").some(part => !/^[A-Za-z0-9._-]{1,100}$/.test(part) || part === "." || part === "..")) {
    return { error: "Caminho de arquivo inválido.", status: 400 };
  }
  const runtime = await callColabMcpTool(accessToken, "get_runtime", { name: runtimeName });
  if (runtime.error) return runtime;
  const connection = normalizeRuntimeConnection(runtime.data);
  if (!connection) return { error: "O Colab não retornou uma conexão HTTPS reconhecida.", status: 502 };
  const encodedPath = relativePath.split("/").map(encodeURIComponent).join("/");
  let response;
  try {
    response = await fetch(connection.url + "/files/" + encodedPath, {
      headers: { "X-Colab-Runtime-Proxy-Token": connection.token },
      signal: AbortSignal.timeout(30000),
      redirect: "error",
    });
  } catch {
    return { error: "Não foi possível recuperar o arquivo do runtime Colab.", status: 502, retryable: true };
  }
  if (!response.ok) return { error: "O Colab não conseguiu entregar o arquivo solicitado.", status: response.status, retryable: response.status >= 500 };
  const mime = (response.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (mime !== "image/png" || declaredSize > 60_000_000) {
    return { error: "A saída não é PNG ou excede o limite de 60 MB.", status: 422 };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 1024 || bytes.length > 60_000_000 ||
      !signature.every((value, index) => bytes[index] === value)) {
    return { error: "A assinatura ou o tamanho do PNG não passou na validação.", status: 422 };
  }
  return { mimeType: mime, size: bytes.length, bytes };
}
