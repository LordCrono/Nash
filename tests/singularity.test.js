import test from "node:test";
import assert from "node:assert/strict";
import { buildSingularityPlan, scoreSingularityTask, NASH_SINGULARITY_PROMPT } from "../src/singularity.js";

const tasks = [
  { id: "ui", title: "Ajustar interface", impact: 2, unlocks: 0, riskReduction: 1, effort: 2 },
  { id: "ci", title: "Desbloquear CI", impact: 5, unlocks: 4, riskReduction: 5, effort: 2 },
  { id: "catalog", title: "Auditar catálogo", impact: 4, unlocks: 5, riskReduction: 3, effort: 3, dependsOn: ["ci"] },
];

test("Singularity ranks by deterministic impact, unlocks, risk reduction and effort", () => {
  assert.equal(scoreSingularityTask(tasks[1]), 5 * 5 + 4 * 4 + 5 * 4 - 2 * 2);
  const plan = buildSingularityPlan({ objective: "Finalizar o NASH", tasks });
  assert.equal(plan.status, "prioritized_not_executed");
  assert.equal(plan.orderedTasks[0].id, "ci");
  assert.equal(plan.orderedTasks[1].id, "catalog");
  assert.equal(plan.orderedTasks[2].id, "ui");
});

test("Singularity never lets a high-score task jump ahead of its dependency", () => {
  const plan = buildSingularityPlan({
    objective: "Integrar módulo dependente",
    tasks: [
      { id: "dependent", title: "Módulo dependente", impact: 5, unlocks: 5, riskReduction: 5, effort: 1, dependsOn: ["base"] },
      { id: "base", title: "Dependência base", impact: 1, unlocks: 1, riskReduction: 1, effort: 5 },
    ],
  });
  assert.deepEqual(plan.orderedTasks.map(task => task.id), ["base", "dependent"]);
});


test("critical blockers always outrank higher-scoring non-blockers", () => {
  const plan = buildSingularityPlan({
    objective: "Resolver o bloqueio central",
    tasks: [
      { id: "feature", title: "Construir recurso novo", impact: 5, unlocks: 5, riskReduction: 5, effort: 1 },
      { id: "blocker", title: "Resolver bloqueio crítico", impact: 1, unlocks: 0, riskReduction: 0, effort: 5, criticalBlocker: true },
    ],
  });
  assert.equal(plan.orderedTasks[0].id, "blocker");
  assert.equal(plan.orderedTasks[0].criticalBlocker, true);
});

test("Singularity rejects non-boolean critical blocker flags", () => {
  const plan = buildSingularityPlan({
    objective: "Validar prioridade",
    tasks: [{ ...tasks[0], criticalBlocker: "yes" }],
  });
  assert.equal(plan.status, "invalid");
});

test("Singularity rejects duplicate IDs, missing dependencies and dependency cycles", () => {
  const duplicate = buildSingularityPlan({ objective: "x", tasks: [tasks[0], tasks[0]] });
  assert.equal(duplicate.status, "invalid");
  const missing = buildSingularityPlan({ objective: "x", tasks: [{ ...tasks[0], dependsOn: ["missing"] }] });
  assert.equal(missing.status, "invalid");
  const cycle = buildSingularityPlan({
    objective: "x",
    tasks: [
      { id: "a", title: "A", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["b"] },
      { id: "b", title: "B", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["a"] },
    ],
  });
  assert.match(cycle.error, /Ciclo/);
});

test("Singularity validates task count, objective and score boundaries", () => {
  assert.equal(buildSingularityPlan({ objective: "", tasks }).status, "invalid");
  assert.equal(buildSingularityPlan({ objective: "x", tasks: [] }).status, "invalid");
  assert.equal(buildSingularityPlan({ objective: "x", tasks: [{ ...tasks[0], impact: 6 }] }).status, "invalid");
});

test("Singularity prompt establishes the mother-function hierarchy and evidence rules", () => {
  assert.match(NASH_SINGULARITY_PROMPT, /HABILIDADE 81/);
  assert.match(NASH_SINGULARITY_PROMPT, /LEI DA ORDEM/);
  assert.match(NASH_SINGULARITY_PROMPT, /resultado verificável/i);
});
