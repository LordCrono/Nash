import { redactSecrets } from "./evolver.js";

function b64urlBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function decryptRefreshToken(env, encrypted) {
  if (!env.NASH_SESSION_SECRET || !env.NASH_MEMORY) throw new Error("Google storage is unavailable");
  const bytes = b64urlBytes(encrypted);
  if (bytes.length < 29) throw new Error("Invalid encrypted Google token");
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("NASH-GOOGLE-REFRESH-TOKEN:" + env.NASH_SESSION_SECRET));
  const key = await crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return new TextDecoder().decode(plain);
}

export async function getGoogleAccessTokenForTools(env) {
  if (!env.NASH_MEMORY || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.NASH_SESSION_SECRET) {
    return { error: "NASH_BACKGROUND_BLOCKED_CONFIGURATION: OAuth Google ou armazenamento de memória não configurado.", status: 503 };
  }

  let stored;
  try {
    const id = env.NASH_MEMORY.idFromName("nash-owner-memory");
    const stub = env.NASH_MEMORY.get(id);
    stored = await stub.fetch("https://nash-memory.internal/google-token");
  } catch {
    return { error: "Não foi possível consultar a conexão Google.", status: 502, retryable: true };
  }
  if (!stored.ok) return { error: "Não foi possível consultar a conexão Google.", status: stored.status, retryable: stored.status >= 500 };
  let record;
  try { record = await stored.json(); } catch {
    return { error: "O armazenamento retornou uma conexão Google inválida.", status: 502, retryable: true };
  }
  if (typeof record.encrypted !== "string") return { error: "Conta Google ainda não conectada.", status: 401 };

  let refreshToken;
  try { refreshToken = await decryptRefreshToken(env, record.encrypted); } catch {
    return { error: "NASH_BACKGROUND_BLOCKED_AUTHORIZATION: token Google inválido; reconecte a conta.", status: 401 };
  }

  let response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { error: "Não foi possível alcançar o serviço de sessão Google.", status: timedOut ? 504 : 502, retryable: true };
  }
  if (!response.ok) {
    return { error: "Google recusou a renovação da sessão. Reconecte a conta.", status: response.status, retryable: response.status >= 500 };
  }
  let data;
  try { data = await response.json(); } catch {
    return { error: "Google não retornou uma resposta de token válida.", status: 502, retryable: true };
  }
  return typeof data.access_token === "string"
    ? { token: data.access_token, scopes: typeof data.scope === "string" ? data.scope.split(" ").filter(Boolean) : [] }
    : { error: "Google não retornou token válido.", status: 502, retryable: true };
}

export async function googleToolStatus(env) {
  const access = await getGoogleAccessTokenForTools(env);
  if (access.error) return { connected: false, reason: access.error, status: access.status };
  const colabAuthorized = access.scopes.includes("https://www.googleapis.com/auth/colaboratory");
  return {
    connected: true,
    scopes: [
      ...(access.scopes.some(scope => scope.includes("gmail.readonly")) ? ["Gmail leitura"] : []),
      ...(access.scopes.some(scope => scope.includes("drive.readonly")) ? ["Drive leitura"] : []),
      ...(colabAuthorized ? ["Colab runtime GPU (sob demanda)"] : []),
    ],
    colabAuthorized,
    colabConsentRequired: !colabAuthorized,
  };
}

export async function searchGoogleGmail(env, query) {
  if (typeof query !== "string" || !query.trim() || query.length > 300 || redactSecrets(query) !== query) {
    return { error: "Busca Gmail inválida ou contendo possível credencial.", status: 400 };
  }
  const access = await getGoogleAccessTokenForTools(env);
  if (access.error) return access;
  try {
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.search = new URLSearchParams({ q: query.trim(), maxResults: "8" }).toString();
    const response = await fetch(url, { headers: { authorization: "Bearer " + access.token }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return { error: "Gmail recusou a pesquisa. Verifique os scopes autorizados.", status: response.status, retryable: response.status >= 500 };
    const data = await response.json();
    const messages = await Promise.all((data.messages || []).slice(0, 8).map(async item => {
      const detailUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(item.id));
      const params = new URLSearchParams({ format: "metadata" });
      for (const header of ["Subject", "From", "Date"]) params.append("metadataHeaders", header);
      detailUrl.search = params.toString();
      const detail = await fetch(detailUrl, { headers: { authorization: "Bearer " + access.token }, signal: AbortSignal.timeout(10000) });
      if (!detail.ok) return { id: item.id, snippet: "" };
      const message = await detail.json();
      const headers = Object.fromEntries((message.payload?.headers || []).map(header => [String(header.name).toLowerCase(), header.value]));
      return { id: item.id, snippet: String(message.snippet || "").slice(0, 500), subject: headers.subject || "", from: headers.from || "", date: headers.date || "" };
    }));
    return { messages, resultSizeEstimate: data.resultSizeEstimate || 0 };
  } catch {
    return { error: "Falha ao consultar Gmail.", status: 502, retryable: true };
  }
}

export async function searchGoogleDrive(env, query) {
  if (typeof query !== "string" || !query.trim() || query.length > 300 || redactSecrets(query) !== query) {
    return { error: "Busca Drive inválida ou contendo possível credencial.", status: 400 };
  }
  const access = await getGoogleAccessTokenForTools(env);
  if (access.error) return access;
  try {
    const escaped = query.trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.search = new URLSearchParams({
      q: "trashed = false and name contains '" + escaped + "'",
      pageSize: "10",
      fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
      orderBy: "modifiedTime desc",
    }).toString();
    const response = await fetch(url, { headers: { authorization: "Bearer " + access.token }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return { error: "Drive recusou a pesquisa. Verifique os scopes autorizados.", status: response.status, retryable: response.status >= 500 };
    const data = await response.json();
    return { files: (data.files || []).slice(0, 10) };
  } catch {
    return { error: "Falha ao consultar Drive.", status: 502, retryable: true };
  }
}
