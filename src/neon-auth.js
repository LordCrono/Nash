const NEON_AUTH_BASE_URL = "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth";
const NEON_AUTH_JWKS_URL = NEON_AUTH_BASE_URL + "/.well-known/jwks.json";
const NEON_AUTH_ORIGIN = new URL(NEON_AUTH_BASE_URL).origin;
export const NASH_OWNER_EMAIL = "craftg131@gmail.com";
export const NASH_OWNER_AUTH_USER_ID = "ea9a0ce8-0e4b-41e9-9963-2986301e0e20";

let jwksCache = null;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid base64url");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJsonSegment(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function loadJwks(force = false) {
  if (!force && jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const response = await fetch(NEON_AUTH_JWKS_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Neon Auth JWKS unavailable");
  const data = await response.json();
  if (!Array.isArray(data?.keys)) throw new Error("Neon Auth JWKS invalid");
  jwksCache = { keys: data.keys, expiresAt: Date.now() + 10 * 60 * 1000 };
  return data.keys;
}

export async function verifyNeonAccessToken(token) {
  if (typeof token !== "string" || token.length > 12000) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const header = decodeJsonSegment(parts[0]);
    const payload = decodeJsonSegment(parts[1]);
    if (header.alg !== "EdDSA" || typeof header.kid !== "string" || header.crit) return false;
    const now = Math.floor(Date.now() / 1000);
    if (payload.sub !== NASH_OWNER_AUTH_USER_ID ||
        payload.iss !== NEON_AUTH_ORIGIN ||
        !(payload.aud === "" || payload.aud === NEON_AUTH_ORIGIN || (Array.isArray(payload.aud) && payload.aud.includes(NEON_AUTH_ORIGIN))) ||
        !Number.isSafeInteger(payload.exp) || payload.exp <= now || payload.exp > now + 20 * 60 ||
        !Number.isSafeInteger(payload.iat) || payload.iat > now + 60 || now - payload.iat > 20 * 60 ||
        (payload.nbf !== undefined && (!Number.isSafeInteger(payload.nbf) || payload.nbf > now + 60))) return false;

    let keys = await loadJwks();
    let jwk = keys.find(key => key.kid === header.kid && key.alg === "EdDSA" && key.kty === "OKP" && key.crv === "Ed25519");
    if (!jwk) {
      keys = await loadJwks(true);
      jwk = keys.find(key => key.kid === header.kid && key.alg === "EdDSA" && key.kty === "OKP" && key.crv === "Ed25519");
    }
    if (!jwk || typeof jwk.x !== "string") return false;
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: jwk.x, ext: true },
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
  } catch {
    return false;
  }
}

export function isNeonAuthEndpointConfigured() {
  try {
    const endpoint = new URL(NEON_AUTH_BASE_URL);
    return endpoint.protocol === "https:" &&
      endpoint.username === "" && endpoint.password === "" &&
      endpoint.pathname === "/neondb/auth" &&
      endpoint.hostname.endsWith(".neonauth.c-9.us-east-2.aws.neon.tech") &&
      NASH_OWNER_EMAIL.includes("@") &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(NASH_OWNER_AUTH_USER_ID);
  } catch {
    return false;
  }
}

export function isMemoryBindingConfigured(env) {
  return typeof env?.NASH_MEMORY?.idFromName === "function" &&
    typeof env?.NASH_MEMORY?.get === "function";
}

export function isLoginRateLimiterConfigured(env) {
  try {
    return typeof env?.LOGIN_RATE_LIMITER?.limit === "function";
  } catch {
    return false;
  }
}

export function isNeonAuthConfigured(env) {
  // Authentication depends on the fixed Neon endpoint and rate limiter.
  // Durable Object memory is a separate subsystem and is reported independently.
  return isNeonAuthEndpointConfigured() && isLoginRateLimiterConfigured(env);
}

const AUTH_ROUTES = new Map([
  ["/api/auth/email-otp/send-verification-otp", { method: "POST", path: "/email-otp/send-verification-otp", action: "send" }],
  ["/api/auth/sign-in/email-otp", { method: "POST", path: "/sign-in/email-otp", action: "verify" }],
  ["/api/auth/token", { method: "GET", path: "/token", action: "token" }],
  ["/api/auth/sign-out", { method: "POST", path: "/sign-out", action: "signout" }],
]);

export async function proxyNeonAuth(request, url, env) {
  if (!isNeonAuthConfigured(env)) return json({ error: "Autenticação não está disponível neste ambiente." }, 503);
  const route = AUTH_ROUTES.get(url.pathname);
  if (!route) return json({ error: "Rota de autenticação não permitida." }, 404);
  if (request.method !== route.method) return json({ error: "Método não permitido." }, 405);
  if (route.method === "POST" && request.headers.get("Origin") !== url.origin) {
    return json({ error: "Origem não autorizada." }, 403);
  }
  if (route.action === "send" || route.action === "verify") {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    try {
      const limiter = env?.LOGIN_RATE_LIMITER;
      const limitMethod = limiter?.limit;
      if (typeof limitMethod !== "function") {
        return json({ error: "O controle de frequência da autenticação não está configurado." }, 503);
      }
      const limit = await limitMethod.call(limiter, { key: "nash-neon-otp:" + route.action + ":" + ip });
      if (!limit || typeof limit.success !== "boolean") {
        return json({ error: "O controle de frequência da autenticação está temporariamente indisponível." }, 503);
      }
      if (!limit.success) return json({ error: "Muitas tentativas. Aguarde um minuto e tente novamente." }, 429);
    } catch {
      return json({ error: "O controle de frequência da autenticação está temporariamente indisponível." }, 503);
    }
  }

  let body;
  if (route.action === "send" || route.action === "verify") {
    let raw;
    try { raw = await request.text(); } catch { return json({ error: "JSON inválido." }, 400); }
    if (raw.length > 2048) return json({ error: "Solicitação inválida." }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
    if (typeof input?.email !== "string" || input.email.trim().toLowerCase() !== NASH_OWNER_EMAIL) {
      return json({ error: "Este endereço não está autorizado para acessar o NASH." }, 403);
    }
    if (route.action === "send") {
      if (input.type !== "sign-in") return json({ error: "Tipo de código inválido." }, 400);
      body = JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" });
    } else {
      if (typeof input.otp !== "string" || !/^\d{6}$/.test(input.otp)) {
        return json({ error: "Informe o código de seis dígitos recebido por e-mail." }, 400);
      }
      body = JSON.stringify({ email: NASH_OWNER_EMAIL, otp: input.otp });
    }
  }

  const headers = new Headers({ accept: "application/json", origin: url.origin });
  const cookie = request.headers.get("Cookie");
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined) headers.set("content-type", "application/json");

  let upstream;
  try {
    upstream = await fetch(NEON_AUTH_BASE_URL + route.path, {
      method: route.method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return json({ error: "O serviço de autenticação está temporariamente indisponível." }, 502);
  }

  const responseHeaders = new Headers(upstream.headers);
  const setCookies = typeof upstream.headers.getSetCookie === "function"
    ? upstream.headers.getSetCookie()
    : [upstream.headers.get("set-cookie")].filter(Boolean);
  responseHeaders.delete("set-cookie");
  responseHeaders.delete("content-length");
  responseHeaders.delete("content-encoding");
  responseHeaders.set("cache-control", "no-store");
  for (const value of setCookies) {
    responseHeaders.append("set-cookie", value.replace(/;\s*domain=[^;]+/ig, ""));
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export function resetNeonJwksCacheForTests() {
  jwksCache = null;
}
