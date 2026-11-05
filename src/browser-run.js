const MAX_URL_LENGTH = 2048;
const MAX_MARKDOWN_BYTES = 16 * 1024;

function configuredHosts(value) {
  return new Set((typeof value === "string" ? value : "")
    .split(",")
    .map(host => host.trim().toLowerCase())
    .filter(host => host && /^[a-z0-9.-]+$/.test(host) && !host.startsWith(".") && !host.endsWith(".")));
}

function forbiddenHost(host) {
  const value = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (!value || value === "localhost" || value.endsWith(".localhost") ||
      value.endsWith(".local") || value.endsWith(".internal") || value.endsWith(".lan") ||
      value.endsWith(".corp") || value.endsWith(".test") || value.endsWith(".invalid") ||
      value.endsWith(".home")) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) || value.includes(":")) return true;
  return false;
}

export function validateBrowserTarget(rawUrl, env = {}) {
  if (typeof rawUrl !== "string" || !rawUrl.trim() || rawUrl.length > MAX_URL_LENGTH) {
    return { valid: false, error: "Informe uma URL HTTPS de até 2.048 caracteres." };
  }
  let url;
  try { url = new URL(rawUrl.trim()); }
  catch { return { valid: false, error: "URL inválida." }; }
  if (url.protocol !== "https:" || url.username || url.password || url.hash ||
      (url.port && url.port !== "443") || forbiddenHost(url.hostname)) {
    return { valid: false, error: "O navegador aceita somente HTTPS público, sem credenciais, fragmentos ou portas alternativas." };
  }
  const hosts = configuredHosts(env.NASH_BROWSER_ALLOWED_HOSTS);
  if (!hosts.has(url.hostname.toLowerCase())) {
    return { valid: false, error: "Host não autorizado para Browser Run. Cadastre o domínio exato em NASH_BROWSER_ALLOWED_HOSTS." };
  }
  return { valid: true, url };
}

async function readBoundedText(response) {
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["text/markdown", "text/plain", "application/json"].includes(contentType)) {
    if (response.body) await response.body.cancel();
    throw new Error("BROWSER_CONTENT_TYPE_BLOCKED");
  }
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_MARKDOWN_BYTES) {
    if (response.body) await response.body.cancel();
    throw new Error("BROWSER_RESPONSE_TOO_LARGE");
  }
  if (!response.body) return { text: "", contentType };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MARKDOWN_BYTES) {
        await reader.cancel();
        throw new Error("BROWSER_RESPONSE_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    return { text: text + decoder.decode(), contentType };
  } finally {
    reader.releaseLock();
  }
}

function blockedExternalRequestPattern(env = {}) {
  const allowed = [...configuredHosts(env.NASH_BROWSER_ALLOWED_HOSTS)]
    .map(host => host.replace(/\./g, "\\\\."))
    .join("|");
  // Deny every non-HTTPS request and every HTTPS host outside the exact allowlist.
  // This also blocks WebSocket/other schemes and redirects to unapproved hosts.
  return ["/^(?!https:\\\\/\\\\/(?:" + allowed + ")(?::443)?(?:[/?#]|$)).*/i"];
}

export async function inspectBrowserPage(input, env = {}) {
  const target = validateBrowserTarget(input?.url, env);
  if (!target.valid) return { error: target.error, status: 400 };
  if (input?.confirmed !== true) {
    return { error: "Browser Run pode consumir a cota diária do navegador. Confirme explicitamente antes de continuar.", status: 400 };
  }
  if (!env.BROWSER || typeof env.BROWSER.quickAction !== "function") {
    return { error: "Browser Run não está conectado. Configure o binding BROWSER no Cloudflare.", status: 503 };
  }

  try {
    const response = await env.BROWSER.quickAction("markdown", {
      url: target.url.toString(),
      rejectRequestPattern: blockedExternalRequestPattern(env)
    });
    if (!response || !response.ok) {
      if (response?.body) await response.body.cancel();
      return { error: "Browser Run não conseguiu renderizar a página autorizada.", status: response?.status || 502 };
    }

    const payload = await readBoundedText(response);
    let markdown = payload.text;
    if (payload.contentType === "application/json") {
      try {
        const parsed = JSON.parse(payload.text);
        markdown = parsed?.success === true && typeof parsed.result === "string" ? parsed.result : "";
      } catch {
        markdown = "";
      }
    }
    if (typeof markdown !== "string" || !markdown.trim()) {
      return { error: "A página não retornou conteúdo Markdown válido.", status: 502 };
    }

    const browserMsUsed = Number(response.headers.get("X-Browser-Ms-Used"));
    return {
      url: target.url.toString(),
      markdown: markdown.slice(0, MAX_MARKDOWN_BYTES),
      bytes: new TextEncoder().encode(markdown).byteLength,
      browserMsUsed: Number.isFinite(browserMsUsed) && browserMsUsed >= 0 ? browserMsUsed : null,
      provider: "cloudflare-browser-run",
      readOnly: true,
      contentTrust: "untrusted_external_page"
    };
  } catch (error) {
    const reason = error?.message;
    return {
      error: reason === "BROWSER_CONTENT_TYPE_BLOCKED"
        ? "Browser Run retornou um tipo de conteúdo inesperado."
        : reason === "BROWSER_RESPONSE_TOO_LARGE"
          ? "O conteúdo renderizado excedeu o limite de 16 KB."
          : "Falha ao renderizar a página no Browser Run.",
      status: 502
    };
  }
}
