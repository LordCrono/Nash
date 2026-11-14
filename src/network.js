const MAX_RESPONSE_BYTES = 64 * 1024;
const TIMEOUT_MS = 8000;

function hostList(value) {
  return new Set((typeof value === "string" ? value : "")
    .split(",").map(item => item.trim().toLowerCase())
    .filter(item => item && /^[a-z0-9.-]+$/.test(item)));
}

function isIPv4(host) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

function isPrivateIPv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isForbiddenHost(host) {
  const value = host.replace(/^\[|\]$/g, "").toLowerCase();
  return !value || value === "localhost" || value.endsWith(".localhost") ||
    value.endsWith(".local") || value.endsWith(".test") || value.endsWith(".invalid") ||
    value === "169.254.169.254" || value.startsWith("169.254.") ||
    value === "127.0.0.1" || value === "::1" || value === "0.0.0.0";
}

export function validateNetworkTarget(rawUrl, env = {}) {
  if (typeof rawUrl !== "string" || rawUrl.length > 2048) return { valid: false, error: "URL ausente ou acima do limite." };
  let url;
  try { url = new URL(rawUrl); } catch { return { valid: false, error: "URL inválida." }; }
  if (url.username || url.password || url.hash || !["https:", "http:"].includes(url.protocol)) {
    return { valid: false, error: "Use uma URL HTTP(S) sem credenciais ou fragmentos." };
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isForbiddenHost(host)) return { valid: false, error: "Destino de rede bloqueado por segurança." };

  const publicHosts = hostList(env.NASH_NETWORK_ALLOWED_HOSTS);
  const privateHosts = hostList(env.NASH_PRIVATE_NETWORK_ALLOWED_HOSTS);
  const privateName = host.endsWith(".internal") || host.endsWith(".corp") || host.endsWith(".lan") || host.endsWith(".home");
  if (url.protocol === "https:" && (!url.port || url.port === "443") &&
      publicHosts.has(host) && !isIPv4(host) && !privateName) {
    return { valid: true, scope: "public", url };
  }
  if (privateHosts.has(host) && (isPrivateIPv4(host) || !isIPv4(host)) &&
      env.NASH_PRIVATE_SERVICE && typeof env.NASH_PRIVATE_SERVICE.fetch === "function") {
    return { valid: true, scope: "private", url };
  }
  if (privateHosts.has(host) && (isPrivateIPv4(host) || !isIPv4(host)) &&
      env.NASH_PRIVATE_NETWORK && typeof env.NASH_PRIVATE_NETWORK.fetch === "function") {
    const allowedPorts = new Set((typeof env.NASH_PRIVATE_NETWORK_ALLOWED_PORTS === "string" ? env.NASH_PRIVATE_NETWORK_ALLOWED_PORTS : "")
      .split(",").map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value > 0 && value <= 65535));
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    if (allowedPorts.has(port)) return { valid: true, scope: "private", url };
  }
  return { valid: false, error: "Destino não autorizado. Cadastre o host exato na allowlist correspondente." };
}

async function readBoundedText(response) {
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!/^(?:application\/(?:json|problem\+json|xml)|text\/[a-z0-9.+-]+)$/.test(type)) {
    if (response.body) await response.body.cancel();
    throw new Error("CONTENT_TYPE_BLOCKED");
  }
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) {
    if (response.body) await response.body.cancel();
    throw new Error("RESPONSE_TOO_LARGE");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("RESPONSE_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

const publicResponseCache = new Map();
const publicInFlight = new Map();
const PUBLIC_CACHE_TTL_MS = 15000;
const PUBLIC_CACHE_MAX_ENTRIES = 12;

async function performNetworkFetch(target, env) {
  const headers = { accept: "application/json, text/plain, text/html;q=0.8, application/xml;q=0.7" };
  try {
    const privateBinding = env.NASH_PRIVATE_SERVICE || env.NASH_PRIVATE_NETWORK;
    const fetcher = target.scope === "private" ? privateBinding.fetch.bind(privateBinding) : fetch;
    const response = await fetcher(target.url.toString(), {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 300 && response.status < 400) {
      if (response.body) await response.body.cancel();
      return { error: "Redirecionamento bloqueado; autorize o destino final separadamente.", status: 0, retryable: false };
    }
    if (!response.ok) {
      if (response.body) await response.body.cancel();
      return { error: "O destino respondeu com erro HTTP " + response.status + ".", status: response.status, retryable: false };
    }
    const body = await readBoundedText(response);
    return {
      scope: target.scope,
      url: target.url.toString(),
      status: response.status,
      contentType: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(),
      body,
      cached: false,
    };
  } catch (error) {
    const reason = error?.message;
    const policyBlocked = reason === "RESPONSE_TOO_LARGE" || reason === "CONTENT_TYPE_BLOCKED";
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    const message = reason === "RESPONSE_TOO_LARGE" ? "Resposta acima do limite de 64 KB." :
      reason === "CONTENT_TYPE_BLOCKED" ? "Tipo de conteúdo não textual bloqueado." :
      "Não foi possível concluir a conexão autorizada.";
    return policyBlocked
      ? { error: message, status: 0, retryable: false }
      : { error: message, status: timedOut ? 504 : 502, retryable: true };
  }
}

export async function fetchAuthorizedNetwork(rawUrl, env = {}) {
  const target = validateNetworkTarget(rawUrl, env);
  if (!target.valid) return { error: target.error, status: 403 };
  if (target.scope !== "public") return performNetworkFetch(target, env);

  const key = target.url.toString();
  const cached = publicResponseCache.get(key);
  if (cached && Date.now() - cached.at < PUBLIC_CACHE_TTL_MS) {
    return { ...cached.value, cached: true };
  }
  if (publicInFlight.has(key)) {
    const shared = await publicInFlight.get(key);
    return shared.error ? shared : { ...shared, cached: true };
  }

  const request = performNetworkFetch(target, env).then(result => {
    if (!result.error) {
      if (publicResponseCache.size >= PUBLIC_CACHE_MAX_ENTRIES) {
        const oldest = publicResponseCache.keys().next().value;
        if (oldest) publicResponseCache.delete(oldest);
      }
      publicResponseCache.set(key, { at: Date.now(), value: result });
    }
    return result;
  });
  publicInFlight.set(key, request);
  try {
    return await request;
  } finally {
    if (publicInFlight.get(key) === request) publicInFlight.delete(key);
  }
}

export function networkConfiguration(env = {}) {
  const publicHosts = [...hostList(env.NASH_NETWORK_ALLOWED_HOSTS)];
  const privateHosts = [...hostList(env.NASH_PRIVATE_NETWORK_ALLOWED_HOSTS)];
  const privateBinding = env.NASH_PRIVATE_SERVICE ? "vpc-service" : env.NASH_PRIVATE_NETWORK ? "vpc-network" : null;
  const privateNetworkPorts = (typeof env.NASH_PRIVATE_NETWORK_ALLOWED_PORTS === "string" ? env.NASH_PRIVATE_NETWORK_ALLOWED_PORTS : "").split(",").map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value > 0 && value <= 65535);
  const privateReady = Boolean(privateBinding && typeof (env.NASH_PRIVATE_SERVICE || env.NASH_PRIVATE_NETWORK).fetch === "function" && privateHosts.length && (privateBinding === "vpc-service" || privateNetworkPorts.length));
  return {
    public: { configured: publicHosts.length > 0, allowedHosts: publicHosts },
    private: { configured: privateReady, binding: privateReady ? privateBinding : null, allowedHosts: privateReady ? privateHosts : [] },
    limits: { methods: ["GET"], timeoutMs: TIMEOUT_MS, maxResponseBytes: MAX_RESPONSE_BYTES, redirects: "blocked", publicPort: 443, privateNetworkPorts, publicCacheTtlMs: PUBLIC_CACHE_TTL_MS, publicCacheEntries: PUBLIC_CACHE_MAX_ENTRIES },
    security: { exactHostAllowlist: true, credentialsInUrl: false, arbitraryPrivateAccess: false },
  };
}
