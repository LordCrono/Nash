/* Supervised Evolution.
 *
 * Proposals are persisted with hypothesis, isolated branch, test evidence
 * and rollback. Evolution never merges, deploys or changes critical
 * permissions: promotion beyond "validated" requires owner authorization
 * recorded outside this module.
 */

const STATUSES = new Set(["proposed", "testing", "validated", "rejected", "superseded"]);

function assertId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new TypeError("Evolution: proposalId inválido.");
  }
  return value;
}

export function createCoreEvolution({ memoryProvider, observability = null } = {}) {
  if (!memoryProvider?.get || !memoryProvider?.put || !memoryProvider?.list) {
    throw new TypeError("Evolution exige memoryProvider do CORE.");
  }
  const key = proposalId => `evolution:${proposalId}`;

  async function propose(input = {}) {
    const proposalId = assertId(input.proposalId);
    for (const field of ["title", "hypothesis", "branch", "rollback"]) {
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new TypeError(`Evolution: ${field} obrigatório.`);
      }
    }
    if (["main", "master"].includes(input.branch.trim())) {
      throw new TypeError("Evolution: proposta deve usar branch isolada, nunca main.");
    }
    const existing = await memoryProvider.get(key(proposalId));
    if (existing) throw new TypeError("Evolution: proposalId já existe.");
    const proposal = {
      version: 1,
      proposalId,
      title: input.title.trim().slice(0, 300),
      hypothesis: input.hypothesis.trim().slice(0, 2_000),
      branch: input.branch.trim().slice(0, 200),
      rollback: input.rollback.trim().slice(0, 1_000),
      status: "proposed",
      evidence: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await memoryProvider.put(key(proposalId), proposal);
    return proposal;
  }

  async function recordEvidence(proposalId, evidence = {}) {
    assertId(proposalId);
    const proposal = await memoryProvider.get(key(proposalId));
    if (!proposal) throw new TypeError("Evolution: proposta não encontrada.");
    if (typeof evidence.check !== "string" || !evidence.check.trim()) {
      throw new TypeError("Evolution: evidence.check obrigatório.");
    }
    proposal.evidence.push({
      check: evidence.check.trim().slice(0, 200),
      value: evidence.value ?? null,
      at: new Date().toISOString(),
    });
    proposal.status = "testing";
    proposal.updatedAt = new Date().toISOString();
    await memoryProvider.put(key(proposalId), proposal);
    return proposal;
  }

  async function evaluate(proposalId, { verdict } = {}) {
    assertId(proposalId);
    const proposal = await memoryProvider.get(key(proposalId));
    if (!proposal) throw new TypeError("Evolution: proposta não encontrada.");
    if (!["validated", "rejected", "superseded"].includes(verdict)) {
      throw new TypeError("Evolution: verdict inválido.");
    }
    if (verdict === "validated") {
      const hasTests = proposal.evidence.some(item =>
        /test|suite/i.test(item.check) && item.value);
      if (!hasTests) {
        throw new TypeError("Evolution: validação exige evidência de testes executados.");
      }
    }
    proposal.status = verdict;
    proposal.updatedAt = new Date().toISOString();
    await memoryProvider.put(key(proposalId), proposal);
    if (observability?.event) {
      try { await observability.event("evolution.evaluated", { proposalId, verdict }); } catch { /* persisted */ }
    }
    return proposal;
  }

  async function list() {
    const keys = await memoryProvider.list("evolution:");
    const proposals = await Promise.all(keys.map(key => memoryProvider.get(key)));
    return proposals.filter(Boolean)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  return Object.freeze({ statuses: STATUSES, propose, recordEvidence, evaluate, list });
}
