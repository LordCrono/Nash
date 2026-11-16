const API_ROOT = "https://colaboratory.googleapis.com";
const FREE_GPU_KEY = Object.freeze({
  variant: "VARIANT_GPU",
  accelerator: "T4",
  shape: "SHAPE_STANDARD",
});
const REQUEST_TIMEOUT_MS = 10000;

function validAccessToken(token) {
  return typeof token === "string" && token.length >= 20 && token.length <= 8192 &&
    !/[\r\n]/.test(token);
}

function sameFreeGpuSpec(key) {
  return Boolean(key && key.variant === FREE_GPU_KEY.variant &&
    key.accelerator === FREE_GPU_KEY.accelerator &&
    key.shape === FREE_GPU_KEY.shape);
}

async function colabRequest(path, accessToken, init = {}) {
  if (!validAccessToken(accessToken)) return { error: "Autorização Google indisponível.", status: 401 };
  let response;
  try {
    response = await fetch(API_ROOT + path, {
      ...init,
      headers: {
        authorization: "Bearer " + accessToken,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "error",
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { error: timedOut ? "A API Colab demorou demais para responder." : "Não foi possível alcançar a API Colab.", status: timedOut ? 504 : 502, retryable: true };
  }
  let data = {};
  try { data = await response.json(); } catch {
    return { error: "A API Colab retornou uma resposta inválida.", status: 502, retryable: true };
  }
  if (!response.ok) {
    const apiStatus = Number.isInteger(data.error?.code) ? data.error.code : response.status;
    const retryable = response.status >= 500 || apiStatus === 8 || apiStatus === 14;
    return {
      error: apiStatus === 9
        ? "O Google Colab não disponibilizou este runtime agora. Pode ser limite de uso, capacidade ou elegibilidade."
        : apiStatus === 8
          ? "A API Colab aplicou um limite temporário. Tente novamente mais tarde."
          : "A API Colab recusou a operação. Verifique a autorização e a elegibilidade da conta.",
      status: response.status,
      apiStatus,
      retryable,
    };
  }
  return { data };
}

export async function listColabRuntimeSpecs(accessToken) {
  const result = await colabRequest("/v1beta/runtimespecs", accessToken);
  if (result.error) return result;
  const specs = Array.isArray(result.data.runtimeSpecs) ? result.data.runtimeSpecs : [];
  return {
    runtimeSpecs: specs.filter(item => item && item.key && typeof item.eligible === "boolean")
      .map(item => ({ key: item.key, eligible: item.eligible })),
  };
}

export async function listColabRuntimes(accessToken) {
  const result = await colabRequest("/v1beta/runtimes", accessToken);
  if (result.error) return result;
  const runtimes = Array.isArray(result.data.runtimes) ? result.data.runtimes : [];
  // Never return connectionInfo: it contains a short-lived runtime credential.
  return {
    runtimes: runtimes.filter(item => item && typeof item.name === "string")
      .map(item => ({ name: item.name, runtimeSpec: item.runtimeSpec || null })),
  };
}

export async function createFreeColabGpuRuntime(accessToken, requestId) {
  if (typeof requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "Identificador de criação inválido.", status: 400 };
  }
  const specs = await listColabRuntimeSpecs(accessToken);
  if (specs.error) return specs;
  const freeSpec = specs.runtimeSpecs.find(item => item.eligible && sameFreeGpuSpec(item.key));
  if (!freeSpec) return { error: "A conta não apresenta GPU T4 padrão elegível no Colab. O NASH não tentará GPU paga.", status: 409 };
  const body = { runtimeSpec: freeSpec.key };
  const result = await colabRequest("/v1beta/runtimes?requestId=" + encodeURIComponent(requestId), accessToken, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (result.error) return result;
  if (typeof result.data.name !== "string" || !result.data.name.startsWith("operations/")) {
    return { error: "A API Colab não retornou uma operação de criação válida.", status: 502, retryable: true };
  }
  return { operationName: result.data.name, requestedSpec: freeSpec.key };
}

export async function getColabRuntimeOperation(accessToken, operationName) {
  if (typeof operationName !== "string" ||
      !/^operations\/[A-Za-z0-9._~-]{1,256}$/.test(operationName)) {
    return { error: "Identificador de operação inválido.", status: 400 };
  }
  const result = await colabRequest("/v1/" + operationName, accessToken);
  if (result.error) return result;
  const operation = result.data;
  const output = { done: operation.done === true, operationName };
  if (operation.error) {
    output.error = {
      code: Number.isInteger(operation.error.code) ? operation.error.code : null,
      message: operation.error.code === 9
        ? "O Colab não conseguiu reservar GPU. A capacidade ou a cota pode estar indisponível."
        : "A criação do runtime não foi concluída.",
    };
  }
  if (operation.response && typeof operation.response.name === "string") {
    output.runtime = {
      name: operation.response.name,
      runtimeSpec: operation.response.runtimeSpec || null,
    };
  }
  // Deliberately omit operation.response.connectionInfo and all token-bearing fields.
  return output;
}

export function isFreeColabGpuSpec(key) {
  return sameFreeGpuSpec(key);
}
