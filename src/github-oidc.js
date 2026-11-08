const ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = ISSUER + "/.well-known/jwks";
const AUDIENCE = "nash-evolution";
const REPOSITORY = "LordCrono/Nash";
const REPOSITORY_ID = "1444960242";
const WORKFLOW_PATH = "LordCrono/Nash/.github/workflows/nash-evolve.yml@";
const SMOKE_WORKFLOW_PATH = "LordCrono/Nash/.github/workflows/nash-evolve-smoke.yml@";
const SMOKE_REF = "refs/heads/test/nash-evolver-oidc-smoke";
const ALLOWED_DISPATCH_REFS = new Set([
  "refs/heads/feat/nash-multi-model-council",
  "refs/heads/fix/nash-evolver-json-fallback-and-oidc-triggers",
  "refs/heads/main",
]);

function decodePart(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(atob(padded));
}

export async function verifyGitHubActionsToken(token, now = Math.floor(Date.now() / 1000)) {
  if (typeof token !== "string" || token.length < 100 || token.length > 12000) {
    return { valid: false, reason: "Token OIDC ausente ou inválido." };
  }
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false, reason: "Formato JWT inválido." };

  try {
    const header = decodePart(parts[0]);
    const claims = decodePart(parts[1]);
    const authorizedWorkflowRef =
      ((claims.event_name === "workflow_dispatch" && ALLOWED_DISPATCH_REFS.has(claims.ref)) ||
       (claims.event_name === "push" && claims.ref === "refs/heads/main"))
        ? WORKFLOW_PATH + claims.ref
        : (claims.event_name === "push" && claims.ref === SMOKE_REF)
          ? SMOKE_WORKFLOW_PATH + claims.ref
          : null;

    if (header.alg !== "RS256" || typeof header.kid !== "string") {
      return { valid: false, reason: "Algoritmo ou chave JWT não permitido." };
    }
    if (claims.iss !== ISSUER || claims.aud !== AUDIENCE ||
        claims.repository !== REPOSITORY || String(claims.repository_id) !== REPOSITORY_ID ||
        !authorizedWorkflowRef ||
        typeof claims.workflow_ref !== "string" || claims.workflow_ref !== authorizedWorkflowRef ||
        !Number.isFinite(claims.exp) || claims.exp <= now ||
        (Number.isFinite(claims.nbf) && claims.nbf > now + 60) ||
        (Number.isFinite(claims.iat) && claims.iat > now + 60)) {
      return { valid: false, reason: "As declarações do token não correspondem ao workflow autorizado." };
    }

    const response = await fetch(JWKS_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { valid: false, reason: "Não foi possível validar a assinatura OIDC." };
    const jwks = await response.json();
    const jwk = Array.isArray(jwks.keys) ? jwks.keys.find(key => key.kid === header.kid && key.kty === "RSA") : null;
    if (!jwk) return { valid: false, reason: "Chave pública OIDC desconhecida." };

    const key = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
    );
    const encoder = new TextEncoder();
    const signature = Uint8Array.from(atob(parts[2].replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - parts[2].length % 4) % 4)), character => character.charCodeAt(0));
    const validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, signature, encoder.encode(parts[0] + "." + parts[1]),
    );
    return validSignature
      ? { valid: true, claims: { repository: claims.repository, ref: claims.ref, workflowRef: claims.workflow_ref, eventName: claims.event_name } }
      : { valid: false, reason: "Assinatura OIDC inválida." };
  } catch {
    return { valid: false, reason: "Token OIDC malformado ou não verificável." };
  }
}
