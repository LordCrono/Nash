/* Chat automático (Fase 3): retry só em erro transitório do Workers AI.
 * Causa-raiz Ω-05: rejectIfBusy:true rejeita sob concorrência e a
 * tentativa única transformava rejeição momentânea em falha final. */

const TRANSIENT = /busy|capacity|overload|too many requests|rate.?limit|429|timeout|timed out|temporar|unavailable|503|502|500|internal error|connection|network|fetch failed|não retornou texto|no text|empty response/i;

/* Cota diária esgotada (4006) não é transitória: retry contra cota
 * zerada só gasta tempo — erro registrado direto, volta no reset. */
const QUOTA_EXHAUSTED = /\b4006\b|daily free allocation|neurons.*allocation|quota.*exceeded|cota diária/i;

export function isQuotaExhaustedError(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.code);
  return status === 4006 || QUOTA_EXHAUSTED.test(String(error?.message || error || ""));
}

/* Fallback honesto sem IA: cota gratuita esgotada (4006) não pode
 * bloquear a confirmação de recebimento da missão. Texto fixo e
 * determinístico, marcado origem "sistema" — nunca finge ser
 * resposta do Nash nem inventa execução. */
export function deterministicMissionConfirmation(mission) {
  return "Missão recebida e registrada na inbox do NASH. Estado: " +
    String(mission?.estado || "QUEUED") + ". ID: " + String(mission?.id || "—") +
    ". Confirmação automática do sistema (motor de IA indisponível: cota gratuita esgotada); nenhuma execução foi iniciada por esta confirmação.";
}

export function isTransientAiError(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.code);
  if (isQuotaExhaustedError(error)) return false;
  if (status === 429 || (status >= 500 && status < 600)) return true;
  if (status >= 400 && status < 500) return false;
  return TRANSIENT.test(String(error?.message || error || ""));
}

export function redactDiagnostic(error, redact) {
  const raw = String(error?.message || error || "Falha sem diagnóstico");
  const clean = typeof redact === "function" ? redact(raw) : raw;
  return clean.replace(/\s+/g, " ").slice(0, 180);
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function runAiWithRetry(call, options = {}) {
  const attempts = options.attempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 800;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await call(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !isTransientAiError(error)) throw error;
      const backoff = baseDelayMs * 2 ** (attempt - 1);
      await sleep(backoff + Math.floor(random() * 400));
    }
  }
  throw lastError;
}
