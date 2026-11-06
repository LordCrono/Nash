export const NEON_AUTH_BASE_URL = "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth";
const AUTH_PREFIX = "/api/auth";

function rewriteSetCookie(value) {
  return value
    .replace(/;\\s*Domain=[^;]*/gi, "")
    .replace(/;\\s*SameSite=[^;]*/gi, "; SameSite=Lax")
    .replace(/;\\s*Path=[^;]*/gi, "; Path=/");
}

export async function proxyNeonAuth(request, url) {
  if (!url.pathname.startsWith(AUTH_PREFIX + "/")) return null;
  const suffix = url.pathname.slice(AUTH_PREFIX.length);
  const target = new URL(NEON_AUTH_BASE_URL + suffix + url.search);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("origin", url.origin);
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");
  const init = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  let upstream;
  try {
    upstream = await fetch(new Request(target, init));
  } catch (error) {
    console.error("NASH managed auth upstream unavailable:", String(error?.message || error).slice(0, 160));
    return new Response(JSON.stringify({ message: "O serviço seguro de autenticação está temporariamente indisponível." }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("content-length");
  responseHeaders.delete("content-encoding");
  const cookies = typeof upstream.headers.getSetCookie === "function"
    ? upstream.headers.getSetCookie()
    : (upstream.headers.get("set-cookie") ? [upstream.headers.get("set-cookie")] : []);
  responseHeaders.delete("set-cookie");
  for (const cookie of cookies) responseHeaders.append("set-cookie", rewriteSetCookie(cookie));
  responseHeaders.set("cache-control", "no-store");
  responseHeaders.set("x-content-type-options", "nosniff");
  responseHeaders.set("referrer-policy", "no-referrer");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export async function hasNeonSession(request) {
  const cookie = request.headers.get("cookie");
  if (!cookie) return false;
  try {
    const response = await fetch(NEON_AUTH_BASE_URL + "/get-session", {
      method: "GET",
      headers: {
        cookie,
        origin: new URL(request.url).origin,
        accept: "application/json",
      },
    });
    if (!response.ok) return false;
    const data = await response.json();
    return Boolean(data?.user?.id && data?.session?.id);
  } catch (error) {
    console.error("NASH managed auth session check failed:", String(error?.message || error).slice(0, 160));
    return false;
  }
}
