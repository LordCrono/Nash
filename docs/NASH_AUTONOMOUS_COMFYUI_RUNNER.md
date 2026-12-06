# NASH Autonomous ComfyUI Runner — Architecture Decision

Status: implementation in progress (PR #165)  
Date: 2026-11-16  
Parent: PR #158 — `feat/nash-comfyui-zerogpu-v2`  
Isolation: this document does not merge, deploy, change secrets, enable billing, or alter permissions.

## Goal

Allow the owner to request image/video generation in NASH Studio without opening Colab/Kaggle, running notebook cells, copying tunnel URLs, or polling jobs manually.

The target interaction is: **prompt in NASH → NASH starts/recovers a remote GPU session → ComfyUI executes → NASH retrieves and validates the artifact → Studio displays it.**

## Decision

Use Kaggle's official public API as the first remote-session control plane, with ComfyUI running inside a private Kaggle notebook/script execution. Keep Hugging Face ZeroGPU as a separate image-only fallback. Do not treat ZeroGPU as a ComfyUI host.

Kaggle's documented CLI supports pushing a notebook/kernel to execute it and querying status/output. The public REST endpoint `POST /api/v1/kernels/push` accepts JSON using protobuf JSON lower-camel field names (`newTitle`, `kernelType`, `isPrivate`, `enableInternet`, `machineShape`); the API schema marks `enable_gpu` as deprecated in favor of `machine_shape`. Kaggle documents API tokens for automation and OAuth 2.0 Authorization Code + PKCE for third-party applications. OAuth public clients require a client ID registered with Kaggle, so it is not assumed available to NASH.

References:
- https://www.kaggle.com/docs/api
- https://github.com/Kaggle/kaggle-cli/blob/main/docs/kernels_metadata.md
- https://github.com/Kaggle/kaggle-cli/blob/main/docs/kernels.md
- https://github.com/Kaggle/kaggle-cli/blob/main/docs/kernels.md
- https://github.com/Kaggle/kaggle-cli/issues/1140

## Runtime architecture

1. **NASH Mission API**
   - Accept an image/video mission from the authenticated NASH session.
   - Create a durable mission record before dispatch.
   - Deduplicate by mission/idempotency key.
   - Never expose Kaggle credentials to the browser or notebook output.

2. **Runner controller**
   - Check whether a valid Kaggle ComfyUI session is already registered.
   - If not, submit the private runner kernel through Kaggle's official API.
   - Record Kaggle kernel identity/version and state in the durable mission ledger.
   - Poll status with bounded backoff; respect rate limits and session expiry.
   - Distinguish quota/auth/configuration failures (blocked) from transient platform failures (retryable).

3. **Kaggle GPU runtime**
   - Start the official ComfyUI server and the existing NASH Bearer-authenticated gateway.
   - Start a Cloudflare Quick Tunnel for the gateway.
   - Register the ephemeral HTTPS URL and a newly generated gateway token with NASH over HTTPS.
   - Send a heartbeat and explicit shutdown/expiry signal where possible.
   - Never print the gateway token in notebook logs or include it in public artifacts.
   - Keep Wan 2.1 model downloads opt-in; image generation should not download the additional ~10 GB video model set.

4. **Session registry**
   - Store active tunnel URL, gateway token, Kaggle kernel reference, heartbeat, expiry, and runner state in the existing durable storage layer.
   - Treat the tunnel URL/token as short-lived credentials.
   - Clear expired registrations and never reuse a token from an old runtime.
   - Use a one-time callback nonce bound to the mission/session for runner registration.

5. **ComfyUI adapter**
   - Resolve the active session registration server-side and pass it to the existing ComfyUI adapter.
   - Reuse the existing workflow validation, authenticated gateway, history polling, media MIME validation, and output size limits.
   - Do not make the browser call Kaggle or the tunnel directly.

6. **Artifact delivery**
   - Retrieve output through the authenticated gateway.
   - Validate file type, signature, size, and expected media kind.
   - Persist the artifact in NASH storage where configured and attach it to the mission result.
   - Mark a mission completed only after the artifact is recovered and validated.

## One-time authorization requirement

The current practical path requires the owner to authorize NASH to use their Kaggle account once. The preferred first implementation accepts a Kaggle API token through a secure server-side secret configuration flow (for example, a future NASH owner-only integration setup). The credential must never be pasted into this chat, committed to Git, placed in notebook source, returned by health/status endpoints, or sent to the browser.

Do not claim fully zero-touch onboarding until Kaggle authorization is completed. After secure authorization, routine generation must not require opening Kaggle or manually starting notebooks.

If Kaggle later provides NASH with a registered OAuth public-client ID, prefer OAuth + PKCE with minimum `kernels.get` and `kernels.execute` scopes over a long-lived personal API token.

## Cost and safety invariants

- Free-first; no paid GPU, paid model, billing activation, or credit purchase.
- No fallback to a potentially billable provider without per-request `approvePaidInference: true`; missing consent returns HTTP 402 before model invocation.
- No secrets in source, logs, browser responses, notebook output, or GitHub comments.
- No automatic merge, production deploy, account permission changes, or destructive Kaggle kernel deletion.
- Kaggle GPU availability, quota, runtime limits, and queue time are external constraints; report them honestly.
- If the free GPU is unavailable, queue/hold the mission or offer the separate ZeroGPU image-only route when configured. Do not silently switch to a paid service.

## Implementation sequence

- [x] Add initial server-side Kaggle API submission client with fixed HTTPS host/path, bearer token, timeout, bounded response size, private-kernel metadata, redacted errors, and unit tests (automated execution still pending).
- [x] Add owner-only credential onboarding and health status that reveals only configured/not-configured; token is encrypted in the private Durable Object and excluded from backups.
- [x] Implement private Kaggle runner kernel submission through the API and persist returned kernel ID/version; a real account submission is still unverified.
- [x] Add callback registration with a one-time nonce, expiry checks, replay protection, and durable storage; heartbeat uses the gateway token.
- [ ] Complete runner lifecycle state machine and recovery. Current code covers starting, ready, stale, and expiry; busy/idle and failure polling remain.
- [x] Route Studio image generation and imported video workflows through the active runner without exposing tunnel details to the client; durable mission queue integration remains separate.
- [ ] Add alarm-driven heartbeat recovery and bounded restart retries; heartbeat reporting is implemented, automatic recovery is not.
- [ ] Test the complete path: NASH prompt → Kaggle API submission → GPU runtime → registered tunnel → ComfyUI output → NASH artifact → Studio display.
- [ ] Prove one real PNG before enabling the Wan 2.1 MP4 path.
- [x] Document and expose the one-time authorization step in Portuguese through the NASH Kaggle connection panel.

## Acceptance criteria

The feature is not complete when a kernel is merely submitted or a health endpoint returns online. Completion requires:
- no manual notebook interaction after one-time authorization;
- a durable mission record and observable lifecycle state;
- a real GPU execution confirmed by the remote runtime;
- a real PNG recovered and displayed in NASH Studio;
- a real MP4 recovered and playable in NASH Studio for the video milestone;
- no paid usage or billing changes;
- automated tests for auth failures, quota/rate limits, expired tunnels, duplicate missions, retries, and malformed outputs.

## Integration status

The Worker now supports owner-only Kaggle token onboarding, AES-GCM credential storage in the private Durable Object, private kernel submission, one-time session registration, heartbeat updates, and dynamic ComfyUI routing from Studio. The client payload follows Kaggle's lower-camel REST JSON contract and validates numeric versionNumber / kernelId identifiers. These are implementation and mocked-test claims only: no real authorized Kaggle submission or GPU runtime has been verified yet. GitHub Actions attempts on the current branch have failed before the first job step (empty steps and runner ID 0), so CI results are not available.

## Current known gap

PR #158 currently contains manual Colab/Kaggle notebooks and a static Worker ComfyUI endpoint configuration. It does not yet provision Kaggle kernels, register ephemeral tunnels with NASH, or prove a fully autonomous GPU session. This document deliberately records the gap rather than representing the current integration as autonomous.


## Implementation progress — PR #165

The current isolated branch now adds the following implementation pieces:

- NASH Advanced Tools has an owner-only Kaggle connection panel. The owner supplies the Kaggle API token and a kernel slug once; the token is encrypted with AES-GCM using a key derived from `NASH_SESSION_SECRET` and stored in the private Durable Object. It is not returned to the browser, included in backups, or written to source.
- The Worker can submit the private Kaggle Python runner through the official API using the stored credential.
- The runner template installs ComfyUI, downloads SDXL Base 1.0, starts the authenticated gateway and Cloudflare Quick Tunnel, registers the short-lived endpoint through a one-time callback nonce, and sends heartbeats.
- The Durable Object stores the pending registration and active session, rejects callback replay, and verifies heartbeat credentials.
- The ComfyUI image route can start the Kaggle runner automatically when no active ComfyUI endpoint exists, then use the SDXL quality workflow. Studio waits for the runner-ready signal and retries the original prompt. Imported video workflows use the same startup wait path.
- The API exposes owner-authenticated connect/status/start routes and nonce/token-protected registration/heartbeat callbacks. The public status projection does not expose the tunnel URL or gateway token.

## Still unverified

- The owner has not yet connected a real Kaggle API token through the new NASH panel.
- No real Kaggle kernel submission, GPU boot, tunnel callback, ComfyUI API call, PNG recovery, or Studio rendering has been demonstrated.
- GitHub Actions attempts on this branch have repeatedly failed before the first job step (empty step list and runner ID 0); these runs do not provide test results for the code.
- No MP4 has been generated or recovered.

The next acceptance gate is a real Kaggle authorization and private runner launch, followed by one SDXL PNG delivered back into NASH Studio. Only after that succeeds should the Wan video workflow be enabled.

## Runtime event-loop correction — 2026-11-17

The Kaggle runner performs synchronous HTTP polling with `requests` while the local ComfyUI gateway is served by `aiohttp`. Calling `AppRunner.setup()` and `TCPSite.start()` through `loop.run_until_complete()` initializes the listener, but each call returns with the event loop stopped. The previous runner then blocked in the synchronous tunnel/bootstrap path, so the gateway could not process the Quick Tunnel health request.

PR #165 now:
- starts a dedicated daemon thread running `loop.run_forever()` immediately after the gateway site starts and before the tunnel health check;
- schedules `AppRunner.cleanup()` thread-safely with `asyncio.run_coroutine_threadsafe`;
- stops and joins the loop thread and terminates ComfyUI/tunnel child processes in `finally`;
- imports the Kaggle Torch and aiohttp web modules inside `main()` before their first use;
- keeps the published `public/` runner byte-identical to the audited `scripts/` source and adds a regression contract test.

Local evidence: `python -m py_compile` passed for the updated runner; an isolated Node contract harness passed 1/1; a local aiohttp reproduction timed out with the loop stopped and returned HTTP `ok` after `run_forever()`. These checks do not replace the full repository suite or a real Kaggle GPU/ComfyUI run. No kernel was submitted and no PNG/MP4 was produced.

