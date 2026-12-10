const KAGGLE_API_ORIGIN = "https://www.kaggle.com";
const KAGGLE_PUSH_PATH = "/api/v1/kernels/push";
const MAX_SCRIPT_BYTES = 256_000;
const MAX_RESPONSE_BYTES = 32_000;
const SAFE_SLUG = /^[a-z0-9_][a-z0-9_-]{1,49}\/([a-z0-9_][a-z0-9_-]{1,49})$/i;
const SAFE_TITLE = /^[A-Za-z0-9][A-Za-z0-9 _-]{4,49}$/;

export function isKaggleRunnerConfigured(env) {
  return typeof env?.KAGGLE_API_TOKEN === "string" &&
    env.KAGGLE_API_TOKEN.trim().length >= 24 &&
    env.KAGGLE_API_TOKEN.length <= 512;
}

function safeFailure(status, retryable = false) {
  if (status === 401 || status === 403) {
    return { error: "A autorização do Kaggle foi recusada ou expirou.", status: 503, blocked: true, retryable: false };
  }
  if (status === 429) {
    return { error: "O Kaggle limitou temporariamente as solicitações. A missão deve aguardar antes de tentar novamente.", status: 429, blocked: false, retryable: true };
  }
  return { error: "Não foi possível iniciar o executor remoto do Kaggle.", status: 502, blocked: false, retryable };
}

/**
 * Read the latest execution state for a Kaggle kernel through Kaggle's official
 * generated SDK RPC. This operation is read-only; it never cancels or replaces a session.
 */
export async function getKaggleKernelStatus(env, slug) {
  if (!isKaggleRunnerConfigured(env)) {
    return { error: "A consulta de status do Kaggle não está autorizada neste ambiente.", status: 503, blocked: true };
  }
  if (typeof slug !== "string" || !SAFE_SLUG.test(slug)) {
    return { error: "Identificador do kernel Kaggle inválido.", status: 400, blocked: true };
  }
  const [userName, kernelSlug] = slug.toLowerCase().split("/");
  try {
    const response = await fetch(KAGGLE_API_ORIGIN + "/api/v1/kernels.KernelsApiService/GetKernelSessionStatus", {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: "Bearer " + env.KAGGLE_API_TOKEN,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ userName, kernelSlug }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status >= 300 && response.status < 400) {
      return { error: "O Kaggle tentou redirecionar a consulta de status; o redirecionamento foi bloqueado.", status: 502 };
    }
    if (!response.ok) return safeFailure(response.status, response.status >= 500);
    const raw = await response.text();
    if (raw.length > 16000) return { error: "A resposta de status do Kaggle excedeu o limite seguro.", status: 502 };
    let data;
    try { data = JSON.parse(raw); } catch {
      return { error: "O Kaggle retornou um status inválido.", status: 502 };
    }
    const statusNames = ["QUEUED", "RUNNING", "COMPLETE", "ERROR", "CANCEL_REQUESTED", "CANCEL_ACKNOWLEDGED", "NEW_SCRIPT"];
    const status = typeof data?.status === "string" ? data.status.toUpperCase()
      : Number.isInteger(data?.status) && data.status >= 0 && data.status < statusNames.length
        ? statusNames[data.status] : "";
    if (!statusNames.includes(status)) return { error: "O Kaggle não retornou um estado de kernel reconhecido.", status: 502 };
    const failureMessage = typeof data.failureMessage === "string" ? data.failureMessage
      : typeof data.failure_message === "string" ? data.failure_message : "";
    return {
      checked: true,
      state: status.toLowerCase(),
      failureMessage: status === "ERROR" && failureMessage ? failureMessage.slice(0, 240) : null,
    };
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { error: timedOut ? "A consulta de status do Kaggle excedeu o tempo limite." : "Não foi possível consultar o status do kernel Kaggle.", status: timedOut ? 504 : 502, retryable: true };
  }
}

/**
 * Submit a private Python kernel to Kaggle using its documented public API.
 * The API token is server-side only and is never included in returned values.
 */
export async function submitKaggleKernel(env, input) {
  if (!isKaggleRunnerConfigured(env)) {
    return { error: "O executor Kaggle não está autorizado neste ambiente.", status: 503, blocked: true, retryable: false };
  }
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      typeof input.slug !== "string" || !SAFE_SLUG.test(input.slug) ||
      typeof input.title !== "string" || !SAFE_TITLE.test(input.title.trim()) ||
      typeof input.script !== "string" || !input.script.trim() ||
      new TextEncoder().encode(input.script).byteLength > MAX_SCRIPT_BYTES) {
    return { error: "Os dados do kernel Kaggle são inválidos ou excedem o limite seguro.", status: 400, blocked: true, retryable: false };
  }
  // NASH free-first policy: this executor must never request a paid/restricted GPU.
  // Keep the accelerator pinned to the free-tier T4 regardless of caller input.
  if (input.machineShape !== undefined && input.machineShape !== "NvidiaTeslaT4") {
    return { error: "O formato de máquina solicitado não está na lista permitida.", status: 400, blocked: true, retryable: false };
  }

  const payload = {
    slug: input.slug.toLowerCase(),
    newTitle: input.title.trim(),
    text: input.script,
    language: "python",
    kernelType: "script",
    isPrivate: true,
    enableInternet: true,
    machineShape: input.machineShape || "NvidiaTeslaT4",
  };

  try {
    const response = await fetch(KAGGLE_API_ORIGIN + KAGGLE_PUSH_PATH, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: "Bearer " + env.KAGGLE_API_TOKEN,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status >= 300 && response.status < 400) {
      return { error: "O Kaggle tentou redirecionar a solicitação; o redirecionamento foi bloqueado.", status: 502, blocked: false, retryable: false };
    }
    if (!response.ok) return safeFailure(response.status, response.status >= 500);

    const raw = await response.text();
    if (raw.length > MAX_RESPONSE_BYTES) {
      return { error: "A resposta do Kaggle excedeu o limite seguro.", status: 502, blocked: false, retryable: false };
    }
    let data;
    try { data = JSON.parse(raw); } catch {
      return { error: "O Kaggle retornou uma resposta inválida.", status: 502, blocked: false, retryable: false };
    }
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        data.error || data.errorMessage || data.invalidRequest) {
      return { error: "O Kaggle não aceitou o envio do kernel.", status: 502, blocked: false, retryable: false };
    }
    const version = Number.isSafeInteger(data.versionNumber) ? data.versionNumber
      : Number.isSafeInteger(data.version_number) ? data.version_number : null;
    const kernelId = Number.isSafeInteger(data.kernelId) ? data.kernelId
      : Number.isSafeInteger(data.kernel_id) ? data.kernel_id : null;
    if (!Number.isSafeInteger(version) || !Number.isSafeInteger(kernelId) || kernelId <= 0 || version <= 0) {
      return { error: "O Kaggle não retornou os identificadores esperados para a execução.", status: 502, blocked: false, retryable: false };
    }
    return {
      submitted: true,
      state: "submitted",
      slug: payload.slug,
      version,
      kernelId,
      statusUrl: "https://www.kaggle.com/code/" + payload.slug,
    };
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      error: timedOut ? "O envio ao Kaggle excedeu o tempo limite; verifique o estado antes de repetir." : "Não foi possível conectar ao Kaggle.",
      status: timedOut ? 504 : 502,
      blocked: false,
      retryable: true,
      outcomeUnknown: true,
    };
  }
}
