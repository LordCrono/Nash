/* Singularity coordinator: one status/next-action surface over the CORE.
 *
 * It aggregates missions, evolution proposals and dependencies, and can
 * coordinate a mission through supervised agents. It does not claim
 * consciousness or absolute independence.
 */

export function createCoreSingularity({
  missions,
  agents = null,
  evolution = null,
  independence = null,
  continuity = null,
} = {}) {
  if (!missions?.list) throw new TypeError("Singularity exige missões do CORE.");

  async function status() {
    const allMissions = await missions.list();
    const byStatus = {};
    for (const mission of allMissions) {
      byStatus[mission.status] = (byStatus[mission.status] || 0) + 1;
    }
    const proposals = evolution?.list ? await evolution.list() : [];
    const dependencies = independence?.report ? independence.report() : null;
    const active = allMissions.find(mission =>
      ["queued", "running", "checkpointed", "planning"].includes(mission.status));
    const blocked = allMissions.find(mission => mission.status === "blocked");
    return {
      generatedAt: new Date().toISOString(),
      missions: { total: allMissions.length, byStatus },
      evolution: {
        total: proposals.length,
        validated: proposals.filter(item => item.status === "validated").length,
        testing: proposals.filter(item => item.status === "testing").length,
      },
      dependencies: dependencies ? {
        configured: dependencies.configured,
        total: dependencies.total,
        absoluteIndependence: false,
      } : null,
      nextAction: active
        ? `Executar/retomar missão ${active.missionId} (${active.status}).`
        : blocked
          ? `Resolver bloqueio da missão ${blocked.missionId} ou registrar decisão do dono.`
          : "Nenhuma missão ativa; aguardar objetivo ou prova final com música escolhida pelo dono.",
      guardrail: "Persistência não é consciência; autonomia operacional não é independência absoluta.",
    };
  }

  async function coordinate(missionId, options = {}) {
    if (!agents?.run) throw new TypeError("Singularity: agentes supervisionados indisponíveis.");
    const run = await agents.run(missionId, options);
    return { run, status: await status() };
  }

  async function continueProject(projectId) {
    if (!continuity?.continueProject) throw new TypeError("Singularity: continuidade indisponível.");
    return continuity.continueProject(projectId);
  }

  return Object.freeze({ status, coordinate, continueProject });
}
