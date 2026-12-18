/**
 * NASH — Free Resource Manager (Supabase Free-first, R$ 0)
 *
 * Monitora o uso contra as cotas oficiais do plano Free do Supabase
 * (verificadas em 2026-12-13, ver docs/ARQUITETURA.md) e aplica limites
 * internos de segurança ABAIXO das cotas oficiais.
 *
 * Regras:
 * - Nunca contornar cotas, limites ou políticas da plataforma.
 * - Ao atingir o limite interno: interromper operações que consomem cota
 *   (escritas/uploads/chamadas), preservar dados existentes, continuar
 *   permitindo leitura e exclusão (que reduzem uso), registrar o bloqueio.
 * - Nenhum segredo entra em log: apenas nomes de recurso e números de uso.
 */

export const SUPABASE_FREE_QUOTAS = Object.freeze({
  databaseBytes: 500 * 1024 * 1024, // 500 MB
  storageBytes: 1 * 1024 * 1024 * 1024, // 1 GB
  maxFileBytes: 50 * 1024 * 1024, // 50 MB por arquivo
  egressBytesPerMonth: 5 * 1024 * 1024 * 1024, // 5 GB sem cache (+5 GB com cache)
  cachedEgressBytesPerMonth: 5 * 1024 * 1024 * 1024,
  authMau: 50_000,
  activeProjects: 2,
  pauseAfterInactiveDays: 7,
});

/** Limites internos: fração da cota oficial em que o Nash se autolimita. */
export const INTERNAL_LIMITS = Object.freeze({
  warnRatio: 0.7, // alerta preventivo
  blockRatio: 0.9, // corta operações que consomem cota
  // Anti-pausa: ping de atividade bem antes da janela oficial de 7 dias.
  heartbeatIntervalHours: 48,
  heartbeatCriticalHours: 24 * 5, // 5 dias sem atividade = crítico
});

const RESOURCE_QUOTA_KEYS = Object.freeze({
  database: "databaseBytes",
  storage: "storageBytes",
  egress: "egressBytesPerMonth",
  cachedEgress: "cachedEgressBytesPerMonth",
  authMau: "authMau",
});

/** Operações que consomem cota e podem ser cortadas; leitura/exclusão nunca. */
const CONSUMING_OPERATIONS = new Set([
  "insert",
  "update",
  "upload",
  "function-invoke",
  "realtime-broadcast",
]);

export class FreeResourceManager {
  #quotas;
  #limits;
  #blockageLog = [];

  constructor({ quotas = SUPABASE_FREE_QUOTAS, limits = INTERNAL_LIMITS } = {}) {
    this.#quotas = quotas;
    this.#limits = limits;
  }

  /**
   * Avalia um retrato de uso.
   * @param {object} usage - { database?, storage?, egress?, cachedEgress?, authMau? } em bytes/contagem
   * @returns {{ status: "ok"|"warn"|"blocked", resources: object, alerts: string[] }}
   */
  evaluate(usage = {}) {
    const resources = {};
    const alerts = [];
    let status = "ok";

    for (const [resource, quotaKey] of Object.entries(RESOURCE_QUOTA_KEYS)) {
      const used = usage[resource];
      if (typeof used !== "number" || !Number.isFinite(used) || used < 0) continue;
      const quota = this.#quotas[quotaKey];
      const ratio = quota > 0 ? used / quota : 0;
      let resourceStatus = "ok";
      if (ratio >= this.#limits.blockRatio) resourceStatus = "blocked";
      else if (ratio >= this.#limits.warnRatio) resourceStatus = "warn";

      resources[resource] = { used, quota, ratio, status: resourceStatus };
      if (resourceStatus !== "ok") {
        alerts.push(
          `${resource}: ${(ratio * 100).toFixed(1)}% da cota Free (${resourceStatus})`,
        );
      }
      if (resourceStatus === "blocked") status = "blocked";
      else if (resourceStatus === "warn" && status === "ok") status = "warn";
    }

    return { status, resources, alerts };
  }

  /**
   * Decide se uma operação pode prosseguir dado o uso atual e o consumo
   * projetado. Leitura e exclusão sempre podem (preservam/reduzem dados).
   * @returns {{ allowed: boolean, reason: string }}
   */
  canPerform(operation, usage = {}, projected = {}) {
    if (!CONSUMING_OPERATIONS.has(operation)) {
      return { allowed: true, reason: "operação não consome cota" };
    }

    for (const [resource, quotaKey] of Object.entries(RESOURCE_QUOTA_KEYS)) {
      const used = usage[resource];
      if (typeof used !== "number" || !Number.isFinite(used)) continue;
      const extra = typeof projected[resource] === "number" ? projected[resource] : 0;
      const quota = this.#quotas[quotaKey];
      const internalLimit = quota * this.#limits.blockRatio;
      if (used + extra > internalLimit) {
        const reason =
          `${operation} bloqueada: ${resource} atingiria ` +
          `${(((used + extra) / quota) * 100).toFixed(1)}% da cota Free ` +
          `(limite interno ${(this.#limits.blockRatio * 100).toFixed(0)}%)`;
        this.#recordBlockage({ operation, resource, used, projected: extra, quota });
        return { allowed: false, reason };
      }
    }

    return { allowed: true, reason: "dentro dos limites internos" };
  }

  /** Arquivo individual acima do teto do Free nunca sobe. */
  canUploadFile(bytes) {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
      return { allowed: false, reason: "tamanho de arquivo inválido" };
    }
    if (bytes > this.#quotas.maxFileBytes) {
      return {
        allowed: false,
        reason: `arquivo de ${bytes} bytes excede o teto Free de ${this.#quotas.maxFileBytes} bytes`,
      };
    }
    return { allowed: true, reason: "dentro do teto por arquivo" };
  }

  /**
   * Anti-pausa: o projeto Free pausa após ~7 dias de baixa atividade de
   * banco. O Nash gera atividade real programada muito antes disso.
   * @param {number|null} lastActivityAtMs
   * @param {number} nowMs
   * @returns {{ needsHeartbeat: boolean, critical: boolean, hoursSinceActivity: number|null }}
   */
  heartbeatStatus(lastActivityAtMs, nowMs = Date.now()) {
    if (typeof lastActivityAtMs !== "number" || !Number.isFinite(lastActivityAtMs)) {
      return { needsHeartbeat: true, critical: true, hoursSinceActivity: null };
    }
    const hours = (nowMs - lastActivityAtMs) / 3_600_000;
    return {
      needsHeartbeat: hours >= this.#limits.heartbeatIntervalHours,
      critical: hours >= this.#limits.heartbeatCriticalHours,
      hoursSinceActivity: hours,
    };
  }

  /** Registro de bloqueios (sem segredos) para checkpoint/auditoria. */
  blockageLog() {
    return [...this.#blockageLog];
  }

  #recordBlockage(entry) {
    this.#blockageLog.push({ at: new Date().toISOString(), ...entry });
    if (this.#blockageLog.length > 200) this.#blockageLog.shift();
  }
}
