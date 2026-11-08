export function ownsBackgroundLease(job, executionId) {
  return Boolean(job && job.status === "running" &&
    typeof executionId === "string" && executionId.length > 0 &&
    job.executionId === executionId);
}

export function assertBackgroundLeaseOwner(job, executionId) {
  if (!ownsBackgroundLease(job, executionId)) {
    throw new Error("NASH_BACKGROUND_LEASE_LOST: execução substituída; gravação antiga bloqueada.");
  }
  return true;
}
