const WEIGHTS = Object.freeze({ impact: 0.35, unlocks: 0.25, riskReduction: 0.20, readiness: 0.10, effort: 0.10 });

function score(value, fallback = 0) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(5, value));
}

function priority(task) {
  return Math.round(1000 * (
    score(task.impact) * WEIGHTS.impact +
    score(task.unlocks) * WEIGHTS.unlocks +
    score(task.riskReduction) * WEIGHTS.riskReduction +
    score(task.readiness) * WEIGHTS.readiness +
    (5 - score(task.effort, 5)) * WEIGHTS.effort
  )) / 1000;
}

export function rankSingularityTasks(tasks) {
  if (!Array.isArray(tasks)) return { status: "invalid", error: "A fila de prioridades deve ser uma lista." };
  const ids = new Set();
  const ranked = [];
  for (const [index, task] of tasks.entries()) {
    if (!task || typeof task !== "object" || typeof task.id !== "string" || !task.id.trim()) {
      return { status: "invalid", error: "Cada tarefa precisa de um identificador válido." };
    }
    if (ids.has(task.id)) return { status: "invalid", error: "Identificador duplicado: " + task.id };
    ids.add(task.id);
    const blockedBy = Array.isArray(task.blockedBy) ? task.blockedBy.filter(Boolean) : [];
    ranked.push({ ...task, blockedBy, status: blockedBy.length ? "blocked" : (task.status || "pending"), priorityScore: priority(task), _order: index });
  }
  ranked.sort((a, b) => Number(a.status === "blocked") - Number(b.status === "blocked") || b.priorityScore - a.priorityScore || a._order - b._order);
  return { status: "ranked", policy: "NASH_SINGULARITY_ORDER_OF_PRIORITY", tasks: ranked.map(({ _order, ...task }, i) => ({ ...task, rank: i + 1 })) };
}

export function selectSingularityNextTask(tasks) {
  const result = rankSingularityTasks(tasks);
  if (result.status !== "ranked") return result;
  const task = result.tasks.find(item => item.status !== "blocked" && !["completed", "cancelled", "skipped"].includes(item.status));
  return { status: task ? "selected" : "no_actionable_task", task: task || null, rankedTasks: result.tasks };
}

export const NASH_SINGULARITY_CONTRACT = Object.freeze({
  name: "NASH SINGULARITY", capability: 81, role: "função mãe e orquestradora",
  law: "toda seleção e execução segue ordem determinística, da maior para a menor prioridade",
  cycle: ["compreender", "planejar", "priorizar", "selecionar", "executar_com_checkpoints", "verificar_evidencias", "aprender"],
  completionRequires: ["implementation", "execution", "integration", "failureHandling", "verifiedEvidence"],
  safety: ["não inventar capacidades", "não contornar permissões", "exigir aprovação humana para ações sensíveis", "não declarar sucesso sem evidência"]
});
