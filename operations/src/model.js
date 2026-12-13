export const MISSION_STATES = Object.freeze([
  'QUEUED',
  'RUNNING',
  'WAITING',
  'BLOCKED',
  'RETRYING',
  'VALIDATING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);

export const PRIORITIES = Object.freeze({
  P0: { rank: 0, label: 'Recuperação do funcionamento do NASH' },
  P1: { rank: 1, label: 'Chat, backend, navegação e persistência' },
  P2: { rank: 2, label: 'Integrações e agentes' },
  P3: { rank: 3, label: 'NASH Studio e processamento multimodal' },
  P4: { rank: 4, label: 'Expansão do arsenal' },
  P5: { rank: 5, label: 'Melhorias, pesquisa e otimizações' },
});

export const TERMINAL_STATES = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
export const ACTIVE_STATES = new Set(['RUNNING', 'RETRYING', 'VALIDATING']);

const TRANSITIONS = {
  QUEUED: new Set(['RUNNING', 'WAITING', 'BLOCKED', 'CANCELLED']),
  RUNNING: new Set(['WAITING', 'BLOCKED', 'RETRYING', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  WAITING: new Set(['QUEUED', 'RUNNING', 'BLOCKED', 'CANCELLED']),
  BLOCKED: new Set(['QUEUED', 'WAITING', 'CANCELLED']),
  RETRYING: new Set(['RUNNING', 'WAITING', 'BLOCKED', 'FAILED', 'CANCELLED']),
  VALIDATING: new Set(['COMPLETED', 'FAILED', 'BLOCKED', 'RETRYING', 'WAITING', 'CANCELLED']),
  COMPLETED: new Set(),
  FAILED: new Set(['QUEUED']),
  CANCELLED: new Set(['QUEUED']),
};

export function assertTransition(from, to) {
  if (from === to) return;
  if (!TRANSITIONS[from]?.has(to)) {
    throw new Error(`Transição de missão inválida: ${from} -> ${to}`);
  }
}

function asArray(value, field) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new TypeError(`${field} deve ser um array`);
  return [...value];
}

function finiteNonNegative(value, fallback, field) {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new TypeError(`${field} deve ser um número finito >= 0`);
  }
  return number;
}

function nullableNonNegative(value, fallback, field) {
  if (value === null) return null;
  return finiteNonNegative(value, fallback, field);
}

export function normalizeMission(input, now = new Date().toISOString()) {
  if (!input || typeof input !== 'object') throw new TypeError('Missão deve ser um objeto');
  const id = String(input.id ?? '').trim();
  const name = String(input.name ?? '').trim();
  const objective = String(input.objective ?? '').trim();
  if (!id) throw new TypeError('Missão precisa de id exclusivo');
  if (!name) throw new TypeError(`Missão ${id} precisa de nome`);
  if (!objective) throw new TypeError(`Missão ${id} precisa de objetivo`);

  const priority = input.priority ?? 'P5';
  if (!Object.hasOwn(PRIORITIES, priority)) throw new TypeError(`Prioridade inválida: ${priority}`);
  const state = input.state ?? 'QUEUED';
  if (!MISSION_STATES.includes(state)) throw new TypeError(`Estado inválido: ${state}`);

  const resources = input.resources ?? {};
  const checkpoint = input.checkpoint ?? {};
  const steps = asArray(input.steps, 'steps').map((step) => {
    if (typeof step === 'string') return { id: step, name: step };
    if (!step?.id) throw new TypeError(`Etapa da missão ${id} precisa de id`);
    return { id: String(step.id), name: String(step.name ?? step.id) };
  });

  if (!String(input.idempotencyKey ?? id).trim()) throw new TypeError(`Missão ${id} precisa de idempotencyKey`);
  if (new Set(steps.map((step) => step.id)).size !== steps.length) {
    throw new TypeError(`Missão ${id} tem etapas duplicadas`);
  }
  for (const field of ['createdAt', 'updatedAt', 'startedAt', 'finishedAt', 'lastHeartbeatAt']) {
    if (input[field] != null && Number.isNaN(Date.parse(input[field]))) {
      throw new TypeError(`${field} deve ser uma data válida`);
    }
  }
  if (checkpoint.updatedAt != null && Number.isNaN(Date.parse(checkpoint.updatedAt))) {
    throw new TypeError('checkpoint.updatedAt deve ser uma data válida');
  }
  const attempts = finiteNonNegative(input.attempts, 0, 'attempts');
  if (!Number.isInteger(attempts)) throw new TypeError('attempts deve ser inteiro');

  return {
    id,
    name,
    objective,
    priority,
    owner: String(input.owner ?? 'dono'),
    responsible: String(input.responsible ?? 'não atribuído'),
    dependencies: [...new Set(asArray(input.dependencies, 'dependencies').map((item) => String(item).trim()).filter(Boolean))],
    resources: {
      files: asArray(resources.files, 'resources.files').map(String),
      branch: resources.branch ? String(resources.branch) : null,
      environment: resources.environment ? String(resources.environment) : null,
      database: asArray(resources.database, 'resources.database').map(String),
      apis: asArray(resources.apis, 'resources.apis').map(String),
      cpu: nullableNonNegative(resources.cpu, 1, 'resources.cpu'),
      memoryMb: nullableNonNegative(resources.memoryMb, 128, 'resources.memoryMb'),
      storageMb: nullableNonNegative(resources.storageMb, 16, 'resources.storageMb'),
      apiUnits: nullableNonNegative(resources.apiUnits, 1, 'resources.apiUnits'),
    },
    state,
    checkpoint: {
      summary: String(checkpoint.summary ?? 'Checkpoint inicial registrado.'),
      completedSteps: asArray(checkpoint.completedSteps, 'checkpoint.completedSteps').map(String),
      data: checkpoint.data ?? null,
      updatedAt: checkpoint.updatedAt ?? now,
    },
    logs: asArray(input.logs, 'logs'),
    result: input.result ?? null,
    error: input.error ?? null,
    nextAction: String(input.nextAction ?? 'Aguardar seleção pelo orquestrador.'),
    idempotencyKey: String(input.idempotencyKey ?? id).trim(),
    steps,
    attempts,
    maxAttempts: Math.max(1, Math.floor(finiteNonNegative(input.maxAttempts, 3, 'maxAttempts'))),
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    startedAt: input.startedAt ?? null,
    finishedAt: input.finishedAt ?? null,
    lastHeartbeatAt: input.lastHeartbeatAt ?? null,
    paused: Boolean(input.paused),
    blockedReason: input.blockedReason ? String(input.blockedReason) : null,
  };
}

export function compareMissions(a, b) {
  const priority = PRIORITIES[a.priority].rank - PRIORITIES[b.priority].rank;
  if (priority !== 0) return priority;
  return String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id);
}

export function normalizeResourcePath(path) {
  // Canonicalização para detecção de conflito de lock: resolve segmentos
  // '.' e '..', remove barra inicial/duplicada, normaliza separadores e
  // caixa. Sem isso, 'operations/src/../secret.txt', '/operations/secret.txt'
  // e 'OPERATIONS/SECRET.TXT' furavam o lock de 'operations/secret.txt'.
  // Caixa baixa é conservadora: em filesystem case-sensitive pode gerar
  // conflito falso entre arquivos distintos só pela caixa — preferível a
  // deixar duas missões escreverem no mesmo arquivo. Segmentos glob ('*')
  // são preservados; '..' que escaparia da raiz é mantido como '..'.
  const segments = [];
  for (const segment of String(path).trim().replaceAll('\\', '/').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      const last = segments[segments.length - 1];
      if (last !== undefined && last !== '..' && !last.includes('*')) segments.pop();
      else segments.push('..');
      continue;
    }
    segments.push(segment);
  }
  return segments.join('/').toLowerCase();
}

export function resourceKeys(mission) {
  const keys = [];
  for (const file of mission.resources.files) keys.push(`file:${normalizeResourcePath(file)}`);
  if (mission.resources.branch) keys.push(`branch:${mission.resources.branch}`);
  if (mission.resources.environment) keys.push(`environment:${mission.resources.environment}`);
  for (const database of mission.resources.database) keys.push(`database:${database}`);
  for (const api of mission.resources.apis) keys.push(`api:${api}`);
  return [...new Set(keys)];
}
