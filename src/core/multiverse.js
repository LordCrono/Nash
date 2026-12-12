/* Multiverse/multimodality mission builders.
 *
 * Every modality enters the same MissionEnvelope/Autonomy flow. Builders
 * only assemble honest steps/assets/evidence; unavailable executors and
 * missing authorizations surface as envelope blockers, never as success.
 */

const BUILDERS = {
  "music-video": input => ({
    objective: input.objective || "Produzir videoclipe a partir da música escolhida pelo dono",
    steps: [
      {
        stepId: "analyze-song", role: "music", toolId: "audio.transcribe",
        input: { assetId: input.songAssetId || null },
        acceptance: "áudio analisado com estrutura/letra registradas",
        evidenceRequired: ["audio-analysis"],
      },
      {
        stepId: "visual-concept", role: "planner", toolId: "core.plan",
        dependsOn: ["analyze-song"],
        input: { command: input.objective || "conceito visual do videoclipe" },
        acceptance: "conceito visual e storyboard registrados",
        evidenceRequired: ["plan-output"],
      },
      {
        stepId: "generate-video", role: "video", toolId: "video.submit",
        dependsOn: ["visual-concept"],
        input: { songAssetId: input.songAssetId || null },
        acceptance: "vídeo real gerado e recuperável",
        evidenceRequired: ["mp4"],
      },
      {
        stepId: "review", role: "reviewer", toolId: "compute.inspect",
        dependsOn: ["generate-video"],
        acceptance: "revisão independente do material e das evidências",
        evidenceRequired: ["review-verdict"],
      },
    ],
  }),
  image: input => ({
    objective: input.objective || "Gerar imagem real no Studio",
    steps: [
      {
        stepId: "plan-image", role: "planner", toolId: "core.plan",
        input: { command: input.prompt || input.objective || "imagem" },
        acceptance: "prompt e referências registrados",
        evidenceRequired: ["plan-output"],
      },
      {
        stepId: "generate-image", role: "image", toolId: "image.generate",
        dependsOn: ["plan-image"],
        input: { prompt: input.prompt || "" },
        acceptance: "PNG real com hash",
        evidenceRequired: ["png"],
      },
      {
        stepId: "review-image", role: "reviewer", toolId: "compute.inspect",
        dependsOn: ["generate-image"],
        acceptance: "revisão independente",
        evidenceRequired: ["review-verdict"],
      },
    ],
  }),
  research: input => ({
    objective: input.objective || "Pesquisar e sintetizar com fontes",
    steps: [
      {
        stepId: "plan-research", role: "planner", toolId: "core.plan",
        input: { command: input.objective || "pesquisa" },
        acceptance: "perguntas e critérios registrados",
        evidenceRequired: ["plan-output"],
      },
      {
        stepId: "inspect-resources", role: "analyst", toolId: "compute.inspect",
        dependsOn: ["plan-research"],
        acceptance: "recursos disponíveis inspecionados",
        evidenceRequired: ["executor-state"],
      },
      {
        stepId: "review-research", role: "reviewer", toolId: "core.plan",
        dependsOn: ["inspect-resources"],
        input: { command: "revisar síntese e fontes" },
        acceptance: "veredito independente",
        evidenceRequired: ["review-verdict"],
      },
    ],
  }),
};

export function createCoreMultiverse({ missions } = {}) {
  if (!missions?.create) throw new TypeError("Multiverse exige missões do CORE.");
  return Object.freeze({
    kinds: Object.freeze(Object.keys(BUILDERS)),
    async createMission(kind, input = {}) {
      const builder = BUILDERS[kind];
      if (!builder) throw new TypeError(`Multiverse: kind desconhecido: ${kind}.`);
      const built = builder(input);
      return missions.create({
        missionId: input.missionId,
        projectId: input.projectId || null,
        objective: built.objective,
        origin: kind === "music-video" ? "music" : "studio",
        permissions: input.permissions || { maxTier: 1 },
        budget: input.budget || { maxCostBRL: 0 },
        assets: input.assets || [],
        context: input.context || {},
        plan: { steps: built.steps },
      }, { schedule: input.schedule !== false });
    },
  });
}
