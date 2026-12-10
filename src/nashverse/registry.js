/* NASHVERSE — Agent Registry (Fase 5, hub backend).
 *
 * The registry of assistants (NASH, FashionBat, NPCs). One NEW key in the
 * single NashMemory DO — nash:agents:registry:v1 — { agents: [...],
 * version, updatedAt }. A new assistant gets NO model connection of its
 * own: it gets a prompt reference + a tool allowlist + a daily quota over
 * the SHARED runtime (auditoria Nashverse §1.7). The allowlist of every
 * agent must be a subset of AUTONOMOUS_TOOL_ALLOWLIST (the server never
 * trusts a client-sent mode to authorize tools); the two Duo personas
 * reuse the per-persona allowlists from src/agent-orchestrator.js as
 * their seeded defaults.
 *
 * Seeded agents (written on first read, never invented later):
 *   - nash: full autonomous allowlist, prompt NASH_PERSONALITY_PROMPT.
 *   - fashionbat: research/analysis/review subset, prompt
 *     FASHIONBAT_PERSONALITY_PROMPT.
 * Seed agents are permanent: they can be updated (quota, allowlist,
 * enabled) but never deleted — the hub always has its two Duo personas.
 *
 * Pure functions + a pure route handler (handleRegistryRoute), same mold
 * as src/nashverse/notify.js: the Worker mount only translates
 * Request/Response; all logic and all tests run through these functions.
 */

import { AUTONOMOUS_TOOL_ALLOWLIST, FASHIONBAT_TOOL_ALLOWLIST } from "../agent-orchestrator.js";
import { withStore, readRecord, writeRecord, isoNow } from "./store.js";

export const REGISTRY_KEY = "nash:agents:registry:v1";
export const MAX_AGENTS = 10;
export const MAX_AGENT_NAME_CHARS = 80;
export const MAX_PROMPT_REF_CHARS = 200;
export const MAX_DAILY_QUOTA = 10000;
export const DEFAULT_DAILY_QUOTA = 100;

export const AGENT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const TOOL_ID_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/;

/* Seed agents: the two Duo personas. `seeded: true` marks them permanent.
 * Credential fields (U1 — Universal Gateway): credentialHash /
 * webhookSecretHash store ONLY hashes, never the token/secret itself;
 * revokedAt marks a revoked credential; webhookUrl is the agent's
 * webhook endpoint (null until registered). All four start null. */
export function defaultAgents(now) {
  const createdAt = isoNow(now);
  return [
    {
      id: "nash",
      name: "NASH",
      persona: "nash",
      personaPromptRef: "src/personality.js:NASH_PERSONALITY_PROMPT",
      allowlist: [...AUTONOMOUS_TOOL_ALLOWLIST].sort(),
      dailyQuota: DEFAULT_DAILY_QUOTA,
      enabled: true,
      seeded: true,
      credentialHash: null,
      revokedAt: null,
      webhookUrl: null,
      webhookSecretHash: null,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: "fashionbat",
      name: "FashionBat",
      persona: "fashionbat",
      personaPromptRef: "src/personality.js:FASHIONBAT_PERSONALITY_PROMPT",
      allowlist: [...FASHIONBAT_TOOL_ALLOWLIST].sort(),
      dailyQuota: DEFAULT_DAILY_QUOTA,
      enabled: true,
      seeded: true,
      credentialHash: null,
      revokedAt: null,
      webhookUrl: null,
      webhookSecretHash: null,
      createdAt,
      updatedAt: createdAt,
    },
  ];
}

function emptyRegistryRecord() {
  return { agents: [], version: 0, updatedAt: null };
}

/* Public view of an agent. Credential hashes NEVER leave the store:
 * credentialHash and webhookSecretHash are stripped here, so no route,
 * list or log can leak them. revokedAt and webhookUrl are not secrets
 * and stay visible (revocation is a state, not a credential). */
function publicAgent(agent) {
  const { credentialHash: _credentialHash, webhookSecretHash: _webhookSecretHash, ...rest } = agent;
  return { ...rest, allowlist: [...agent.allowlist] };
}

/* Records written before U1 lack the credential fields. Normalize them to
 * null in memory (never writes back) so every consumer sees one shape. */
function normalizeAgent(agent) {
  return {
    credentialHash: null,
    revokedAt: null,
    webhookUrl: null,
    webhookSecretHash: null,
    ...agent,
  };
}

function validateAllowlist(allowlist) {
  if (!Array.isArray(allowlist)) return "Allowlist inválida: use uma lista de ferramentas.";
  if (allowlist.length > AUTONOMOUS_TOOL_ALLOWLIST.size) return "Allowlist acima do limite.";
  const seen = new Set();
  for (const tool of allowlist) {
    if (typeof tool !== "string" || !TOOL_ID_PATTERN.test(tool)) return `Ferramenta inválida: ${tool}.`;
    if (!AUTONOMOUS_TOOL_ALLOWLIST.has(tool)) return `Ferramenta fora da allowlist autônoma: ${tool}.`;
    if (seen.has(tool)) return `Ferramenta duplicada: ${tool}.`;
    seen.add(tool);
  }
  return null;
}

function validateAgentFields({ id, name, personaPromptRef, allowlist, dailyQuota, enabled }) {
  if (typeof id !== "string" || !AGENT_ID_PATTERN.test(id)) return "Id de agente inválido: use letras minúsculas, dígitos e hífens (máx. 32).";
  if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_AGENT_NAME_CHARS) return "Nome de agente inválido.";
  if (personaPromptRef !== undefined && (typeof personaPromptRef !== "string" || !personaPromptRef.trim() || personaPromptRef.length > MAX_PROMPT_REF_CHARS)) {
    return "Referência de prompt inválida.";
  }
  const allowlistError = validateAllowlist(allowlist);
  if (allowlistError) return allowlistError;
  if (!Number.isSafeInteger(dailyQuota) || dailyQuota < 0 || dailyQuota > MAX_DAILY_QUOTA) {
    return `Teto diário inválido: use um inteiro de 0 a ${MAX_DAILY_QUOTA}.`;
  }
  if (typeof enabled !== "boolean") return "enabled inválido: use true/false.";
  return null;
}

/* Read the record, seeding the two Duo personas on first use. The seed is
 * written back so the registry is durable from the first read on. */
async function readRegistry(store, now) {
  const record = await readRecord(store, REGISTRY_KEY, emptyRegistryRecord());
  if (record.agents.length > 0) return { ...record, agents: record.agents.map(normalizeAgent) };
  const seeded = await writeRecord(store, REGISTRY_KEY, { agents: defaultAgents(now) });
  return seeded;
}

/* Internal use ONLY (src/universal-gateway/agent-auth.js): the agents WITH
 * their credential hashes, for token verification. Never expose through a
 * route — public views go through listAgents/getAgent (publicAgent). */
export async function readRegistryAgents(storage, { now } = {}) {
  const record = await withStore(storage, async (store) => readRegistry(store, now));
  return record.agents;
}

export async function listAgents(storage, { now } = {}) {
  const record = await withStore(storage, async (store) => readRegistry(store, now));
  return { agents: record.agents.map(publicAgent), version: record.version, updatedAt: record.updatedAt };
}

export async function getAgent(storage, id, { now } = {}) {
  const record = await withStore(storage, async (store) => readRegistry(store, now));
  const agent = record.agents.find((item) => item.id === id);
  return agent ? publicAgent(agent) : null;
}

/* Register a new agent. Seeded ids ("nash", "fashionbat") are reserved. */
export async function registerAgent(storage, { id, name, persona = null, personaPromptRef = null, allowlist = [], dailyQuota = DEFAULT_DAILY_QUOTA, enabled = true, now } = {}) {
  const fields = {
    id,
    name,
    personaPromptRef: personaPromptRef === null ? undefined : personaPromptRef,
    allowlist,
    dailyQuota,
    enabled,
  };
  const error = validateAgentFields(fields);
  if (error) return { error };
  if (persona !== null && typeof persona !== "string") return { error: "Persona inválida." };
  const createdAt = isoNow(now);
  const agent = {
    id,
    name: name.trim(),
    persona: typeof persona === "string" && persona.trim() ? persona.trim().slice(0, 64) : id,
    personaPromptRef: typeof personaPromptRef === "string" && personaPromptRef.trim() ? personaPromptRef.trim() : null,
    allowlist: [...new Set(allowlist)].sort(),
    dailyQuota,
    enabled,
    seeded: false,
    credentialHash: null,
    revokedAt: null,
    webhookUrl: null,
    webhookSecretHash: null,
    createdAt,
    updatedAt: createdAt,
  };
  return withStore(storage, async (store) => {
    const record = await readRegistry(store, now);
    if (record.agents.some((item) => item.id === id)) return { error: `Agente já registrado: ${id}.` };
    if (record.agents.length >= MAX_AGENTS) return { error: `Limite de agentes atingido (${MAX_AGENTS}).` };
    const saved = await writeRecord(store, REGISTRY_KEY, { ...record, agents: [...record.agents, agent] });
    return { agent: publicAgent(saved.agents.find((item) => item.id === id)) };
  });
}

/* Update an agent. The id is immutable; unknown fields are refused.
 * Credential fields (credentialHash, revokedAt, webhookUrl,
 * webhookSecretHash) are NOT patchable here — only the internal helper
 * updateAgentCredential() (used by agent-auth.js) touches them.
 *
 * Seed guard (U1): a seed agent's allowlist, dailyQuota or enabled can
 * only change with the owner's authorization ({ isOwner: true }). Without
 * it the patch is refused. Name/persona/prompt changes on a seed stay
 * allowed. Validation runs BEFORE the guard, so an invalid value still
 * reports its validation error (not the guard error). */
const SEED_PROTECTED_FIELDS = ["allowlist", "dailyQuota", "enabled"];

export async function updateAgent(storage, id, patch = {}, { now, isOwner = false } = {}) {
  if (typeof id !== "string" || !id) return { error: "Id de agente inválido." };
  const allowed = ["name", "persona", "personaPromptRef", "allowlist", "dailyQuota", "enabled"];
  for (const key of Object.keys(patch)) {
    if (!allowed.includes(key)) return { error: `Campo desconhecido: ${key}.` };
  }
  return withStore(storage, async (store) => {
    const record = await readRegistry(store, now);
    const index = record.agents.findIndex((item) => item.id === id);
    if (index < 0) return { error: "Agente não encontrado." };
    const current = record.agents[index];
    const next = {
      ...current,
      name: patch.name !== undefined ? patch.name : current.name,
      persona: patch.persona !== undefined ? patch.persona : current.persona,
      personaPromptRef: patch.personaPromptRef !== undefined ? patch.personaPromptRef : current.personaPromptRef,
      allowlist: patch.allowlist !== undefined ? patch.allowlist : current.allowlist,
      dailyQuota: patch.dailyQuota !== undefined ? patch.dailyQuota : current.dailyQuota,
      enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
    };
    const error = validateAgentFields({
      id: next.id,
      name: next.name,
      personaPromptRef: next.personaPromptRef === null ? undefined : next.personaPromptRef,
      allowlist: next.allowlist,
      dailyQuota: next.dailyQuota,
      enabled: next.enabled,
    });
    if (error) return { error };
    if (typeof next.persona !== "string" || !next.persona.trim()) return { error: "Persona inválida." };
    if (current.seeded && !isOwner && SEED_PROTECTED_FIELDS.some((key) => patch[key] !== undefined)) {
      return { error: `Agente permanente: alterar allowlist, teto diário ou enabled de ${id} requer autorização do proprietário.` };
    }
    next.name = next.name.trim();
    next.persona = next.persona.trim().slice(0, 64);
    next.personaPromptRef = typeof next.personaPromptRef === "string" && next.personaPromptRef.trim() ? next.personaPromptRef.trim() : null;
    next.allowlist = [...new Set(next.allowlist)].sort();
    next.updatedAt = isoNow(now);
    const agents = record.agents.map((item, i) => (i === index ? next : item));
    const saved = await writeRecord(store, REGISTRY_KEY, { ...record, agents });
    return { agent: publicAgent(saved.agents[index]) };
  });
}

/* Internal use ONLY (src/universal-gateway/agent-auth.js): update an
 * agent's credential fields. These fields are deliberately outside
 * updateAgent's patch allowlist, so no route or caller can touch them.
 * Only the two credential fields are written; everything else is kept.
 * Passing null clears the field (issue overwrites the hash and clears a
 * previous revocation). Returns the PUBLIC agent (hashes stripped). */
export async function updateAgentCredential(storage, id, { credentialHash, revokedAt } = {}, { now } = {}) {
  if (typeof id !== "string" || !id) return { error: "Id de agente inválido." };
  if (credentialHash !== undefined && credentialHash !== null
    && (typeof credentialHash !== "string" || !/^[0-9a-f]{64}$/.test(credentialHash))) {
    return { error: "Hash de credencial inválido." };
  }
  if (revokedAt !== undefined && revokedAt !== null
    && (typeof revokedAt !== "string" || Number.isNaN(Date.parse(revokedAt)))) {
    return { error: "Data de revogação inválida." };
  }
  return withStore(storage, async (store) => {
    const record = await readRegistry(store, now);
    const index = record.agents.findIndex((item) => item.id === id);
    if (index < 0) return { error: "Agente não encontrado." };
    const next = { ...record.agents[index] };
    if (credentialHash !== undefined) next.credentialHash = credentialHash;
    if (revokedAt !== undefined) next.revokedAt = revokedAt;
    next.updatedAt = isoNow(now);
    const agents = record.agents.map((item, i) => (i === index ? next : item));
    const saved = await writeRecord(store, REGISTRY_KEY, { ...record, agents });
    return { agent: publicAgent(saved.agents[index]) };
  });
}

/* Remove an agent. Seed agents ("nash", "fashionbat") are permanent. */
export async function removeAgent(storage, id, { now } = {}) {
  if (typeof id !== "string" || !id) return { error: "Id de agente inválido." };
  return withStore(storage, async (store) => {
    const record = await readRegistry(store, now);
    const agent = record.agents.find((item) => item.id === id);
    if (!agent) return { error: "Agente não encontrado." };
    if (agent.seeded) return { error: `O agente ${id} é permanente e não pode ser removido.` };
    const agents = record.agents.filter((item) => item.id !== id);
    await writeRecord(store, REGISTRY_KEY, { ...record, agents });
    return { removed: true, id };
  });
}

/* Pure route handler for /api/agents*. The Worker mount only translates
 * Request/Response; all logic and all tests run through this function.
 * `storage` is the DO storage adapter (ctx.storage). Returns { status, body }. */
export async function handleRegistryRoute(storage, { method, path, body = null, now } = {}) {
  const normalized = typeof path === "string" ? path.replace(/\/+$/, "") || "/" : "/";
  if (normalized === "/api/agents") {
    if (method === "GET") {
      const list = await listAgents(storage, { now });
      return { status: 200, body: list };
    }
    if (method === "POST") {
      const outcome = await registerAgent(storage, { ...(body || {}), now });
      if (outcome.error) return { status: outcome.error.startsWith("Agente já registrado") ? 409 : 400, body: { error: outcome.error } };
      return { status: 201, body: { agent: outcome.agent } };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  if (normalized.startsWith("/api/agents/")) {
    const id = decodeURIComponent(normalized.slice("/api/agents/".length));
    if (!id || id.includes("/")) return { status: 404, body: { error: "Agente não encontrado." } };
    if (method === "GET") {
      const agent = await getAgent(storage, id, { now });
      if (!agent) return { status: 404, body: { error: "Agente não encontrado." } };
      return { status: 200, body: { agent } };
    }
    if (method === "PATCH" || method === "PUT") {
      const outcome = await updateAgent(storage, id, body || {}, { now });
      if (outcome.error) return { status: outcome.error === "Agente não encontrado." ? 404 : 400, body: { error: outcome.error } };
      return { status: 200, body: { agent: outcome.agent } };
    }
    if (method === "DELETE") {
      const outcome = await removeAgent(storage, id, { now });
      if (outcome.error) return { status: outcome.error === "Agente não encontrado." ? 404 : 400, body: { error: outcome.error } };
      return { status: 200, body: outcome };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  return { status: 404, body: { error: "Rota não encontrada." } };
}

