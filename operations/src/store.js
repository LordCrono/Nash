import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { normalizeMission } from './model.js';
import { redact } from './redact.js';

function clone(value) {
  return structuredClone(value);
}

function hash(content) {
  return createHash('sha256').update(content).digest('hex');
}

function validateState(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Estado de operações deve ser um objeto JSON');
  }
  if ((parsed.version ?? 1) !== 1) {
    throw new Error(`Versão de estado não suportada: ${parsed.version}`);
  }
  if (!Array.isArray(parsed.missions ?? [])) throw new TypeError('missions deve ser um array');
  if (!Array.isArray(parsed.events ?? [])) throw new TypeError('events deve ser um array');

  const missions = (parsed.missions ?? []).map((mission) => {
    const resources = { ...(mission.resources ?? {}) };
    for (const field of ['cpu', 'memoryMb', 'storageMb', 'apiUnits']) {
      if (!(field in resources)) resources[field] = null;
    }
    return normalizeMission({ ...mission, resources });
  });

  const ids = new Set();
  const idempotencyKeys = new Set();
  for (const mission of missions) {
    if (ids.has(mission.id)) throw new Error(`ID de missão duplicado no estado: ${mission.id}`);
    if (idempotencyKeys.has(mission.idempotencyKey)) {
      throw new Error(`idempotencyKey duplicada no estado: ${mission.idempotencyKey}`);
    }
    ids.add(mission.id);
    idempotencyKeys.add(mission.idempotencyKey);
  }

  const graph = new Map(missions.map((mission) => [mission.id, mission.dependencies]));
  const visiting = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (visiting.has(id)) throw new Error(`Dependência circular no estado envolvendo ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of graph.get(id) ?? []) {
      if (graph.has(dependency)) visit(dependency);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const mission of missions) visit(mission.id);

  return {
    ...parsed,
    version: 1,
    updatedAt: parsed.updatedAt ?? null,
    note: parsed.note ?? null,
    missions,
    events: parsed.events ?? [],
  };
}

export class MemoryStore {
  #state;

  constructor(initial = { version: 1, missions: [], events: [] }) {
    this.#state = validateState(clone(initial));
  }

  async load() {
    return clone(this.#state);
  }

  async save(state) {
    this.#state = validateState(clone(redact(state)));
    return clone(this.#state);
  }
}

/**
 * Persistência local versionável em JSON, para um único processo/host.
 *
 * - Saves são serializados dentro da instância, na ordem chamada.
 * - Escrita usa temporário no mesmo diretório, fsync do arquivo, rename e
 *   fsync do diretório quando o sistema permite.
 * - CAS por hash: se outro escritor alterou o arquivo desde o load/último
 *   save desta instância, o save falha explicitamente em vez de sobrescrever.
 *
 * Isso não é lock distribuído nem banco transacional. Escritores simultâneos
 * em máquinas diferentes ainda exigem coordenador externo.
 */
export class JsonFileStore {
  constructor(path) {
    if (!path) throw new TypeError('JsonFileStore precisa de path');
    this.path = path;
    this.sequence = 0;
    this.baseHash = undefined;
    this.queue = Promise.resolve();
  }

  async load() {
    try {
      const content = await readFile(this.path, 'utf8');
      const state = validateState(JSON.parse(content));
      this.baseHash = hash(content);
      return clone(state);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.baseHash = null;
        return { version: 1, updatedAt: null, note: null, missions: [], events: [] };
      }
      throw error;
    }
  }

  async save(state) {
    this.sequence += 1;
    const sequence = this.sequence;
    const operation = this.queue
      .catch(() => {})
      .then(async () => {
        const safeState = validateState(clone(redact(state)));
        const content = `${JSON.stringify(safeState, null, 2)}\n`;

        if (this.baseHash !== undefined) {
          let currentHash = null;
          try {
            currentHash = hash(await readFile(this.path, 'utf8'));
          } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
          }
          if (currentHash !== this.baseHash) {
            const error = new Error('Estado de operações mudou fora desta instância; save recusado para não sobrescrever');
            error.code = 'STORE_CONFLICT';
            throw error;
          }
        }

        await mkdir(dirname(this.path), { recursive: true });
        const temporary = `${this.path}.tmp-${process.pid}-${sequence}`;
        const handle = await open(temporary, 'w');
        try {
          await handle.writeFile(content, 'utf8');
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, this.path);
        try {
          const directory = await open(dirname(this.path), 'r');
          try {
            await directory.sync();
          } finally {
            await directory.close();
          }
        } catch {
          // Alguns sistemas de arquivos não permitem fsync de diretório.
        }
        this.baseHash = hash(content);
        return clone(safeState);
      });
    this.queue = operation;
    return operation;
  }
}
