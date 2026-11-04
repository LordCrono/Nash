function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function parseSegment(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

export function isMcpOAuthConfigured(env) {
  try {
    const resource = new URL(env.NASH_MCP_PUBLIC_URL);
    const issuer = new URL(env.NASH_OAUTH_ISSUER);
    const audience = new URL(env.NASH_MCP_AUDIENCE);
    return resource.protocol === "https:" && resource.origin === env.NASH_MCP_PUBLIC_URL &&
      issuer.protocol === "https:" && issuer.href === env.NASH_OAUTH_ISSUER &&
      audience.protocol === "https:" && audience.origin === resource.origin &&
      audience.pathname === "/" && !audience.search && !audience.hash;
  } catch {
    return false;
  }
}

export async function verifyMcpAccessToken(token, env, fetcher = fetch, requiredScope = "nash:read") {
  const issuer = env.NASH_OAUTH_ISSUER;
  const audience = env.NASH_MCP_AUDIENCE;
  if (!isMcpOAuthConfigured(env)) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;

  let header, claims;
  try {
    header = parseSegment(parts[0]);
    claims = parseSegment(parts[1]);
  } catch { return false; }
  if (header.alg !== "RS256" || typeof header.kid !== "string" ||
      claims.iss !== issuer || !Array.isArray(claims.aud) && claims.aud !== audience ||
      Array.isArray(claims.aud) && !claims.aud.includes(audience)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(claims.exp) || claims.exp <= now ||
      claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) return false;
  const scopes = typeof claims.scope === "string" ? claims.scope.split(/\s+/) :
    Array.isArray(claims.scp) ? claims.scp : [];
  if (!scopes.includes(requiredScope)) return false;

  let jwksResponse;
  try {
    const jwksUrl = new URL(".well-known/jwks.json", issuer);
    jwksResponse = await fetcher(jwksUrl);
  } catch { return false; }
  if (!jwksResponse.ok) return false;
  let jwks;
  try { jwks = await jwksResponse.json(); } catch { return false; }
  const jwk = Array.isArray(jwks.keys) ? jwks.keys.find(key =>
    key.kid === header.kid && key.kty === "RSA" && key.use !== "enc" &&
    (key.alg === undefined || key.alg === "RS256")
  ) : null;
  if (!jwk) return false;

  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const data = new TextEncoder().encode(parts[0] + "." + parts[1]);
    return await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key, decodeBase64Url(parts[2]), data);
  } catch { return false; }
}

export function mcpResourceMetadata(env) {
  if (!isMcpOAuthConfigured(env)) return null;
  const resource = env.NASH_MCP_PUBLIC_URL;
  const issuer = env.NASH_OAUTH_ISSUER;
  return {
    resource,
    authorization_servers: [issuer],
    scopes_supported: ["nash:read", "nash:write"],
    resource_documentation: resource + "/",
  };
}
