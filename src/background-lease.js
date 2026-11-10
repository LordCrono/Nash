export function ownsBackgroundLease(job, executionId) {
  return Boolean(job && job.status === "running" &&
    typeof executionId === "string" && executionId.length > 0 &&
    job.executionId === executionId);
}
