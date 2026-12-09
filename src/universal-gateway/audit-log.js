/* NASH UNIVERSAL GATEWAY — Audit Log (lote U1).
 *
 * One append-only audit trail for gateway operations, in the same
 * NashMemory DO under a NEW versioned key — nash:gateway-audit:v1.
 * Every entry carries the AUTHENTICATED agentId (this closes the ledger
 * gap: the durable work ledger has an owner field that background writes
 * never fill, because they have no authorship source; gateway entries
 * always do).
 *
 * Entries NEVER store the input in clear text: inputHash is
 * "sha256:" + the SHA-256 hex of the input's JSON form. The hash proves
 * what was sent without keeping it. Nothing here stores a token, a
 * secret or a credential — only hashes and metadata.
 *
 * Scope: "own" lists only the caller's entries; "owner" lists all.
 * Cap 500 entries (the ledger uses 300); older entries are dropped.
 */

import { withStore, readRecord, writeRecord, isoNow, newId } from "../nashverse/store.js";
import { sha256Hex } from "./agent-auth.js";

export const GATEWAY_AUDIT_KEY = "nash:gateway-audit:v1";
export const MAX_AUDIT_ENTRIES = 500;

/* Record one gateway operation. `input` is hashed, never stored.
 * Returns the stored entry (without any input content). */
export async function recordAuditEntry(storage, { agentId, tool, input, status, now } = {}) {
  if (typeof agentId !== "string" || !agentId) return { error: "agentId inválido." };
  if (typeof tool !== "string" || !tool) return { error: "tool inválida." };
  if (typeof status !== "string" || !status) return { error: "status inválido." };
  const inputHash = `sha256:${await sha256Hex(JSON.stringify(input === undefined ? null : input))}`;
  const entry = {
    id: newId(),
    agentId,
    tool,
    inputHash,
    status,
    timestamp: isoNow(now),
  };
  const saved = await withStore(storage, async (store) => {
    const record = await readRecord(store, GATEWAY_AUDIT_KEY, { entries: [] });
    const entries = [...(Array.isArray(record.entries) ? record.entries : []), entry];
    const capped = entries.length > MAX_AUDIT_ENTRIES ? entries.slice(entries.length - MAX_AUDIT_ENTRIES) : entries;
    return writeRecord(store, GATEWAY_AUDIT_KEY, { ...record, entries: capped });
  });
  return { entry: saved.entries[saved.entries.length - 1] };
}

/* List audit entries. Scope "owner" sees everything; scope "own" sees
 * only the entries of the given agentId (required for "own"). */
export async function listAuditEntries(storage, { scope, agentId } = {}) {
  if (scope !== "owner" && scope !== "own") return { error: "Escopo inválido: use own ou owner." };
  if (scope === "own" && (typeof agentId !== "string" || !agentId)) {
    return { error: "agentId obrigatório para o escopo own." };
  }
  const record = await withStore(storage, (store) => readRecord(store, GATEWAY_AUDIT_KEY, { entries: [] }));
  const all = Array.isArray(record.entries) ? record.entries : [];
  const entries = scope === "owner" ? all : all.filter((entry) => entry.agentId === agentId);
  return { entries, total: entries.length };
}
