export function ownsBackgroundLease(job, executionId, now = Date.now()) {
  return Boolean(job && job.status === "running" &&
    typeof executionId === "string" && executionId.length > 0 &&
    job.executionId === executionId &&
    Number.isFinite(job.leaseUntil) && job.leaseUntil > now);
}
