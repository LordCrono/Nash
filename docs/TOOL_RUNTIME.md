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


## Multimodal and integration executors

- `voice.realtime`: creates a short-lived OpenAI Realtime client credential. The credential is returned only in the immediate response and is excluded from the execution journal.
- `audio.transcribe`: reads an audio object from R2 and submits it to OpenAI Whisper. Requires explicit confirmation, an allowed audio MIME type and a file no larger than 25 MB.
- `audio.synthesize`: sends up to 4,000 characters to OpenAI TTS after explicit confirmation. The audio is returned to the current response; binary bytes are not retained in the journal.
- `video.submit`: submits a caller-provided ComfyUI workflow after explicit confirmation. The workflow is limited to 48 KB by the ComfyUI executor. The NASH does not claim to generate video unless the configured workflow actually does so.
- `video.status` and `video.retrieve`: query ComfyUI history and produce a protected download path for an output file verified against that job's history.
- `library.upload`, `library.list`, `library.read`, and `library.delete`: use the R2 bucket. Uploads travel as multipart data through the central execution route and are capped at 25 MB. Delete requires explicit confirmation.
- `google.status`, `google.gmail.search`, and `google.drive.search`: use the existing encrypted Google refresh-token record and read-only OAuth scopes. OAuth consent itself remains a browser redirect flow at `/api/google/oauth/start`; the runtime never fabricates user consent.

## Recurring task schedules

- Authenticated API: `GET|POST|PATCH /api/schedules`.
- Agent tool: `schedules.manage` with `list`, `create` and `disable`.
- Schedules are stored in the NASH Durable Object and dispatched by its alarm into the existing durable task queue; they do not run a separate unlimited worker.
- Allowed intervals: 15 minutes to 30 days. At most 25 active schedules. The existing task queue remains capped at 50 records.
- Each due occurrence creates one ordinary durable task with a `scheduleId` and `scheduledFor` marker. Missed intervals are skipped rather than replayed in a burst; the next run is scheduled from the current processing time.
- Creation requires an authenticated same-origin request, optimistic version check, rate limit and secret-redaction validation. Disabling requires the schedule ID and current version.
- A scheduled task still depends on an available, authorized inference provider. Quota exhaustion is recorded as a failure; the scheduler does not bypass provider limits.
- Automated tests validate due-alarm enqueue and task execution with a simulated clock/state. The deployed Preview smoke test validates authenticated create/list/disable and tool registration; it does not wait 15 minutes for a real alarm to fire. Notifications are not included in this scheduler.

## Multi-step missions

`mission.run` accepts 1–8 allowlisted tool steps and executes them sequentially. Inputs may reference a prior result using a restricted path such as `{ "$ref": "steps.0.output.promptId" }`; references to future steps and arbitrary object properties are rejected. Before and after each step, the API writes a monotonic checkpoint to the persistent run journal. A failed step stops the mission; later steps are not executed. A mission is not a background worker and does not continue after the request runtime ends. External operations that return a job ID must be resumed using their status/retrieval tools rather than blindly replayed.

## Privacy and external services

Audio transcription, audio synthesis, Realtime voice, Google search and ComfyUI workflows contact the configured external provider. Audio processing and ComfyUI submission require explicit confirmation in the tool contract. Provider keys remain server-side. Transcription and TTS require an authorized OpenAI API key and may incur provider usage charges; R2 requires a configured bucket binding. Google searches require an existing OAuth grant with read-only Gmail and Drive scopes.
