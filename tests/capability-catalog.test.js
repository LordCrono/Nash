import test from "node:test";
import assert from "node:assert/strict";
import { NASH_CAPABILITY_CATALOG, getNashCapabilityCatalog, buildNashCapabilityPrompt } from "../src/capability-catalog.js";

test("official NASH capability catalog contains 89 unique numbered capabilities", () => {
  const catalog = getNashCapabilityCatalog();
  assert.equal(catalog.total, 89);
  assert.equal(catalog.version, 5);
  assert.deepEqual(catalog.capabilities.map(item => item.number), Array.from({ length: 89 }, (_, index) => index + 1));
  assert.equal(new Set(catalog.capabilities.map(item => item.id)).size, 89);
  assert.equal(catalog.capabilities[78].name, "Motor Força Delta");
  assert.equal(catalog.capabilities[79].name, "Protocolo Ômega de Convergência");
});

test("Force Delta is explicitly defined as direct, reverse and inverse engineering", () => {
  const delta = NASH_CAPABILITY_CATALOG[78];
  assert.match(delta.description, /engenharia direta, reversa e inversa/);
  assert.deepEqual(getNashCapabilityCatalog().policy.forceDelta.modalities, ["engenharia direta", "engenharia reversa", "engenharia inversa"]);
});

test("catalog never represents planned capabilities as already completed", () => {
  assert.ok(NASH_CAPABILITY_CATALOG.every(item => item.status === "needs_audit" && item.proofRequired));
  assert.match(buildNashCapabilityPrompt(), /não presumir que estão implementadas/);
});

test("catalog audit separates code-and-test evidence from live runtime verification", () => {
  const catalog = getNashCapabilityCatalog();
  assert.equal(catalog.auditSummary.implementedAwaitingRuntime, 46);
  assert.equal(catalog.auditSummary.inDevelopment, 31);
  assert.equal(catalog.auditSummary.notImplemented, 12);
  assert.equal(catalog.auditSummary.needsAudit, 0);
  assert.equal(catalog.auditSummary.liveRuntimeVerified, 0);
  const chat = catalog.capabilities.find(item => item.id === "intelligence.01");
  assert.equal(chat.status, "implemented_awaiting_runtime_validation");
  assert.ok(chat.evidence.code.includes("src/agent-orchestrator.js"));
  assert.ok(chat.evidence.tests.includes("tests/agent-integration.test.js"));
  const recurring = catalog.capabilities.find(item => item.id === "memory-autonomy.11");
  assert.equal(recurring.status, "implemented_awaiting_runtime_validation");
  assert.ok(recurring.evidence.code.includes("src/memory.js"));
  assert.ok(recurring.evidence.tests.includes("tests/worker.test.js"));
  const browser = catalog.capabilities.find(item => item.id === "control-automation.01");
  assert.equal(browser.status, "not_implemented");
  const colab = catalog.capabilities.find(item => item.id === "compute.03");
  assert.equal(colab.status, "in_development");
  const pdf = catalog.capabilities.find(item => item.id === "files-productivity.05");
  assert.equal(pdf.status, "in_development");
  const omega = catalog.capabilities.find(item => item.id === "delta.02");
  assert.equal(omega.status, "in_development");
  assert.ok(omega.evidence.code.includes("src/mission-sequencer.js"));
  const backup = catalog.capabilities.find(item => item.id === "compute.08");
  assert.equal(backup.status, "implemented_awaiting_runtime_validation");
  assert.ok(backup.evidence.code.includes("src/memory.js"));
  assert.ok(backup.evidence.tests.includes("tests/worker.test.js"));
  const sandbox = catalog.capabilities.find(item => item.id === "development.11");
  assert.equal(sandbox.status, "in_development");
  assert.ok(sandbox.evidence.code.includes("src/sandbox.js"));
  assert.ok(sandbox.evidence.tests.includes("tests/sandbox.test.js"));
  assert.ok(catalog.capabilities.every(item => item.status !== "needs_audit"));
  assert.ok(catalog.capabilities.every(item => item.proofRequired));
});

test("agent capability prompt includes honest evidence status for all targets", () => {
  const prompt = buildNashCapabilityPrompt();
  assert.match(prompt, /implemented_awaiting_runtime_validation/);
  assert.match(prompt, /src\/agent-orchestrator.js/);
  assert.match(prompt, /não significa validação em produção/);
  assert.match(prompt, /NASH SINGULARITY \(HABILIDADE 90\)/);
});


test("Singularity is the mother function and enforces deterministic priority", async () => {
  const catalog = getNashCapabilityCatalog();
  assert.equal(catalog.policy.singularity.id, "nash-singularity-90");
  assert.equal(catalog.policy.singularity.priority, "absolute");
  assert.match(catalog.policy.singularity.law, /Nada é escolhido aleatoriamente/);
  const { rankNashWorkItems } = await import("../src/capability-catalog.js");
  const ranked = rankNashWorkItems([
    { id: "later", impact: 10, unblocks: 0, riskReduction: 0, effort: 10 },
    { id: "blocker", criticalBlocker: true, impact: 1, unblocks: 0, riskReduction: 0, effort: 99 },
    { id: "main", impact: 90, unblocks: 2, riskReduction: 30, effort: 50 }
  ]);
  assert.deepEqual(ranked.map(item => item.id), ["blocker", "main", "later"]);
  assert.throws(() => rankNashWorkItems([{ id: "bad", impact: 101, unblocks: 0, riskReduction: 0, effort: 1 }]), RangeError);
});


test("catalog and runtime priority use the same weighted law instead of lexicographic ranking", async () => {
  const { rankNashWorkItems } = await import("../src/capability-catalog.js");
  const ranked = rankNashWorkItems([
    { id: "impact-only", impact: 100, unblocks: 0, riskReduction: 0, effort: 0 },
    { id: "combined", impact: 80, unblocks: 80, riskReduction: 80, effort: 0 },
  ]);
  assert.equal(ranked[0].id, "combined");
  assert.equal(ranked[0].priorityScore, 1040);
  assert.equal(ranked[1].priorityScore, 500);
});

test("catalog ranking rejects ambiguous critical blocker flags", async () => {
  const { rankNashWorkItems } = await import("../src/capability-catalog.js");
  assert.throws(() => rankNashWorkItems([
    { id: "ambiguous", impact: 1, unblocks: 1, riskReduction: 1, effort: 1, criticalBlocker: "true" },
  ]), /criticalBlocker must be boolean/);
});


test("engineering connectors are catalogued without pretending they are runtime integrations", () => {
  const catalog = getNashCapabilityCatalog();
  const expected = [
    "GitHub — engenharia de repositório",
    "TinyFish — pesquisa e auditoria web",
    "Neon — PostgreSQL e backend",
    "PostHog — observabilidade",
    "Vercel — hospedagem e deploy",
    "Railway — serviços e execução",
    "Render — APIs e hospedagem",
    "Replit — desenvolvimento assistido",
    "Higgsfield — geração audiovisual",
  ];
  const integrations = catalog.capabilities.filter(item => item.groupId === "engineering-integrations");
  assert.deepEqual(integrations.map(item => item.name), expected);
  assert.ok(integrations.every(item => item.status === "not_implemented"));
  assert.ok(integrations.every(item => item.proofRequired));
  assert.ok(integrations.every(item => item.integration?.scope === "chatgpt_engineering_environment"));
  assert.ok(integrations.every(item => item.integration?.runtimeStatus === "not_integrated"));
  assert.ok(integrations.every(item => item.statusLabel === "Não integrado ao runtime NASH"));
  assert.equal(catalog.policy.singularity.role, "função mãe das 89 capacidades");
  assert.match(buildNashCapabilityPrompt(), /NASH SINGULARITY \(HABILIDADE 90\)/);
});
