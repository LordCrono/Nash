import { TERMINAL_STATES, normalizeResourcePath, resourceKeys } from './model.js';

/**
 * Locks cooperativos em processo.
 *
 * Eles impedem duas missões do mesmo orquestrador de usarem o mesmo arquivo,
 * branch, ambiente, banco ou API ao mesmo tempo. Não são um lock distribuído
 * entre máquinas/processos: essa camada exige um backend coordenador (por
 * exemplo, Durable Object) e permanece pendente de ativação/wiring.
 */

function globToRegExp(pattern) {
  const escaped = pattern
    .split('**')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*'))
    .join('.*');
  return new RegExp(`^${escaped}$`);
}

function filePatternsOverlap(a, b) {
  const left = normalizeResourcePath(a);
  const right = normalizeResourcePath(b);
  if (left === right) return true;
  const leftGlob = left.includes('*');
  const rightGlob = right.includes('*');
  if (leftGlob && globToRegExp(left).test(right)) return true;
  if (rightGlob && globToRegExp(right).test(left)) return true;
  if (leftGlob && rightGlob) {
    const leftPrefix = left.split('*')[0];
    const rightPrefix = right.split('*')[0];
    return leftPrefix.startsWith(rightPrefix) || rightPrefix.startsWith(leftPrefix);
  }
  return false;
}

export function resourceKeysConflict(a, b) {
  const [typeA, ...restA] = String(a).split(':');
  const [typeB, ...restB] = String(b).split(':');
  if (typeA !== typeB) return false;
  const valueA = restA.join(':');
  const valueB = restB.join(':');
  if (typeA === 'file') return filePatternsOverlap(valueA, valueB);
  return valueA === valueB;
}

export class ResourceLockManager {
  #locks = new Map();

  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
  }

  #prune() {
    const now = this.now();
    for (const [key, lock] of this.#locks) {
      if (lock.expiresAt !== null && lock.expiresAt <= now) this.#locks.delete(key);
    }
  }

  conflicts(ownerId, keys) {
    this.#prune();
    const conflicts = [];
    for (const key of keys) {
      for (const [heldKey, lock] of this.#locks) {
        if (lock.ownerId !== ownerId && resourceKeysConflict(key, heldKey)) {
          conflicts.push({
            key,
            heldKey,
            ownerId: lock.ownerId,
            acquiredAt: lock.acquiredAt,
            expiresAt: lock.expiresAt,
          });
        }
      }
    }
    return conflicts;
  }

  tryAcquire(ownerId, keys, { ttlMs = null } = {}) {
    if (ttlMs !== null && (!Number.isFinite(ttlMs) || ttlMs <= 0)) {
      throw new TypeError('ttlMs deve ser finito e maior que zero');
    }
    const uniqueKeys = [...new Set(keys)];
    const conflicts = this.conflicts(ownerId, uniqueKeys);
    if (conflicts.length > 0) return { acquired: false, conflicts, keys: [] };

    const acquiredAt = this.now();
    const expiresAt = ttlMs === null ? null : acquiredAt + ttlMs;
    for (const key of uniqueKeys) {
      const existing = this.#locks.get(key);
      if (existing?.ownerId === ownerId) {
        existing.count += 1;
        // Reaquisição nunca encurta um lease já existente.
        if (existing.expiresAt !== null) {
          existing.expiresAt = expiresAt === null ? null : Math.max(existing.expiresAt, expiresAt);
        }
      } else {
        this.#locks.set(key, { ownerId, count: 1, acquiredAt, expiresAt });
      }
    }
    return { acquired: true, conflicts: [], keys: uniqueKeys };
  }

  release(ownerId, keys) {
    this.#prune();
    for (const key of new Set(keys)) {
      const lock = this.#locks.get(key);
      if (!lock || lock.ownerId !== ownerId) continue;
      lock.count -= 1;
      if (lock.count <= 0) this.#locks.delete(key);
    }
  }

  snapshot() {
    this.#prune();
    return [...this.#locks.entries()].map(([key, lock]) => ({ key, ...lock }));
  }
}

export function detectOperationConflict(candidate, missions) {
  const conflicts = [];
  const candidateKeys = resourceKeys(candidate);
  for (const mission of missions) {
    if (mission.id === candidate.id) continue;
    if (candidate.idempotencyKey && mission.idempotencyKey === candidate.idempotencyKey) {
      conflicts.push({ type: 'duplicate-operation', missionId: mission.id, key: candidate.idempotencyKey });
    }
    if (TERMINAL_STATES.has(mission.state)) continue;
    for (const candidateKey of candidateKeys) {
      for (const heldKey of resourceKeys(mission)) {
        if (resourceKeysConflict(candidateKey, heldKey)) {
          conflicts.push({
            type: candidateKey.split(':')[0],
            missionId: mission.id,
            key: candidateKey,
            heldKey,
          });
        }
      }
    }
  }
  return conflicts;
}
