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
      ![".googleusercontent.com", ".colab.dev"].some(suffix => url.hostname.toLowerCase().endsWith(suffix))) return null;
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
  const reader = response.body?.getReader();
  if (!reader) return { error: "O runtime não entregou um fluxo de arquivo legível.", status: 502 };
  const chunks = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > 60_000_000) {
      await reader.cancel();
      return { error: "A saída PNG excede o limite de 60 MB.", status: 422 };
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 1024 ||
      !signature.every((value, index) => bytes[index] === value)) {
    return { error: "A assinatura ou o tamanho do PNG não passou na validação.", status: 422 };
  }
  return { mimeType: mime, size: bytes.length, bytes };
}

export function buildComfyImageExecutionCode(prompt) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(prompt)) {
    return { error: "Prompt inválido ou acima de 2.000 caracteres.", status: 400 };
  }
  const promptLiteral = JSON.stringify(prompt.trim());
  const code = [
    "import os, sys, time, uuid, json, subprocess, pathlib, requests",
    "import torch",
    'if not torch.cuda.is_available(): raise RuntimeError("Colab runtime não disponibilizou CUDA; o NASH não continuará em CPU")',
    'WORK = "/content"',
    'COMFY = os.path.join(WORK, "ComfyUI")',
    'MODEL = os.path.join(COMFY, "models", "checkpoints", "DreamShaper8_LCM.safetensors")',
    'if not os.path.isdir(COMFY):',
    '    subprocess.run(["git", "clone", "--depth", "1", "https://github.com/Comfy-Org/ComfyUI.git", COMFY], check=True)',
    'requirements_marker = os.path.join(COMFY, ".nash-requirements-ready")',
    'if not os.path.isfile(requirements_marker):',
    '    subprocess.run([sys.executable, "-m", "pip", "install", "-r", os.path.join(COMFY, "requirements.txt")], check=True)',
    '    pathlib.Path(requirements_marker).write_text("ok", encoding="utf-8")',
    'os.makedirs(os.path.dirname(MODEL), exist_ok=True)',
    'if not os.path.isfile(MODEL) or os.path.getsize(MODEL) < 1000000000:',
    '    subprocess.run(["wget", "-c", "https://huggingface.co/Lykon/DreamShaper/resolve/main/DreamShaper8_LCM.safetensors", "-O", MODEL], check=True)',
    'BASE = "http://127.0.0.1:8188"',
    'ready = False',
    'try:',
    '    ready = requests.get(BASE + "/system_stats", timeout=3).ok',
    'except requests.RequestException:',
    '    pass',
    'if not ready:',
    '    log = open(os.path.join(WORK, "nash-comfyui.log"), "a", encoding="utf-8")',
    '    subprocess.Popen([sys.executable, "main.py", "--listen", "127.0.0.1", "--port", "8188"], cwd=COMFY, stdout=log, stderr=subprocess.STDOUT)',
    '    for _ in range(180):',
    '        try:',
    '            if requests.get(BASE + "/system_stats", timeout=3).ok:',
    '                ready = True',
    '                break',
    '        except requests.RequestException:',
    '            pass',
    '        time.sleep(2)',
    'if not ready:',
    '    raise RuntimeError("ComfyUI local server did not become ready; inspect /content/nash-comfyui.log")',
    'prompt_text = ' + promptLiteral,
    'workflow = {',
    '    "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "DreamShaper8_LCM.safetensors"}},',
    '    "2": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt_text, "clip": ["1", 1]}},',
    '    "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "blurry, low quality, watermark, malformed", "clip": ["1", 1]}},',
    '    "4": {"class_type": "EmptyLatentImage", "inputs": {"width": 512, "height": 512, "batch_size": 1}},',
    '    "5": {"class_type": "KSampler", "inputs": {"seed": int(uuid.uuid4().int % 4294967295), "steps": 4, "cfg": 1.5, "sampler_name": "lcm", "scheduler": "normal", "denoise": 1, "model": ["1", 0], "positive": ["2", 0], "negative": ["3", 0], "latent_image": ["4", 0]}},',
    '    "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},',
    '    "7": {"class_type": "SaveImage", "inputs": {"filename_prefix": "NASH", "images": ["6", 0]}},',
    '}',
    'submitted = requests.post(BASE + "/prompt", json={"prompt": workflow}, timeout=45)',
    'submitted.raise_for_status()',
    'prompt_id = submitted.json()["prompt_id"]',
    'image_info = None',
    'for _ in range(120):',
    '    history_response = requests.get(BASE + "/history/" + prompt_id, timeout=20)',
    '    history_response.raise_for_status()',
    '    history = history_response.json().get(prompt_id, {})',
    '    if history.get("status", {}).get("status_str") == "error":',
    '        raise RuntimeError("ComfyUI workflow failed; inspect /content/nash-comfyui.log")',
    '    for node in history.get("outputs", {}).values():',
    '        if node.get("images"):',
    '            image_info = node["images"][0]',
    '            break',
    '    if image_info:',
    '        break',
    '    time.sleep(2)',
    'if not image_info:',
    '    raise TimeoutError("ComfyUI image generation exceeded four minutes")',
    'result = requests.get(BASE + "/view", params={"filename": image_info["filename"], "subfolder": image_info.get("subfolder", ""), "type": image_info.get("type", "output")}, timeout=45)',
    'result.raise_for_status()',
    'if not result.headers.get("content-type", "").lower().startswith("image/") or not result.content.startswith(bytes([137, 80, 78, 71, 13, 10, 26, 10])) or len(result.content) < 1024:',
    '    raise RuntimeError("ComfyUI returned an invalid PNG")',
    'OUTPUT = os.path.join(WORK, "NASH_" + prompt_id + ".png")',
    'pathlib.Path(OUTPUT).write_bytes(result.content)',
    'print(json.dumps({"status": "completed", "file": "content/NASH_" + prompt_id + ".png", "mimeType": "image/png", "size": len(result.content), "promptId": prompt_id}))',
  ].join("\n");
  return { code };
}

export async function generateComfyImageOnColab(accessToken, session, prompt, executionId) {
  const built = buildComfyImageExecutionCode(prompt);
  if (built.error) return built;
  return executeColabCode(accessToken, session, built.code, executionId);
}
