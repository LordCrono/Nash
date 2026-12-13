import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink, utimes } from 'node:fs/promises';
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
 * - load() é obrigatório antes do primeiro save() quando o arquivo já
 *   existe: salvar sem carregar sobrescreveria estado desconhecido.
 * - Lockfile exclusivo (`<path>.lock`, open 'wx') serializa escritores de
 *   processos diferentes no mesmo host; a revalidação de hash acontece
 *   dentro do lock. Lock abandonado há mais de lockStaleMs é quebrado
 *   (processo morto).
 * - Durante o save, o holder renova o mtime do lockfile (heartbeat a cada
 *   lockStaleMs/3), então um save legítimo longo não parece abandonado.
 * - Imediatamente antes do rename, o holder reverifica a posse do lock
 *   (token) e o hash atual do arquivo: se o processo foi pausado por mais
 *   de lockStaleMs (ex.: SIGSTOP — heartbeat também para), outro escritor
 *   quebrou o lock e gravou, o save pausado aborta com STORE_CONFLICT em
 *   vez de sobrescrever a versão mais nova (lost update).
 *
 * Limite honesto: isso não é lock distribuído nem banco transacional.
 * Lockfile em filesystem de rede (NFS/SMB) ou entre máquinas não é
 * confiável; escritores em hosts diferentes ainda exigem coordenador
 * externo (ex.: Durable Object). Resta uma janela residual mínima entre a
 * reverificação pré-rename e o rename em si: uma pausa exatamente nesse
 * intervalo, longa o bastante para outro escritor quebrar o lock, gravar
 * e liberar, ainda poderia sobrescrever — não há compare-and-rename
 * atômico no filesystem local para fechar essa janela por completo.
 */
export class JsonFileStore {
  constructor(
    path,
    { lockTimeoutMs = 5000, lockRetryMs = 25, lockStaleMs = 30000, onBeforeRename = null } = {},
  ) {
    if (!path) throw new TypeError('JsonFileStore precisa de path');
    for (const [name, value] of Object.entries({ lockTimeoutMs, lockRetryMs, lockStaleMs })) {
      if (!Number.isFinite(value) || value <= 0) throw new TypeError(`${name} deve ser finito e maior que zero`);
    }
    if (onBeforeRename !== null && typeof onBeforeRename !== 'function') {
      throw new TypeError('onBeforeRename deve ser função ou null');
    }
    this.path = path;
    this.lockPath = `${path}.lock`;
    this.lockTimeoutMs = lockTimeoutMs;
    this.lockRetryMs = lockRetryMs;
    this.lockStaleMs = lockStaleMs;
    // Hook opcional do host (observabilidade/teste), chamado com o
    // temporário já gravado e fsyncado, antes da reverificação e do rename.
    this.onBeforeRename = onBeforeRename;
    this.sequence = 0;
    this.baseHash = undefined;
    this.queue = Promise.resolve();
  }

  async #acquireLock() {
    await mkdir(dirname(this.path), { recursive: true });
    const token = `${process.pid}:${randomBytes(8).toString('hex')}`;
    const deadline = Date.now() + this.lockTimeoutMs;
    for (;;) {
      try {
        const handle = await open(this.lockPath, 'wx');
        await handle.writeFile(token, 'utf8');
        await handle.close();
        return token;
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
      // Lock abandonado por processo morto: quebra após lockStaleMs.
      // Reconfirma token+mtime antes de remover, para não apagar um lock
      // novo criado por outro processo que quebrou o stale antes de nós.
      try {
        const info = await stat(this.lockPath);
        if (Date.now() - info.mtimeMs > this.lockStaleMs) {
          const tokenBefore = await readFile(this.lockPath, 'utf8').catch(() => null);
          const confirm = await stat(this.lockPath);
          const tokenAfter = await readFile(this.lockPath, 'utf8').catch(() => null);
          if (
            tokenBefore !== null &&
            tokenBefore === tokenAfter &&
            confirm.mtimeMs === info.mtimeMs &&
            Date.now() - confirm.mtimeMs > this.lockStaleMs
          ) {
            await unlink(this.lockPath).catch(() => {});
          }
          continue;
        }
      } catch (error) {
        if (error?.code === 'ENOENT') continue;
        throw error;
      }
      if (Date.now() >= deadline) {
        const error = new Error(`Lock do estado de operações ocupado por outro processo há mais de ${this.lockTimeoutMs}ms; save recusado`);
        error.code = 'STORE_LOCK_TIMEOUT';
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, this.lockRetryMs));
    }
  }

  async #releaseLock(token) {
    try {
      // Só remove se o lock ainda é nosso (pode ter sido quebrado como stale).
      if ((await readFile(this.lockPath, 'utf8')) === token) await unlink(this.lockPath);
    } catch {
      // Lock já removido/quebrado: nada a fazer.
    }
  }

  // Heartbeat do holder: renova o mtime enquanto o lock ainda é nosso,
  // para um save longo não ser confundido com lock abandonado.
  async #touchLock(token) {
    try {
      if ((await readFile(this.lockPath, 'utf8')) !== token) return;
      const now = new Date();
      await utimes(this.lockPath, now, now);
    } catch {
      // Lock removido/quebrado: a reverificação pré-rename decide o save.
    }
  }

  #startLockHeartbeat(token) {
    const intervalMs = Math.max(10, Math.floor(this.lockStaleMs / 3));
    const timer = setInterval(() => {
      void this.#touchLock(token);
    }, intervalMs);
    timer.unref?.();
    return timer;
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

        const lockToken = await this.#acquireLock();
        const heartbeat = this.#startLockHeartbeat(lockToken);
        try {
          // Revalidação dentro do lock. A posse e o hash são reverificados
          // de novo imediatamente antes do rename (ver #writeAtomically):
          // se este processo pausar além de lockStaleMs no meio do save, o
          // lock pode ser quebrado e outro escritor gravar nesse intervalo.
          let currentHash = null;
          try {
            currentHash = hash(await readFile(this.path, 'utf8'));
          } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
          }
          if (this.baseHash === undefined && currentHash !== null) {
            const error = new Error('load() obrigatório antes do primeiro save(): o arquivo de estado já existe e salvar sem carregar sobrescreveria estado desconhecido');
            error.code = 'STORE_NOT_LOADED';
            throw error;
          }
          if (this.baseHash !== undefined && currentHash !== this.baseHash) {
            const error = new Error('Estado de operações mudou fora desta instância; save recusado para não sobrescrever');
            error.code = 'STORE_CONFLICT';
            throw error;
          }
          return await this.#writeAtomically(content, safeState, {
            lockToken,
            expectedHash: this.baseHash === undefined ? null : this.baseHash,
          });
        } finally {
          clearInterval(heartbeat);
          await this.#releaseLock(lockToken);
        }
      });
    this.queue = operation;
    return operation;
  }

  async #writeAtomically(content, safeState, { lockToken, expectedHash }) {
    // Nome aleatório + 'wx': um symlink pré-plantado no caminho previsível
    // antigo (tmp-<pid>-<seq>) não é seguido nem sobrescreve a vítima.
    let temporary = null;
    let handle = null;
    for (let attempt = 0; attempt < 10 && handle === null; attempt += 1) {
      temporary = `${this.path}.tmp-${process.pid}-${randomBytes(8).toString('hex')}`;
      try {
        handle = await open(temporary, 'wx');
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
    }
    if (handle === null) throw new Error('Não foi possível criar arquivo temporário exclusivo para o estado');
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } catch (error) {
      await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw error;
    }
    await handle.close();
    try {
      if (this.onBeforeRename) await this.onBeforeRename();
      // Reverificação imediatamente antes do rename: se o lock foi
      // quebrado como stale durante uma pausa deste processo e outro
      // escritor gravou, abortar em vez de sobrescrever (lost update).
      const owner = await readFile(this.lockPath, 'utf8').catch(() => null);
      let currentHash = null;
      try {
        currentHash = hash(await readFile(this.path, 'utf8'));
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      if (owner !== lockToken || currentHash !== expectedHash) {
        const error = new Error(
          'Lock do estado foi quebrado ou o arquivo mudou durante o save; save recusado para não sobrescrever a versão mais nova',
        );
        error.code = 'STORE_CONFLICT';
        throw error;
      }
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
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
  }
}
