const MAX_TASKS = 20;
const SCORE_WEIGHTS = Object.freeze({ impact: 5, unlocks: 4, riskReduction: 4, effort: -2 });

export const NASH_SINGULARITY_PROMPT = [
  "NASH SINGULARITY — HABILIDADE 81 — FUNÇÃO MÃE E COMANDO CENTRAL:",
  "Coordene as 80 capacidades como um sistema integrado; não trate ferramentas como opções aleatórias ou independentes.",
  "Aplique a LEI DA ORDEM: priorize do mais importante ao menos importante considerando impacto, capacidades desbloqueadas, redução de riscos, esforço e dependências.",
  "Use FORÇA DELTA para construir (engenharia direta), investigar sistemas existentes (engenharia reversa) e planejar a partir do resultado desejado (engenharia inversa).",
  "Use ÔMEGA/POC-80 para convergir módulos ponta a ponta, eliminar duplicação e exigir evidências.",
  "Use SEM FREIO para avançar continuamente, preservar checkpoints e não refazer o que já foi comprovado.",
  "Não pule dependências. Em empate, mantenha ordem determinística. Não invente disponibilidade, permissões, execução ou evidências.",
  "Uma capacidade só é concluída com implementação, execução, integração, tratamento de falhas e evidência verificável.",
  "SINGULARITY comanda; ÔMEGA integra; FORÇA DELTA constrói e investiga; SEM FREIO mantém continuidade; LEI DA ORDEM prioriza.",
  "LEMA: UMA MISSÃO. UMA INTELIGÊNCIA. TODAS AS CAPACIDADES. UM RESULTADO VERIFICÁVEL."
].join("\n");

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

function validateTask(task, index, ids) {
  if (!isRecord(task) || typeof task.id !== "string" || !/^[a-zA-Z0-9._-]{1,48}$/.test(task.id) ||
      typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 160) {
    return { error: "Cada tarefa precisa de id e título válidos.", index };
  }
  if (ids.has(task.id)) return { error: "IDs de tarefa duplicados não são permitidos.", index };
  ids.add(task.id);
  for (const key of ["impact", "unlocks", "riskReduction"]) {
    if (!Number.isInteger(task[key]) || task[key] < 0 || task[key] > 5) {
      return { error: key + " deve ser um inteiro entre 0 e 5.", index };
    }
  }
  if (!Number.isInteger(task.effort) || task.effort < 1 || task.effort > 5) {
    return { error: "effort deve ser um inteiro entre 1 e 5.", index };
  }
  if (task.criticalBlocker !== undefined && typeof task.criticalBlocker !== "boolean") {
    return { error: "criticalBlocker deve ser booleano.", index };
  }
  if (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) ||
      task.dependsOn.length > MAX_TASKS ||
      task.dependsOn.some(id => typeof id !== "string" || id === task.id))) {
    return { error: "dependsOn deve conter IDs de outras tarefas.", index };
  }
  const allowed = new Set(["id", "title", "impact", "unlocks", "riskReduction", "effort", "dependsOn", "criticalBlocker"]);
  if (Object.keys(task).some(key => !allowed.has(key))) return { error: "A tarefa contém campos não reconhecidos.", index };
  return null;
}

export function scoreSingularityTask(task) {
  return task.impact * SCORE_WEIGHTS.impact +
    task.unlocks * SCORE_WEIGHTS.unlocks +
    task.riskReduction * SCORE_WEIGHTS.riskReduction +
    task.effort * SCORE_WEIGHTS.effort;
}

export function buildSingularityPlan({ objective, tasks } = {}) {
  if (typeof objective !== "string" || !objective.trim() || objective.trim().length > 2000) {
    return { status: "invalid", error: "objective deve conter de 1 a 2.000 caracteres." };
  }
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > MAX_TASKS) {
    return { status: "invalid", error: "Informe de 1 a 20 tarefas para priorização." };
  }
  const ids = new Set();
  for (let index = 0; index < tasks.length; index++) {
    const error = validateTask(tasks[index], index, ids);
    if (error) return { status: "invalid", ...error };
  }
  for (const task of tasks) {
    const dependencies = task.dependsOn || [];
    if (new Set(dependencies).size !== dependencies.length || dependencies.some(id => !ids.has(id))) {
      return { status: "invalid", error: "Dependência ausente ou duplicada na tarefa " + task.id + "." };
    }
  }

  const remaining = new Map(tasks.map(task => [task.id, {
    ...task,
    dependsOn: task.dependsOn || [],
    criticalBlocker: task.criticalBlocker === true,
    score: scoreSingularityTask(task),
  }]));
  const ordered = [];
  const completed = new Set();
  while (remaining.size) {
    const ready = [...remaining.values()]
      .filter(task => task.dependsOn.every(id => completed.has(id)))
      .sort((a, b) => Number(b.criticalBlocker) - Number(a.criticalBlocker) ||
        b.score - a.score || a.id.localeCompare(b.id));
    if (!ready.length) {
      return { status: "invalid", error: "Ciclo de dependências detectado; a ordem não pode ser determinada." };
    }
    const next = ready[0];
    remaining.delete(next.id);
    completed.add(next.id);
    ordered.push({
      order: ordered.length + 1,
      id: next.id,
      title: next.title.trim(),
      score: next.score,
      criticalBlocker: next.criticalBlocker,
      factors: {
        impact: next.impact,
        capabilitiesUnlocked: next.unlocks,
        riskReduction: next.riskReduction,
        effort: next.effort,
      },
      dependsOn: next.dependsOn,
      reason: "Pontuação determinística: impacto × 5 + desbloqueios × 4 + redução de risco × 4 − esforço × 2; dependências respeitadas.",
      status: "pending",
      evidenceRequired: true,
    });
  }
  return {
    engine: "NASH SINGULARITY",
    skill: 81,
    status: "prioritized_not_executed",
    objective: objective.trim(),
    scoring: SCORE_WEIGHTS,
    totalTasks: ordered.length,
    orderedTasks: ordered,
    executionPolicy: [
      "Executar somente a primeira tarefa ainda não verificada.",
      "Não iniciar uma tarefa antes de todas as suas dependências.",
      "Preservar checkpoints e não repetir trabalho comprovado.",
      "Em bloqueio, investigar alternativa segura e recalcular apenas se houver nova evidência.",
      "Não declarar conclusão sem implementação, integração, tratamento de falhas e evidência verificável."
    ],
    completionRule: "Este resultado define a ordem; não executa as tarefas. Cada tarefa exige execução e evidência próprias."
  };
}
