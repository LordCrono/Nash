/* Orçamento de neurons (Conselho Multi-IA Ω, ratificado 2026-12-16).
 * Cota gratuita Workers AI: 10.000 neurons/dia. Prioridades:
 * confirmação > chat > conselho. Conselho só usa até o teto dele,
 * chat até o dele, confirmação pode usar tudo — mas confirmação tem
 * fallback determinístico, então na prática nunca bloqueia missão.
 * Estimativas declaradas, não medição de billing. Dia = UTC. */

export const NEURON_BUDGET_KEY = "nash:neuron-budget:v1";
export const DAILY_NEURONS = 10000;
export const PRIORITY_CAPS = Object.freeze({
  conselho: 7000,     /* reserva 3.000 p/ chat+confirmações */
  chat: 8500,         /* reserva 1.500 p/ confirmações */
  confirmacao: 10000,
});

export function emptyNeuronBudget(now = new Date()) {
  return { day: now.toISOString().slice(0, 10), used: 0, byPriority: { conselho: 0, chat: 0, confirmacao: 0 }, quotaExhaustedAt: null, version: 0, updatedAt: null };
}

export function normalizeNeuronBudget(raw, now = new Date()) {
  const base = emptyNeuronBudget(now);
  if (!raw || typeof raw !== "object" || raw.day !== base.day) return base;
  const num = v => Number.isFinite(v) && v >= 0 ? v : 0;
  base.used = num(raw.used);
  for (const p of Object.keys(PRIORITY_CAPS)) base.byPriority[p] = num(raw.byPriority?.[p]);
  base.quotaExhaustedAt = typeof raw.quotaExhaustedAt === "string" ? raw.quotaExhaustedAt : null;
  base.version = Number.isSafeInteger(raw.version) ? raw.version : 0;
  base.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
  return base;
}

/* Decide sem gastar: estimate = neurons estimados da chamada. */
export function decideNeuronBudget(record, priority, estimate = 0) {
  const cap = PRIORITY_CAPS[priority];
  if (cap === undefined) return { allowed: false, reason: "prioridade_desconhecida", cap: 0, used: record.used, remaining: 0 };
  if (record.quotaExhaustedAt) return { allowed: false, reason: "cota_esgotada_4006", cap, used: record.used, remaining: Math.max(0, cap - record.used) };
  const est = Number.isFinite(estimate) && estimate > 0 ? estimate : 0;
  const allowed = record.used + est <= cap;
  return { allowed, reason: allowed ? "dentro_do_orcamento" : "reserva_prioridade_maior", cap, used: record.used, remaining: Math.max(0, cap - record.used) };
}

export function recordNeuronUsage(record, priority, neurons, now = new Date()) {
  const next = normalizeNeuronBudget(record, now);
  const amount = Number.isFinite(neurons) && neurons > 0 ? neurons : 0;
  next.used = Math.round((next.used + amount) * 10) / 10;
  if (PRIORITY_CAPS[priority] !== undefined) next.byPriority[priority] = Math.round((next.byPriority[priority] + amount) * 10) / 10;
  next.version += 1;
  next.updatedAt = now.toISOString();
  return next;
}

export function markQuotaExhausted(record, now = new Date()) {
  const next = normalizeNeuronBudget(record, now);
  next.quotaExhaustedAt = now.toISOString();
  next.version += 1;
  next.updatedAt = next.quotaExhaustedAt;
  return next;
}

/* Estimativa genérica texto: ~4 chars/token, preço médio conservador. */
export function estimateTextNeurons(promptChars, answerChars, precoIn = 0.10, precoOut = 0.30) {
  const usd = (promptChars / 4 / 1e6) * precoIn + (answerChars / 4 / 1e6) * precoOut;
  return Math.round((usd / 0.011) * 1000 * 10) / 10;
}
