const MODEL = "@cf/meta/llama-3.2-3b-instruct";
const MAX_MESSAGES = 10, MAX_MESSAGE_LENGTH = 4000, MAX_TOTAL_LENGTH = 12000, MAX_BODY_BYTES = 20000;
const SESSION_TTL_SECONDS = 8 * 60 * 60, SESSION_COOKIE = "nash_session";
const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; connect-src 'self'",
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SECURITY_HEADERS, ...headers } });
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function sameOrigin(request, url) { return request.headers.get("Origin") === url.origin; }
async function readBody(request, limit) {
  const length = request.headers.get("content-length");
  if (length !== null) {
    if (!/^[0-9]+$/.test(length)) return { error: true };
    const n = Number(length);
    if (!Number.isSafeInteger(n)) return { error: true };
    if (n > limit) return { tooLarge: true };
  }
  if (!request.body) return { text: "" };
  const reader = request.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      total += value.byteLength;
      if (total > limit) { await reader.cancel(); return { tooLarge: true }; }
      text += decoder.decode(value, { stream: true });
    }
    return { text: text + decoder.decode() };
  } catch {
    try { await reader.cancel(); } catch {}
    return { error: true };
  } finally { reader.releaseLock(); }
}
async function readJson(request, limit) {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) return { response: json({ error: "Envie os dados no formato JSON." }, 415) };
  const body = await readBody(request, limit);
  if (body.tooLarge) return { response: json({ error: "A solicitação excede o limite permitido." }, 413) };
  if (body.error) return { response: json({ error: "Corpo da solicitação inválido." }, 400) };
  try { return { value: JSON.parse(body.text) }; } catch { return { response: json({ error: "Corpo da solicitação inválido." }, 400) }; }
}
function validateMessages(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_MESSAGES) return null;
  let total = 0; const messages = [];
  for (const item of value) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") return null;
    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) return null;
    total += content.length; if (total > MAX_TOTAL_LENGTH) return null;
    messages.push({ role: item.role, content });
  }
  return messages.at(-1).role === "user" ? messages : null;
}
function b64url(bytes) {
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sign(expiry, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(expiry)));
  return b64url(new Uint8Array(bytes));
}
async function createSession(secret) {
  const expiry = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return { token: expiry + "." + await sign(expiry, secret) };
}
async function validSession(request, secret) {
  const part = (request.headers.get("Cookie") || "").split(";").map(x => x.trim()).find(x => x.startsWith(SESSION_COOKIE + "="));
  if (!part) return false;
  const token = part.slice(SESSION_COOKIE.length + 1), dot = token.indexOf(".");
  if (dot < 1) return false;
  const expText = token.slice(0, dot);
  if (!/^[0-9]+$/.test(expText)) return false;
  const exp = Number(expText), now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(exp) || exp <= now || exp > now + SESSION_TTL_SECONDS) return false;
  return safeEqual(token.slice(dot + 1), await sign(exp, secret));
}
function configured(env) {
  return typeof env.NASH_LOGIN_PASSWORD === "string" && env.NASH_LOGIN_PASSWORD.length >= 12 &&
    typeof env.NASH_SESSION_SECRET === "string" && env.NASH_SESSION_SECRET.length >= 32;
}
const cookie = token => SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + SESSION_TTL_SECONDS;
const expiredCookie = () => SESSION_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (!env.ASSETS) return new Response("NASH assets are not configured.", { status: 503, headers: SECURITY_HEADERS });
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    if (request.headers.has("Origin") && request.headers.get("Origin") !== url.origin) return json({ error: "Origem não autorizada." }, 403);

    if (url.pathname === "/api/health") return request.method === "GET"
      ? json({ status: "online", aiConfigured: Boolean(env.AI), authConfigured: configured(env) })
      : json({ error: "Método não permitido." }, 405);

    if (url.pathname === "/api/login") {
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      if (!sameOrigin(request, url)) return json({ error: "Origem não autorizada." }, 403);
      if (!configured(env) || !env.LOGIN_RATE_LIMITER) return json({ error: "Autenticação ainda não configurada no servidor." }, 503);
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const limit = await env.LOGIN_RATE_LIMITER.limit({ key: "nash-login:" + clientIp });
      if (!limit.success) return json({ error: "Muitas tentativas. Aguarde um minuto e tente novamente." }, 429);
      const parsed = await readJson(request, 2048); if (parsed.response) return parsed.response;
      const password = parsed.value?.password;
      if (typeof password !== "string" || !password || password.length > 256 || !safeEqual(password, env.NASH_LOGIN_PASSWORD)) return json({ error: "Credenciais inválidas." }, 401);
      const session = await createSession(env.NASH_SESSION_SECRET);
      return json({ authenticated: true }, 200, { "set-cookie": cookie(session.token) });
    }

    if (url.pathname === "/api/session") {
      if (request.method !== "GET") return json({ error: "Método não permitido." }, 405);
      if (!configured(env)) return json({ error: "Autenticação ainda não configurada no servidor." }, 503);
      const authenticated = await validSession(request, env.NASH_SESSION_SECRET);
      return json({ authenticated }, authenticated ? 200 : 401);
    }

    if (url.pathname === "/api/logout") {
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      if (!sameOrigin(request, url)) return json({ error: "Origem não autorizada." }, 403);
      return json({ authenticated: false }, 200, { "set-cookie": expiredCookie() });
    }

    if (url.pathname !== "/api/chat") return json({ error: "Rota não encontrada." }, 404);
    if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
    if (!sameOrigin(request, url)) return json({ error: "Origem não autorizada." }, 403);
    if (!configured(env)) return json({ error: "Autenticação ainda não configurada no servidor." }, 503);
    if (!(await validSession(request, env.NASH_SESSION_SECRET))) return json({ error: "Sessão expirada. Entre novamente." }, 401);
    if (!env.AI) return json({ error: "A conexão com Workers AI ainda não está configurada." }, 503);
    const parsed = await readJson(request, MAX_BODY_BYTES); if (parsed.response) return parsed.response;
    const messages = validateMessages(parsed.value?.messages);
    if (!messages) return json({ error: "Histórico inválido ou muito longo. Envie até 10 mensagens recentes." }, 400);
    try {
      const result = await env.AI.run(MODEL, {
        messages: [{ role: "system", content: "Você é NASH, uma inteligência artificial pessoal em desenvolvimento. Responda em português brasileiro por padrão. Seja útil, honesto e claro. Não afirme possuir memória persistente, ferramentas ou capacidades que não estejam conectadas. Se não souber algo, diga isso." }, ...messages],
        max_tokens: 700,
      });
      const answer = typeof result?.response === "string" ? result.response.trim() : "";
      return answer ? json({ reply: answer, model: MODEL }) : json({ error: "O modelo não retornou uma resposta válida. Tente novamente." }, 502);
    } catch (error) {
      console.error("NASH AI request failed:", error);
      return json({ error: "Não foi possível obter uma resposta da IA agora. Verifique a configuração e tente novamente." }, 502);
    }
  },
};
