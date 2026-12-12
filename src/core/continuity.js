/* Product memory and continuity over durable CORE memory.
 *
 * This is the owner-facing layer (decisions, preferences, project context,
 * "continue de onde paramos"), distinct from the raw CORE KV provider.
 * Temporary records expire; permanent records require explicit scope.
 * Every record carries provenance and can be deleted (reversibility).
 */

const KINDS = new Set(["decision", "preference", "fact", "project-context", "open-question"]);

function assertId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new TypeError(`Continuity: ${field} inválido.`);
  }
  return value;
}

export function createCoreContinuity({ memoryProvider, missions = null } = {}) {
  if (!memoryProvider?.get || !memoryProvider?.put || !memoryProvider?.delete || !memoryProvider?.list) {
    throw new TypeError("Continuity exige memoryProvider do CORE.");
  }
  const key = (projectId, recordId) => `continuity:${projectId}:${recordId}`;

  async function remember(input = {}) {
    const projectId = assertId(input.projectId, "projectId");
    const recordId = assertId(input.recordId, "recordId");
    if (!KINDS.has(input.kind)) throw new TypeError("Continuity: kind inválido.");
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 4_000) {
      throw new TypeError("Continuity: text inválido.");
    }
    const scope = input.scope || "permanent";
    if (!["permanent", "temporary"].includes(scope)) throw new TypeError("Continuity: scope inválido.");
    const now = new Date();
    const expiresAt = scope === "temporary"
      ? new Date(now.getTime() + Math.min(Math.max(Number(input.ttlMs) || 86_400_000, 1_000), 30 * 86_400_000)).toISOString()
      : null;
    const record = {
      version: 1,
      projectId,
      recordId,
      kind: input.kind,
      text: input.text.trim(),
      scope,
      provenance: String(input.provenance || "owner").slice(0, 200),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt,
    };
    await memoryProvider.put(key(projectId, recordId), record);
    return record;
  }

  async function recall(projectId, { includeExpired = false } = {}) {
    assertId(projectId, "projectId");
    const keys = await memoryProvider.list(`continuity:${projectId}:`);
    const now = Date.now();
    const records = await Promise.all(keys.map(key => memoryProvider.get(key)));
    return records
      .filter(record => record && record.projectId === projectId)
      .filter(record => includeExpired || !record.expiresAt || Date.parse(record.expiresAt) > now)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async function forget(projectId, recordId) {
    assertId(projectId, "projectId");
    assertId(recordId, "recordId");
    return memoryProvider.delete(key(projectId, recordId));
  }

  async function continueProject(projectId) {
    const records = await recall(projectId);
    const allMissions = missions?.list ? await missions.list() : [];
    const projectMissions = allMissions
      .filter(mission => mission.projectId === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latest = projectMissions[0] || null;
    return {
      projectId,
      records,
      memoryRefs: records.map(record => ({
        ref: `continuity:${projectId}:${record.recordId}`,
        excerpt: record.text.slice(0, 500),
        provenance: record.provenance,
      })),
      openQuestions: records.filter(record => record.kind === "open-question").map(record => record.text),
      latestMission: latest ? {
        missionId: latest.missionId,
        objective: latest.objective,
        status: latest.status,
        completedStepIds: latest.checkpoint.completedStepIds,
        nextStepId: latest.checkpoint.nextStepId,
      } : null,
      nextAction: latest?.checkpoint?.nextStepId
        ? `Retomar missão ${latest.missionId} na etapa ${latest.checkpoint.nextStepId}.`
        : records.length
          ? "Contexto recuperado; nenhuma etapa pendente registrada."
          : "Sem contexto registrado para este projeto.",
    };
  }

  return Object.freeze({ remember, recall, forget, continueProject });
}
