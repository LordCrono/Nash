import {
  ACTIVE_STATES,
  TERMINAL_STATES,
  assertTransition,
  compareMissions,
  normalizeMission,
  resourceKeys,
} from './model.js';
import { ResourceLockManager, detectOperationConflict } from './locks.js';
import { MemoryStore } from './store.js';
import { redact, safeError } from './redact.js';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clone(value) {
  return structuredClone(value);
}

function isRetryable(error) {
  return error?.retryable !== false && error?.blocked !== true;
}

function validateLimit(name, value, { integer = false, min = 0 } = {}) {
  if (!Number.isFinite(value) || value < min || (integer && !Number.isInteger(value))) {
    throw new TypeError(`${name} deve ser ${integer ? 'inteiro ' : ''}finito >= ${min}`);
  }
  return value;
}

export class TaskOrchestrator {
  constructor({
    store = new MemoryStore(),
    executors = {},
    validators = {},
    limits = {},
    retry = {},
    sleep = defaultSleep,
    now = () => Date.now(),
    lockManager = null,
    heartbeatTimeoutMs = 30_000,
    executorTimeoutMs = null,
    quarantineGraceMs = 100,
  } = {}) {
    this.store = store;
    this.executors = new Map(Object.entries(executors));
    this.validators = new Map(Object.entries(validators));
    this.limits = {
      concurrency: validateLimit('limits.concurrency', limits.concurrency ?? 3, { integer: true, min: 1 }),
      cpu: validateLimit('limits.cpu', limits.cpu ?? 4),
      memoryMb: validateLimit('limits.memoryMb', limits.memoryMb ?? 4096),
      storageMb: validateLimit('limits.storageMb', limits.storageMb ?? 8192),
      apiUnits: validateLimit('limits.apiUnits', limits.apiUnits ?? 100),
    };
    this.retry = {
      baseDelayMs: validateLimit('retry.baseDelayMs', retry.baseDelayMs ?? 100),
      maxDelayMs: validateLimit('retry.maxDelayMs', retry.maxDelayMs ?? 5_000),
    };
    this.sleep = sleep;
    this.now = now;
    this.locks = lockManager ?? new ResourceLockManager({ now });
    this.heartbeatTimeoutMs =
      heartbeatTimeoutMs === null ? null : validateLimit('heartbeatTimeoutMs', heartbeatTimeoutMs, { min: 1 });
    this.executorTimeoutMs =
      executorTimeoutMs === null ? null : validateLimit('executorTimeoutMs', executorTimeoutMs, { min: 1 });
    this.quarantineGraceMs = validateLimit('quarantineGraceMs', quarantineGraceMs);

    this.state = null;
    this.initPromise = null;
    this.active = new Map();
    this.executing = new Set();
    this.zombies = new Map();
    this.controllers = new Map();
    this.generations = new Map();
    this.admissionWaiters = [];
    this.saveQueue = Promise.resolve();
    this.persistenceError = null;
    this.stopping = false;
  }

  async init() {
    if (this.state) return this;
    this.initPromise ??= (async () => {
      const loaded = await this.store.load();
      this.state = {
        ...loaded,
        version: loaded.version ?? 1,
        updatedAt: loaded.updatedAt ?? null,
        note: loaded.note ?? null,
        missions: (loaded.missions ?? []).map((mission) => normalizeMission(mission)),
        events: loaded.events ?? [],
      };
      return this;
    })().catch((error) => {
      this.initPromise = null;
      throw error;
    });
    return this.initPromise;
  }

  #iso() {
    return new Date(this.now()).toISOString();
  }

  #mission(id) {
    const mission = this.state.missions.find((item) => item.id === id);
    if (!mission) throw new Error(`Missão não encontrada: ${id}`);
    return mission;
  }

  #redactStateInPlace() {
    this.state.events = redact(this.state.events);
    for (const mission of this.state.missions) {
      mission.name = redact(mission.name);
      mission.objective = redact(mission.objective);
      mission.owner = redact(mission.owner);
      mission.responsible = redact(mission.responsible);
      mission.resources = redact(mission.resources);
      mission.nextAction = redact(mission.nextAction);
      mission.checkpoint.summary = redact(mission.checkpoint.summary);
      mission.checkpoint.data = redact(mission.checkpoint.data);
      mission.logs = redact(mission.logs);
      mission.result = redact(mission.result);
      mission.error = redact(mission.error);
    }
  }

  async #persist() {
    this.#redactStateInPlace();
    this.state.updatedAt = this.#iso();
    const snapshot = clone(this.state);
    const operation = this.saveQueue
      .catch(() => {})
      .then(async () => {
        await this.store.save(snapshot);
        this.persistenceError = null;
      })
      .catch((error) => {
        this.persistenceError = safeError(error);
        throw error;
      });
    this.saveQueue = operation;
    await operation;
  }

  async #event(type, mission, message, data = null) {
    const event = redact({ at: this.#iso(), type, missionId: mission?.id ?? null, message, data });
    this.state.events.push(event);
    if (this.state.events.length > 1000) this.state.events.splice(0, this.state.events.length - 1000);
    if (mission) {
      mission.logs.push(event);
      if (mission.logs.length > 200) mission.logs.splice(0, mission.logs.length - 200);
      mission.updatedAt = event.at;
    }
    await this.#persist();
    return event;
  }

  async #transition(mission, state, nextAction = mission.nextAction) {
    assertTransition(mission.state, state);
    mission.state = state;
    mission.nextAction = nextAction;
    mission.updatedAt = this.#iso();
    if (TERMINAL_STATES.has(state)) mission.finishedAt = mission.updatedAt;
    await this.#persist();
  }

  async #setWaiting(mission, nextAction) {
    if (mission.state === 'WAITING' && mission.nextAction === nextAction) return;
    await this.#transition(mission, 'WAITING', nextAction);
  }

  async #setBlocked(mission, nextAction, message, data = null, reason = null) {
    mission.blockedReason = reason ?? mission.blockedReason ?? 'external';
    const already = mission.state === 'BLOCKED' && mission.nextAction === nextAction;
    if (!already) await this.#transition(mission, 'BLOCKED', nextAction);
    if (!already && message) await this.#event('blocked', mission, message, data);
  }

  async register(input, { executor = null, validator = null, allowImportedState = false } = {}) {
    await this.init();
    const mission = normalizeMission(input, this.#iso());
    if (!allowImportedState && !['QUEUED', 'WAITING', 'BLOCKED'].includes(mission.state)) {
      throw new TypeError(`register não aceita estado inicial ${mission.state}; importe estado pelo store`);
    }
    const duplicate = this.state.missions.find(
      (item) => item.id === mission.id || item.idempotencyKey === mission.idempotencyKey,
    );
    if (duplicate) {
      if (executor && !this.executors.has(duplicate.id)) this.executors.set(duplicate.id, executor);
      if (validator && !this.validators.has(duplicate.id)) this.validators.set(duplicate.id, validator);
      return { mission: clone(duplicate), duplicate: true, conflicts: [] };
    }

    const conflicts = detectOperationConflict(mission, this.state.missions);
    const graph = new Map(this.state.missions.map((item) => [item.id, item.dependencies]));
    graph.set(mission.id, mission.dependencies);
    const visiting = new Set();
    const visited = new Set();
    const visit = (id) => {
      if (visiting.has(id)) throw new Error(`Dependência circular envolvendo ${id}`);
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dependency of graph.get(id) ?? []) visit(dependency);
      visiting.delete(id);
      visited.add(id);
    };
    visit(mission.id);

    this.state.missions.push(mission);
    if (executor) this.executors.set(mission.id, executor);
    if (validator) this.validators.set(mission.id, validator);
    await this.#event('registered', mission, `Missão registrada em ${mission.state}.`, { conflicts });
    return { mission: clone(mission), duplicate: false, conflicts };
  }

  async get(id) {
    await this.init();
    return clone(this.#mission(id));
  }

  async list() {
    await this.init();
    return clone([...this.state.missions].sort(compareMissions));
  }

  async events() {
    await this.init();
    return clone(this.state.events);
  }

  async checkpoint(id, { summary, data = undefined, completedSteps = undefined } = {}) {
    await this.init();
    const mission = this.#mission(id);
    if (TERMINAL_STATES.has(mission.state)) {
      throw new Error(`Checkpoint não pode alterar missão terminal ${id} (${mission.state})`);
    }
    if (summary !== undefined) mission.checkpoint.summary = redact(String(summary));
    if (data !== undefined) {
      const incoming = redact(data);
      if (this.executing.has(id) && incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        const current = mission.checkpoint.data ?? {};
        mission.checkpoint.data = {
          ...incoming,
          ...current,
          stepResults: { ...(incoming.stepResults ?? {}), ...(current.stepResults ?? {}) },
          ...(current.pendingResult !== undefined ? { pendingResult: current.pendingResult } : {}),
        };
      } else {
        mission.checkpoint.data = incoming;
      }
    }
    if (completedSteps !== undefined) {
      mission.checkpoint.completedSteps = [
        ...new Set([...mission.checkpoint.completedSteps, ...completedSteps.map(String)]),
      ];
    }
    mission.checkpoint.updatedAt = this.#iso();
    mission.lastHeartbeatAt = mission.checkpoint.updatedAt;
    await this.#event('checkpoint', mission, mission.checkpoint.summary, {
      completedSteps: mission.checkpoint.completedSteps,
    });
    return clone(mission);
  }

  async pause(id) {
    await this.init();
    const mission = this.#mission(id);
    if (TERMINAL_STATES.has(mission.state)) return clone(mission);
    mission.paused = true;
    if (!this.executing.has(id)) {
      await this.#setWaiting(mission, 'Pausada pelo operador; retomar para continuar.');
    } else {
      mission.nextAction = 'Pausa solicitada; parar no próximo checkpoint seguro.';
      await this.#persist();
    }
    await this.#event('paused', mission, 'Missão pausada ou pausa cooperativa solicitada.');
    return clone(mission);
  }

  async resume(id, { resetAttempts = false } = {}) {
    await this.init();
    const mission = this.#mission(id);
    if (this.active.has(id) && mission.state === 'CANCELLED') {
      await this.active.get(id).catch(() => {});
    }
    mission.paused = false;
    mission.blockedReason = null;
    if (resetAttempts || ['FAILED', 'CANCELLED'].includes(mission.state)) mission.attempts = 0;
    if (['WAITING', 'BLOCKED', 'FAILED', 'CANCELLED'].includes(mission.state)) {
      mission.error = null;
      mission.finishedAt = null;
      await this.#transition(mission, 'QUEUED', 'Retomada registrada; aguardar seleção.');
    } else {
      await this.#persist();
    }
    await this.#event('resumed', mission, 'Missão retomada.');
    return clone(mission);
  }

  async cancel(id) {
    await this.init();
    const mission = this.#mission(id);
    if (TERMINAL_STATES.has(mission.state)) return clone(mission);
    mission.paused = false;
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1);
    const error = new Error('Cancelada pelo operador');
    error.code = 'CANCELLED';
    error.retryable = false;
    this.controllers.get(id)?.abort(error);
    await this.#transition(mission, 'CANCELLED', 'Cancelada pelo operador; checkpoint preservado.');
    await this.#event('cancelled', mission, 'Missão cancelada sem apagar checkpoint ou logs.');
    this.admissionWaiters = this.admissionWaiters.filter((waiter) => {
      if (waiter.mission.id !== id) return true;
      waiter.resolve(false);
      return false;
    });
    this.#grantAdmission();
    return clone(mission);
  }

  #dependencyStatus(mission) {
    const missing = [];
    const incomplete = [];
    const blocked = [];
    for (const id of mission.dependencies) {
      const dependency = this.state.missions.find((item) => item.id === id);
      if (!dependency) missing.push(id);
      else if (['FAILED', 'CANCELLED', 'BLOCKED'].includes(dependency.state)) blocked.push(id);
      else if (dependency.state !== 'COMPLETED') incomplete.push(id);
    }
    return { missing, incomplete, blocked };
  }

  #usage(excludeId = null) {
    const usage = { cpu: 0, memoryMb: 0, storageMb: 0, apiUnits: 0, concurrency: 0 };
    for (const mission of this.state.missions) {
      if (mission.id === excludeId) continue;
      if (!this.executing.has(mission.id) && !this.zombies.has(mission.id)) continue;
      usage.concurrency += 1;
      usage.cpu += mission.resources.cpu ?? 0;
      usage.memoryMb += mission.resources.memoryMb ?? 0;
      usage.storageMb += mission.resources.storageMb ?? 0;
      usage.apiUnits += mission.resources.apiUnits ?? 0;
    }
    return usage;
  }

  #resourceStatus(mission) {
    const usage = this.#usage(mission.id);
    const fields = ['cpu', 'memoryMb', 'storageMb', 'apiUnits'];
    const impossible = fields.filter(
      (field) => mission.resources[field] === null || mission.resources[field] > this.limits[field],
    );
    const waiting = fields.filter(
      (field) => mission.resources[field] !== null && usage[field] + mission.resources[field] > this.limits[field],
    );
    return { usage, impossible, waiting };
  }

  async #preflight(mission) {
    if (mission.state === 'COMPLETED') return { ready: false, terminal: true };
    if (this.zombies.has(mission.id)) return { ready: false, reason: 'quarantined' };
    if (mission.state === 'BLOCKED' && ['external', 'quarantine', 'validation-quarantine'].includes(mission.blockedReason)) {
      return { ready: false, reason: mission.blockedReason };
    }
    if (['FAILED', 'CANCELLED'].includes(mission.state)) {
      mission.attempts = 0;
      mission.error = null;
      mission.finishedAt = null;
      await this.#transition(mission, 'QUEUED', 'Reexecução explícita registrada; aguardar seleção.');
    }
    if (mission.paused) {
      await this.#setWaiting(mission, 'Pausada pelo operador.');
      return { ready: false, reason: 'paused' };
    }
    const dependencies = this.#dependencyStatus(mission);
    if (dependencies.missing.length > 0) {
      mission.blockedReason = 'missing-dependency';
      await this.#setBlocked(
        mission,
        `Registrar dependências ausentes: ${dependencies.missing.join(', ')}.`,
        'Dependência ausente; demais missões continuam.',
        dependencies,
      );
      return { ready: false, reason: 'missing-dependency' };
    }
    if (dependencies.blocked.length > 0) {
      mission.blockedReason = 'blocked-dependency';
      await this.#setBlocked(
        mission,
        `Resolver dependências bloqueadas/falhas: ${dependencies.blocked.join(', ')}.`,
        'Dependência bloqueada; ecossistema não foi paralisado.',
        dependencies,
      );
      return { ready: false, reason: 'blocked-dependency' };
    }
    if (dependencies.incomplete.length > 0) {
      await this.#setWaiting(mission, `Aguardar dependências: ${dependencies.incomplete.join(', ')}.`);
      return { ready: false, reason: 'waiting-dependency' };
    }
    if (!this.executors.has(mission.id)) {
      mission.blockedReason = 'missing-executor';
      await this.#setBlocked(
        mission,
        'Registrar executor real desta missão no host.',
        'Executor não registrado; nenhuma execução simulada foi feita.',
      );
      return { ready: false, reason: 'missing-executor' };
    }
    const resources = this.#resourceStatus(mission);
    if (resources.impossible.length > 0) {
      mission.blockedReason = 'resource-limit';
      await this.#setBlocked(
        mission,
        `Declarar recursos ou ajustar limites antes de executar: ${resources.impossible.join(', ')}.`,
        'Recursos não declarados ou acima do limite; missão bloqueada sem travar as demais.',
        resources,
      );
      return { ready: false, reason: 'resource-limit' };
    }
    if (resources.waiting.length > 0) {
      await this.#setWaiting(mission, `Aguardar recursos: ${resources.waiting.join(', ')}.`);
      return { ready: false, reason: 'waiting-resource' };
    }
    const conflicts = this.locks.conflicts(mission.id, resourceKeys(mission));
    if (conflicts.length > 0) {
      await this.#setWaiting(
        mission,
        `Aguardar liberação de recursos: ${conflicts.map((item) => item.key).join(', ')}.`,
      );
      return { ready: false, reason: 'waiting-lock', conflicts };
    }
    return { ready: true };
  }

  #slotsUsed() {
    return this.executing.size + this.zombies.size;
  }

  #grantAdmission() {
    this.admissionWaiters.sort((a, b) => compareMissions(a.mission, b.mission));
    while (this.admissionWaiters.length > 0 && this.#slotsUsed() < this.limits.concurrency) {
      const waiter = this.admissionWaiters.shift();
      if (TERMINAL_STATES.has(waiter.mission.state) || this.stopping) {
        waiter.resolve(false);
        continue;
      }
      this.executing.add(waiter.mission.id);
      waiter.resolve(true);
    }
  }

  async #acquireSlot(mission) {
    if (this.stopping || TERMINAL_STATES.has(mission.state)) return false;
    if (this.admissionWaiters.length === 0 && this.#slotsUsed() < this.limits.concurrency) {
      this.executing.add(mission.id);
      return true;
    }
    return new Promise((resolve) => {
      this.admissionWaiters.push({ mission, resolve });
      this.#grantAdmission();
    });
  }

  #releaseSlot(id) {
    this.executing.delete(id);
    this.#grantAdmission();
  }

  #assertGeneration(mission, generation) {
    if (this.generations.get(mission.id) !== generation) {
      const error = new Error('Tentativa substituída; mutação tardia recusada');
      error.code = 'STALE_ATTEMPT';
      error.retryable = false;
      throw error;
    }
  }

  async #guardedCall(mission, generation, controller, invoke) {
    const invokePromise = Promise.resolve().then(invoke);
    invokePromise.catch(() => {});
    const startedAt = this.now();
    mission.lastHeartbeatAt = this.#iso();

    let timer;
    const guard = new Promise((_, reject) => {
      const fail = (error) => {
        this.generations.set(mission.id, generation + 1);
        controller.abort(error);
        reject(error);
      };
      const check = () => {
        if (controller.signal.aborted) {
          reject(controller.signal.reason ?? new Error('Execução abortada'));
          return;
        }
        const elapsed = this.now() - startedAt;
        const heartbeatAge = this.now() - Date.parse(mission.lastHeartbeatAt);
        if (this.executorTimeoutMs !== null && elapsed >= this.executorTimeoutMs) {
          const error = new Error(`Executor excedeu timeout de ${this.executorTimeoutMs}ms`);
          error.code = 'EXECUTOR_TIMEOUT';
          fail(error);
          return;
        }
        if (this.heartbeatTimeoutMs !== null && heartbeatAge > this.heartbeatTimeoutMs) {
          const error = new Error(`Executor sem heartbeat há ${heartbeatAge}ms`);
          error.code = 'EXECUTOR_STUCK';
          fail(error);
          return;
        }
        const interval = Math.max(
          10,
          Math.min(1000, (this.heartbeatTimeoutMs ?? 1000) / 4, (this.executorTimeoutMs ?? 1000) / 4),
        );
        timer = setTimeout(check, interval);
      };
      controller.signal.addEventListener('abort', check, { once: true });
      check();
    });

    try {
      const result = await Promise.race([invokePromise, guard]);
      return { quarantined: false, result };
    } catch (error) {
      const settled = await Promise.race([
        invokePromise.then(
          () => true,
          () => true,
        ),
        defaultSleep(this.quarantineGraceMs).then(() => false),
      ]);
      if (settled) throw error;
      return { quarantined: true, error, invokePromise };
    } finally {
      clearTimeout(timer);
    }
  }

  async #callExecutor(mission, executor, controller, generation) {
    const context = {
      mission: clone(mission),
      idempotencyKey: mission.idempotencyKey,
      signal: controller.signal,
      heartbeat: async () => {
        this.#assertGeneration(mission, generation);
        mission.lastHeartbeatAt = this.#iso();
        await this.#persist();
      },
      checkpoint: async (checkpoint) => {
        this.#assertGeneration(mission, generation);
        return this.checkpoint(mission.id, checkpoint);
      },
      log: async (message, data = null) => {
        this.#assertGeneration(mission, generation);
        return this.#event('log', mission, String(message), data);
      },
    };

    const invoke = async () => {
      if (mission.steps.length === 0) {
        if (typeof executor !== 'function') throw new TypeError('Executor sem etapas deve ser uma função');
        return executor(context);
      }
      const stepResults = { ...(mission.checkpoint.data?.stepResults ?? {}) };
      for (const step of mission.steps) {
        this.#assertGeneration(mission, generation);
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Execução abortada');
        if (mission.paused) {
          const error = new Error('Pausa cooperativa entre etapas');
          error.code = 'PAUSED';
          error.retryable = false;
          throw error;
        }
        if (mission.checkpoint.completedSteps.includes(step.id)) continue;
        const handler = typeof executor === 'function' ? executor : executor?.[step.id];
        if (typeof handler !== 'function') throw new TypeError(`Executor ausente para etapa ${step.id}`);
        const result = await handler({ ...context, step: clone(step), stepResults: clone(stepResults) });
        this.#assertGeneration(mission, generation);
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Execução abortada');
        stepResults[step.id] = redact(result ?? null);
        mission.checkpoint.completedSteps = [...new Set([...mission.checkpoint.completedSteps, step.id])];
        mission.checkpoint.data = { ...(mission.checkpoint.data ?? {}), stepResults };
        mission.checkpoint.summary = `Etapa ${step.id} concluída.`;
        mission.checkpoint.updatedAt = this.#iso();
        mission.lastHeartbeatAt = mission.checkpoint.updatedAt;
        await this.#event('step-completed', mission, `Etapa ${step.id} concluída e checkpoint salvo.`);
      }
      return { stepResults };
    };

    return this.#guardedCall(mission, generation, controller, invoke);
  }

  // Entrada em quarentena (executor ou validador). O zombie e o handler de
  // assentamento são registrados ANTES de persistir o bloqueio: se o store
  // falhar nesse ponto, o lock continua com dono conhecido e é liberado no
  // assentamento, em vez de vazar permanentemente em processo. A falha de
  // persistência vira persistenceError redigido e a missão fica BLOCKED em
  // memória com próxima ação clara; nenhum erro cru escapa ao chamador.
  async #enterQuarantine(mission, outcome, keys, { reason, nextAction, message, settleNextAction }) {
    mission.error = safeError(outcome.error);
    this.zombies.set(mission.id, outcome.invokePromise);
    outcome.invokePromise
      .catch(() => {})
      .finally(async () => {
        this.zombies.delete(mission.id);
        this.locks.release(mission.id, keys);
        this.#grantAdmission();
        if (settleNextAction && mission.state === 'BLOCKED') {
          mission.nextAction = settleNextAction;
          await this.#event('quarantine-settled', mission, 'Executor em quarentena assentou; locks liberados.');
        }
      })
      .catch((error) => {
        // Assentamento já ocorreu e locks já foram liberados acima; falha
        // ao persistir o evento é registrada (redigida) sem derrubar o host
        // com unhandled rejection.
        this.persistenceError = safeError(error);
      });
    try {
      await this.#setBlocked(mission, nextAction, message, { error: mission.error }, reason);
    } catch (error) {
      this.persistenceError = safeError(error);
      mission.state = 'BLOCKED';
      mission.blockedReason = reason;
      mission.nextAction = nextAction;
      mission.updatedAt = this.#iso();
    }
    // Zombie assentou durante o registro do bloqueio: locks já liberados,
    // próxima ação reflete o assentamento em vez de aguardar para sempre.
    if (settleNextAction && !this.zombies.has(mission.id) && mission.state === 'BLOCKED') {
      mission.nextAction = settleNextAction;
    }
  }

  async execute(id) {
    if (!this.state) await this.init();
    const mission = this.#mission(id);
    if (this.active.has(id)) return this.active.get(id);
    const promise = this.#executeWithAdmission(mission).finally(() => {
      this.active.delete(id);
      this.controllers.delete(id);
    });
    this.active.set(id, promise);
    return promise;
  }

  async #executeWithAdmission(mission) {
    if (this.stopping) return clone(mission);
    const admitted = await this.#acquireSlot(mission);
    if (!admitted) return clone(mission);
    try {
      return await this.#execute(mission);
    } finally {
      this.#releaseSlot(mission.id);
    }
  }

  async #execute(mission) {
    const preflight = await this.#preflight(mission);
    if (!preflight.ready) return clone(mission);

    const keys = resourceKeys(mission);
    let lock = this.locks.tryAcquire(mission.id, keys);
    if (!lock.acquired) {
      await this.#setWaiting(mission, 'Aguardar liberação de recurso compartilhado.');
      return clone(mission);
    }
    let lockHeld = true;
    let quarantined = false;

    try {
      while (true) {
        if (mission.state === 'CANCELLED') return clone(mission);
        const generation = (this.generations.get(mission.id) ?? 0) + 1;
        this.generations.set(mission.id, generation);
        const controller = new AbortController();
        this.controllers.set(mission.id, controller);
        mission.attempts += 1;
        mission.startedAt ??= this.#iso();
        mission.error = null;
        mission.blockedReason = null;
        if (mission.state === 'BLOCKED') {
          await this.#transition(mission, 'QUEUED', 'Bloqueio resolvido; aguardar execução.');
        }
        await this.#transition(mission, 'RUNNING', 'Executar etapa atual e registrar checkpoint.');
        await this.#event('started', mission, `Tentativa ${mission.attempts} iniciada.`);

        try {
          let outcome;
          if (mission.checkpoint.data?.pendingResult !== undefined) {
            outcome = { quarantined: false, result: mission.checkpoint.data.pendingResult };
          } else {
            outcome = await this.#callExecutor(
              mission,
              this.executors.get(mission.id),
              controller,
              generation,
            );
          }
          if (outcome.quarantined) {
            quarantined = true;
            await this.#enterQuarantine(mission, outcome, keys, {
              reason: 'quarantine',
              nextAction: 'Executor em quarentena após timeout/heartbeat; aguardar assentamento antes de retry.',
              message: 'Tentativa colocada em quarentena; locks preservados e retry não iniciado.',
              settleNextAction: 'Executor assentou; retomar explicitamente do checkpoint.',
            });
            return clone(mission);
          }

          const result = outcome.result;
          if (mission.state === 'CANCELLED') return clone(mission);
          if (mission.paused) {
            mission.attempts = Math.max(0, mission.attempts - 1);
            mission.checkpoint.data = {
              ...(mission.checkpoint.data ?? {}),
              pendingResult: redact(result ?? null),
            };
            mission.checkpoint.summary = 'Resultado preservado em checkpoint durante pausa.';
            mission.checkpoint.updatedAt = this.#iso();
            await this.#transition(mission, 'WAITING', 'Pausada com resultado preservado; retomar para validar/concluir.');
            await this.#event('paused', mission, 'Pausa aplicada sem descartar resultado nem repetir executor.');
            return clone(mission);
          }

          const validator = this.validators.get(mission.id);
          if (validator) {
            await this.#transition(mission, 'VALIDATING', 'Validar resultado antes de concluir.');
            const validation = await this.#guardedCall(mission, generation, controller, () =>
              validator(clone(mission), redact(result)),
            );
            if (validation.quarantined) {
              quarantined = true;
              await this.#enterQuarantine(mission, validation, keys, {
                reason: 'validation-quarantine',
                nextAction: 'Validador em quarentena após timeout/heartbeat; aguardar assentamento.',
                message: 'Validação colocada em quarentena; locks preservados.',
                settleNextAction: null,
              });
              return clone(mission);
            }
            if (mission.state === 'CANCELLED') return clone(mission);
            if (mission.paused) {
              mission.attempts = Math.max(0, mission.attempts - 1);
              mission.checkpoint.data = {
                ...(mission.checkpoint.data ?? {}),
                pendingResult: redact(result ?? null),
              };
              await this.#transition(mission, 'WAITING', 'Pausada durante validação; retomar para validar/concluir.');
              return clone(mission);
            }
            if (validation.result === false) {
              const error = new Error('Validação rejeitou o resultado');
              error.code = 'VALIDATION_FAILED';
              throw error;
            }
          }
          if (mission.state === 'CANCELLED') return clone(mission);
          mission.result = redact(result ?? null);
          mission.error = null;
          if (mission.checkpoint.data?.pendingResult !== undefined) {
            const { pendingResult, ...rest } = mission.checkpoint.data;
            mission.checkpoint.data = rest;
          }
          await this.#transition(mission, 'COMPLETED', 'Concluída; nenhuma próxima ação automática.');
          await this.#event('completed', mission, 'Missão concluída e validada quando aplicável.');
          return clone(mission);
        } catch (error) {
          if (mission.state === 'CANCELLED') return clone(mission);
          if (error?.code === 'SHUTDOWN') {
            mission.attempts = Math.max(0, mission.attempts - 1);
            await this.#setWaiting(mission, 'Encerramento controlado; retomar do checkpoint na próxima execução.');
            await this.#event('shutdown', mission, 'Execução interrompida por encerramento controlado, sem consumir retry.');
            return clone(mission);
          }
          if (error?.code === 'PAUSED') {
            mission.attempts = Math.max(0, mission.attempts - 1);
            await this.#transition(mission, 'WAITING', 'Pausada entre etapas; retomar do checkpoint.');
            await this.#event('paused', mission, 'Pausa cooperativa aplicada sem perder etapas concluídas.');
            return clone(mission);
          }
          mission.error = safeError(error);
          await this.#event('failed-attempt', mission, `Tentativa ${mission.attempts} falhou isoladamente.`, {
            error: mission.error,
            completedSteps: mission.checkpoint.completedSteps,
          });
          if (error?.blocked === true) {
            await this.#setBlocked(
              mission,
              'Resolver bloqueio externo e retomar do checkpoint.',
              'Missão bloqueada; demais operações continuam.',
              { error: mission.error },
            );
            return clone(mission);
          }
          if (!isRetryable(error) || mission.attempts >= mission.maxAttempts) {
            await this.#transition(mission, 'FAILED', 'Corrigir causa raiz e retomar explicitamente do checkpoint.');
            await this.#event('failed', mission, 'Missão falhou sem interromper as demais.', {
              error: mission.error,
            });
            return clone(mission);
          }

          const delay = Math.min(this.retry.maxDelayMs, this.retry.baseDelayMs * 2 ** (mission.attempts - 1));
          await this.#transition(mission, 'RETRYING', `Retry idempotente em ${delay}ms, só da etapa pendente.`);
          await this.#event('retrying', mission, `Retry agendado em processo com backoff de ${delay}ms.`);
          this.locks.release(mission.id, keys);
          lockHeld = false;
          const sleepController = new AbortController();
          this.controllers.set(mission.id, sleepController);
          try {
            await Promise.race([
              this.sleep(delay),
              new Promise((_, reject) => {
                sleepController.signal.addEventListener(
                  'abort',
                  () => reject(sleepController.signal.reason ?? new Error('Retry abortado')),
                  { once: true },
                );
              }),
            ]);
          } catch (sleepError) {
            if (mission.state === 'CANCELLED') return clone(mission);
            if (sleepError?.code === 'SHUTDOWN') {
              mission.attempts = Math.max(0, mission.attempts - 1);
              await this.#setWaiting(mission, 'Encerramento controlado durante retry; retomar do checkpoint.');
              return clone(mission);
            }
            throw sleepError;
          }
          if (mission.state === 'CANCELLED') return clone(mission);
          if (mission.paused) {
            mission.attempts = Math.max(0, mission.attempts - 1);
            await this.#transition(mission, 'WAITING', 'Pausada antes do retry; retomar do checkpoint.');
            return clone(mission);
          }
          lock = this.locks.tryAcquire(mission.id, keys);
          if (!lock.acquired) {
            await this.#transition(mission, 'WAITING', 'Aguardar liberação de recurso compartilhado para retry.');
            return clone(mission);
          }
          lockHeld = true;
        }
      }
    } finally {
      if (lockHeld && !quarantined) this.locks.release(mission.id, keys);
      try {
        await this.#persist();
      } catch (error) {
        // Em quarentena, a missão já está BLOCKED com zombie registrado e
        // lock com dono: falha de persistência aqui é registrada redigida,
        // sem lançar erro cru ao chamador nem mascarar a quarentena.
        if (!quarantined) throw error;
        this.persistenceError = safeError(error);
      }
    }
  }

  async runAvailable({ maxMissions = Number.POSITIVE_INFINITY } = {}) {
    await this.init();
    if (this.stopping) return this.list();
    let started = 0;
    const running = new Map();

    const launchReady = async () => {
      const candidates = [...this.state.missions]
        .filter((mission) => ['QUEUED', 'WAITING', 'BLOCKED'].includes(mission.state))
        .filter((mission) => !running.has(mission.id) && !this.active.has(mission.id))
        .sort(compareMissions);
      for (const mission of candidates) {
        if (started >= maxMissions || this.stopping) break;
        if (running.size >= this.limits.concurrency) break;
        if (this.#slotsUsed() >= this.limits.concurrency) break;
        const preflight = await this.#preflight(mission);
        if (!preflight.ready) continue;
        started += 1;
        const promise = this.execute(mission.id)
          .catch(async (error) => {
            await this.#event('orchestrator-error', mission, 'Erro isolado ao executar missão.', {
              error: safeError(error),
            }).catch(() => {});
            return clone(mission);
          })
          .finally(() => running.delete(mission.id));
        running.set(mission.id, promise);
      }
    };

    await launchReady();
    while (running.size > 0) {
      await Promise.race(running.values());
      await launchReady();
    }
    return this.list();
  }

  async recover({ force = false, staleMs = this.heartbeatTimeoutMs ?? 30_000 } = {}) {
    await this.init();
    const recovered = [];
    for (const mission of this.state.missions) {
      if (!ACTIVE_STATES.has(mission.state)) continue;
      if (this.active.has(mission.id) || this.executing.has(mission.id) || this.zombies.has(mission.id)) continue;
      const lastSeen = mission.lastHeartbeatAt ?? mission.startedAt;
      if (!force && lastSeen && this.now() - Date.parse(lastSeen) <= staleMs) continue;
      mission.state = mission.paused ? 'WAITING' : 'QUEUED';
      mission.attempts = Math.max(0, mission.attempts - 1);
      mission.nextAction = 'Retomar do checkpoint preservado após reinicialização do executor.';
      mission.updatedAt = this.#iso();
      recovered.push(mission.id);
      await this.#event('recovered', mission, 'Estado ativo recuperado sem apagar checkpoint, logs ou etapas concluídas.');
    }
    await this.#persist();
    return recovered;
  }

  async checkStuck({ thresholdMs = this.heartbeatTimeoutMs } = {}) {
    await this.init();
    if (thresholdMs === null) return [];
    const now = this.now();
    return this.state.missions
      .filter((mission) => ACTIVE_STATES.has(mission.state))
      .filter((mission) => now - Date.parse(mission.lastHeartbeatAt ?? mission.startedAt ?? mission.updatedAt) > thresholdMs)
      .map((mission) => clone(mission));
  }

  async summary() {
    await this.init();
    const byState = Object.fromEntries(
      ['QUEUED', 'RUNNING', 'WAITING', 'BLOCKED', 'RETRYING', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED'].map(
        (state) => [state, 0],
      ),
    );
    for (const mission of this.state.missions) byState[mission.state] += 1;
    return {
      total: this.state.missions.length,
      byState,
      running: byState.RUNNING + byState.RETRYING + byState.VALIDATING,
      waiting: byState.QUEUED + byState.WAITING,
      blocked: byState.BLOCKED,
      completed: byState.COMPLETED,
      failed: byState.FAILED,
      usage: this.#usage(),
      limits: clone(this.limits),
      locks: this.locks.snapshot(),
      quarantined: [...this.zombies.keys()],
      persistenceError: this.persistenceError,
    };
  }

  async stop({ drain = true } = {}) {
    await this.init();
    this.stopping = true;
    for (const waiter of this.admissionWaiters.splice(0)) waiter.resolve(false);
    if (!drain) {
      const error = new Error('Encerramento controlado sem drenagem');
      error.code = 'SHUTDOWN';
      error.retryable = false;
      for (const [id, controller] of this.controllers) {
        this.generations.set(id, (this.generations.get(id) ?? 0) + 1);
        controller.abort(error);
      }
    }
    await Promise.allSettled(this.active.values());
    await this.#persist();
    return this.summary();
  }
}
