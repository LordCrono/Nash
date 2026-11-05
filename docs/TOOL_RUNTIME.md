# NASH Central Tool Runtime

## Purpose

The tool registry is discovery metadata. It is not proof that a tool can execute. The central runtime is the execution boundary: it validates a versioned input contract, invokes an allowlisted executor, normalizes the result and persists a run record.

## Authenticated API

- `GET /api/tools`: registry and separate availability/dispatch states.
- `POST /api/tools/execute`: execute one registered tool through the central dispatcher.
- `GET /api/tools/runs`: retrieve the most recent 100 persisted execution records.

Execution requires a valid NASH session, same-origin POST, configured rate limiter and the NASH_MEMORY Durable Object. If durable storage cannot create the initial run checkpoint, the executor is not started.

## Result envelope

Every dispatch returns:

- `contractVersion`
- `runId`
- `toolId`
- `status` (`completed`, `failed`, `invalid` or `unsupported`)
- `output` or a structured `error`
- `timestamps.startedAt` and `timestamps.completedAt`

## Connected tools

- `core.plan`: deterministic NASH Core planning; planning is not command execution.
- `compute.inspect`: checks executor configuration and health.
- `image.generate`: FLUX on Workers AI, with configured ComfyUI as fallback. The image payload is returned in the immediate response; only compact metadata is persisted.
- `comfyui.generate`: submits a generated txt2img workflow after explicit confirmation.
- `comfyui.status`: checks a saved ComfyUI prompt ID and returns its state/output metadata.

Unknown tools are rejected as `unsupported`; a registry entry alone never grants execution.

## Persistence and recovery behavior

A run is first stored as `running` before any executor is called. A terminal result then replaces that checkpoint. If a Worker stops before the final write, the history retains a `running` record. The UI marks it as uncertain and does not automatically replay it, because replaying a submitted external workflow could create duplicate jobs or consume resources twice.

For ComfyUI jobs, persist the returned `promptId`. Use `comfyui.status` to retrieve the workflow state and output metadata. The status lookup needs a valid endpoint and token; generation additionally requires a checkpoint.

The run history retains the latest 100 records. It is an execution journal, not a general-purpose artifact store. Large image bytes are not copied into the journal.

## Safety boundaries

- The dispatcher uses an explicit allowlist; it does not dynamically call arbitrary paths or functions.
- ComfyUI generation requires explicit user confirmation.
- Rate limiting, session validation and same-origin checks are enforced at the API boundary.
- Provider credentials remain server-side.
- A failed or unverified external integration is reported as such; no success is inferred from configuration alone.
- This runtime does not claim automatic retry of uncertain external jobs.
