export function summarizeMissions(missions, now = Date.now()) {
  const byState = {};
  for (const mission of missions) byState[mission.state] = (byState[mission.state] ?? 0) + 1;
  const resources = missions.reduce(
    (total, mission) => ({
      cpu: total.cpu + (mission.resources?.cpu ?? 0),
      memoryMb: total.memoryMb + (mission.resources?.memoryMb ?? 0),
      storageMb: total.storageMb + (mission.resources?.storageMb ?? 0),
      apiUnits: total.apiUnits + (mission.resources?.apiUnits ?? 0),
    }),
    { cpu: 0, memoryMb: 0, storageMb: 0, apiUnits: 0 },
  );
  return {
    total: missions.length,
    running: (byState.RUNNING ?? 0) + (byState.RETRYING ?? 0) + (byState.VALIDATING ?? 0),
    waiting: (byState.QUEUED ?? 0) + (byState.WAITING ?? 0),
    blocked: byState.BLOCKED ?? 0,
    completed: byState.COMPLETED ?? 0,
    failed: byState.FAILED ?? 0,
    cancelled: byState.CANCELLED ?? 0,
    byState,
    resources,
    generatedAt: new Date(now).toISOString(),
  };
}

export function missionActions(mission, { backendConnected = false } = {}) {
  const definitions = [
    ['start', 'Iniciar', ['QUEUED', 'WAITING', 'BLOCKED', 'FAILED', 'CANCELLED']],
    ['pause', 'Pausar', ['QUEUED', 'RUNNING', 'WAITING', 'BLOCKED', 'RETRYING', 'VALIDATING']],
    [
      'resume',
      'Retomar',
      mission.paused
        ? ['QUEUED', 'RUNNING', 'WAITING', 'BLOCKED', 'RETRYING', 'VALIDATING', 'FAILED', 'CANCELLED']
        : ['WAITING', 'BLOCKED', 'FAILED', 'CANCELLED'],
    ],
    ['cancel', 'Cancelar', ['QUEUED', 'RUNNING', 'WAITING', 'BLOCKED', 'RETRYING', 'VALIDATING']],
  ];
  return definitions.map(([id, label, states]) => ({
    id,
    label,
    enabled: backendConnected && states.includes(mission.state),
    status: backendConnected ? 'backend-connected' : 'pending-backend',
    note: backendConnected ? null : 'pendente — sem backend conectado',
  }));
}
