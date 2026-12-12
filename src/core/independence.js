/* Honest Independence report.
 *
 * Lists real runtime dependencies and whether each is configured, without
 * exposing secret values. Operational autonomy is not absolute
 * independence: Cloudflare, GitHub, model providers and external GPU
 * executors remain dependencies until replaced and proven.
 */

export function createCoreIndependence({ env = {}, router = null, resourceManager = null } = {}) {
  function report() {
    const models = router?.listModelCandidates
      ? router.listModelCandidates({ budget: { maxCostBRL: 0 }, permissions: {} })
      : [];
    const plan = resourceManager?.plan ? resourceManager.plan() : null;
    const dependencies = [
      {
        id: "cloudflare-worker",
        kind: "hosting",
        configured: true,
        replaceable: false,
        note: "Worker + Durable Object NashMemory; deploy/restart ao vivo ainda não provados nesta branch.",
      },
      {
        id: "durable-memory",
        kind: "storage",
        configured: Boolean(env.NASH_MEMORY),
        replaceable: true,
        note: env.NASH_MEMORY
          ? "NASH_MEMORY ligado: scheduler/memória/observabilidade duráveis."
          : "Sem NASH_MEMORY: fallback em memória, sem durabilidade.",
      },
      {
        id: "r2-assets",
        kind: "storage",
        configured: Boolean(env.NASH_ASSETS || env.ASSETS_BUCKET || env.R2),
        replaceable: true,
        note: "Assets grandes por referência; sem bucket aprovado, bytes ficam fora do envelope.",
      },
      {
        id: "github",
        kind: "source-control",
        configured: true,
        replaceable: true,
        note: "Branches/PRs/CI/Pages; merge e deploy de produção exigem autorização do dono.",
      },
      ...models.map(model => ({
        id: `model:${model.provider}`,
        kind: "model-provider",
        configured: model.configured,
        costClass: model.costClass,
        replaceable: true,
        note: model.allowed
          ? "Candidato permitido na política free-first atual."
          : `Bloqueado na política atual: ${model.reason}.`,
      })),
      {
        id: "external-gpu",
        kind: "compute",
        configured: Boolean(plan?.executors?.some(executor =>
          executor.runnable && executor.capabilities?.includes("image-generation"))),
        replaceable: true,
        note: "ComfyUI/Colab/Kaggle são executores externos; sem executor runnable, geração bloqueia honestamente.",
      },
    ];
    return {
      generatedAt: new Date().toISOString(),
      dependencies,
      configured: dependencies.filter(item => item.configured).length,
      total: dependencies.length,
      absoluteIndependence: false,
      statement: "Autonomia operacional supervisionada; dependências externas reais permanecem documentadas.",
    };
  }
  return Object.freeze({ report });
}
