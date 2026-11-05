# Durable Job Recovery

NASH durable jobs must preserve their checkpoint when an external dependency is unavailable.

## Recovery policy

- Transient executor errors are retried with the existing bounded short backoff.
- Provider quota, rate-limit, missing binding, missing configuration, and authorization failures move the job to `blocked`, not terminal `failed`.
- A blocked job keeps its checkpoint and receives a delayed retry timestamp (currently one hour).
- The Durable Object alarm rechecks blocked jobs when that timestamp is due. This avoids a tight retry loop while allowing recovery after quota renewal or configuration repair.
- An operator can also resume a blocked job through `tasks.manage`; retry no longer rejects a job merely because its previous failure mentioned quota.
- The alarm preserves the previous checkpoint stage when reclaiming a job.

## Safety boundary

Recovery does not fabricate credentials, bypass provider authorization, evade quotas, or claim an external action succeeded. If no authorized provider is available, the job remains blocked and its checkpoint remains available for later retry.

## Current scope and limitation

This policy hardens the existing generic durable task queue. It does **not** yet make the queue a full mission controller for arbitrary `mission.run` tool sequences. A dedicated mission job payload, per-step tool dispatch, verified evidence persistence, and restart integration remain required before NASH can claim autonomous end-to-end mission execution.
