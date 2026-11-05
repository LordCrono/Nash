export const BLOCKED_RETRY_INTERVAL_MS = 60 * 60 * 1000;

const RECOVERABLE_BLOCK_PATTERN =
  /daily free allocation|neurons.*allocation|quota.*exceeded|capacity.*exceeded|reject.*busy|cota diária|no authorized inference fallback|429|rate.?limit|credential|unauthorized|forbidden|\b401\b|\b403\b|binding unavailable|not configured|não configurad/i;

export function isRecoverableJobBlock(error) {
  return RECOVERABLE_BLOCK_PATTERN.test(String(error || ""));
}

export function getJobFailureDisposition(error, attempts, now = Date.now()) {
  if (isRecoverableJobBlock(error)) {
    return {
      status: "blocked",
      nextAttemptAt: new Date(now + BLOCKED_RETRY_INTERVAL_MS).toISOString(),
      reason: "external_dependency",
    };
  }
  if (Number.isSafeInteger(attempts) && attempts < 3) {
    return { status: "retrying", nextAttemptAt: null, reason: "transient" };
  }
  return { status: "failed", nextAttemptAt: null, reason: "attempt_limit" };
}
