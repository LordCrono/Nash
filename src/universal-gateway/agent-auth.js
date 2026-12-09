/* NASH UNIVERSAL GATEWAY — Agent Auth (lote U1).
 *
 * Per-agent credentials for external AIs (ChatGPT, Claude, Gemini,
 * DeepSeek, …). Each connected AI gets its OWN opaque token, issued once
 * by the owner; the registry stores ONLY the SHA-256 hash of the token —
 * the token itself is never persisted, logged or returned again. No AI can
 * expand its own permissions: credentials are issued and revoked only
 * through these functions (owner path), never by the agent itself.
 *
 * Verification is constant-time (safeEqualStrings, same mold as
 * src/command-channel.js) and rejects: unknown token, disabled agent,
 * revoked credential — all as the same generic 401, no distinction.
 *
 * Pure functions + the registry store (same DO, key
 * nash:agents:registry:v1). No new storage, no new runtime. The Worker
 * mount (U3, REST /api/v1/*) only translates Request/Response.
 */

import { getAgent, readRegistryAgents, updateAgentCredential } from "../nashverse/registry.js";
import { isoNow } from "../nashverse/store.js";
import { safeEqualStrings } from "../command-channel.js";

export const MIN_AGENT_TOKEN_LENGTH = 32;
export const AGENT_TOKEN_BYTES = 32;

/* SHA-256 hex of a value. Strings are hashed raw; anything else is hashed
 * as its JSON form. Exported for reuse (audit-log inputHash). */
export async function sha256Hex(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/* Opaque token: 32 random bytes, base64url without padding (43 chars).
 * Implemented by hand (no Buffer, no btoa) so it runs identically in the
 * Worker and in Node tests. */
export function generateAgentToken() {
  const bytes = new Uint8Array(AGENT_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  let token = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    token += BASE64URL_ALPHABET[b0 >> 2];
    token += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) token += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) token += BASE64URL_ALPHABET[b2 & 0x3f];
  }
  return token;
}

/* Extract a Bearer token from an Authorization header. Returns the token
 * string, or null when the header is absent or malformed. Never throws. */
export function parseBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

/* Issue a credential for an agent. The token is returned ONCE, in this
 * call — it is never stored or shown again. A reissue overwrites the
 * stored hash (the previous token stops working immediately) and clears
 * any previous revocation. Disabled agents and unknown ids are refused. */
export async function issueAgentToken(storage, id, { now } = {}) {
  if (typeof id !== "string" || !id) return { error: "Id de agente inválido." };
  const agent = await getAgent(storage, id, { now });
  if (!agent) return { error: "Agente não encontrado." };
  if (!agent.enabled) return { error: "Agente desativado: ative o agente antes de emitir uma credencial." };
  const token = generateAgentToken();
  const credentialHash = await sha256Hex(token);
  const saved = await updateAgentCredential(storage, id, { credentialHash, revokedAt: null }, { now });
  if (saved.error) return { error: saved.error };
  return { token, agentId: id };
}

/* Verify a presented token against the stored hashes. Returns the
 * authenticated agent (public view, hashes stripped) or a generic 401.
 * The caller never learns whether the token was unknown, disabled or
 * revoked — all three are the same shape. */
export async function verifyAgentToken(storage, token, { now } = {}) {
  if (typeof token !== "string" || token.length < MIN_AGENT_TOKEN_LENGTH) {
    return { ok: false, status: 401, code: "UNAUTHORIZED", error: "Credencial de agente inválida." };
  }
  const presentedHash = await sha256Hex(token);
  const agents = await readRegistryAgents(storage, { now });
  let match = null;
  for (const agent of agents) {
    if (typeof agent.credentialHash === "string" && safeEqualStrings(agent.credentialHash, presentedHash)) {
      match = agent;
      break;
    }
  }
  if (!match) return { ok: false, status: 401, code: "UNAUTHORIZED", error: "Credencial de agente inválida." };
  if (!match.enabled) return { ok: false, status: 401, code: "AGENT_DISABLED", error: "Credencial de agente inválida." };
  if (match.revokedAt) return { ok: false, status: 401, code: "AGENT_REVOKED", error: "Credencial de agente inválida." };
  const { credentialHash: _credentialHash, webhookSecretHash: _webhookSecretHash, ...rest } = match;
  return { ok: true, agentId: match.id, agent: { ...rest, allowlist: [...match.allowlist] } };
}

/* Revoke an agent's credential immediately. The hash stays stored (so a
 * reissue is the only way back); verification rejects on revokedAt.
 * Revoking one agent never affects the others. */
export async function revokeAgentToken(storage, id, { now } = {}) {
  if (typeof id !== "string" || !id) return { error: "Id de agente inválido." };
  const agent = await getAgent(storage, id, { now });
  if (!agent) return { error: "Agente não encontrado." };
  const revokedAt = isoNow(now);
  const saved = await updateAgentCredential(storage, id, { revokedAt }, { now });
  if (saved.error) return { error: saved.error };
  return { revoked: true, agentId: id, revokedAt };
}
