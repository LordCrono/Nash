# Wukong Runtime — deployment and control boundaries

Status: design note for PR #116. This document does not claim that Black Myth: Wukong is connected to NASH or playable from the NASH interface.

## Confirmed game-hosting path

- Black Myth: Wukong is listed for GeForce NOW through Steam and Epic Games Store.
- ABYA serves Brazil and publishes a Free membership that does not require a payment method to register.
- The player must own the game in a supported store. Free cloud access is subject to server capacity, queueing, plan rules, regional catalogue availability, and session limits.
- The official ABYA page describes the service as a cloud gaming PC, not a general-purpose VM or a supported automation endpoint.

## Critical automation boundary

ABYA's published terms prohibit botting and botting to level characters or farm virtual items (section 3.2). Therefore:

- Treat GeForce NOW / ABYA as a **manual-play streaming option only**.
- Do not connect NASH autonomous input injection, macros, virtual gamepads, or unattended gameplay to a GeForce NOW session.
- Do not represent the ABYA Free tier as a supported NASH autonomous runtime.
- NASH may provide separate strategy explanations or coaching, but this is not equivalent to controlling the live game.

The user must also own a valid copy of the game. This project does not provide game files, bypass DRM, or circumvent store entitlements.

## Runtime modes

| Mode | Host | NASH behavior | Gate |
| --- | --- | --- | --- |
| Cloud manual | GeForce NOW / ABYA | User plays through the provider's supported client; NASH can provide separate guidance | Game entitlement, regional availability, provider rules |
| Local assisted | User-controlled PC running the game | NASH may observe user-supplied frames and suggest actions; user remains in control | Local capture and input permissions |
| Local autonomous | User-controlled PC/runtime | Only considered after compatibility, publisher terms, safe input boundaries, and explicit user enablement | Not implemented; disabled by default |

Google Colab and other notebook GPU products must not be repurposed as remote desktops when their terms prohibit that use. A free notebook GPU is not proof of a compliant Windows gaming VM.

## NASH runtime contract

The current Worker status route is a fail-closed discovery handshake:

- Require a valid NASH session.
- Require the NASH_WUKONG_RUNTIME service binding.
- Require the runtime health response to identify black-myth-wukong, set ready=true, and declare controlProtocol=nash-wukong-v1.
- A reachable runtime is not sufficient to enable controls. Control transport, authorization, bounded commands, cancellation, and runtime-side validation must also exist and be tested.
- Until those conditions are met, controlsEnabled must remain false.

## Acceptance criteria before enabling controls

1. A real, user-controlled host is connected; no placeholder or simulated runtime is accepted as production evidence.
2. Health and control endpoints are authenticated and reject unknown commands, malformed payloads, oversized input, and replayed/stale commands.
3. Manual controls have an explicit emergency stop and a clear connection state.
4. Autonomous mode is unavailable unless the host and game-use terms permit it and the user explicitly enables it.
5. Integration tests exercise a real runtime adapter; static source assertions alone do not count as runtime validation.
6. Preview deployment SHA matches the PR head before claiming the latest Worker code is deployed.

## Current state

- NASH UI and authenticated status handshake are implemented in this PR branch.
- The Preview's /api/wukong/status route has been observed returning HTTP 401 without a session, confirming that the route exists and is protected. This does not prove runtime connectivity.
- No NASH_WUKONG_RUNTIME binding or compatible game runtime has been connected.
- Game controls remain disabled.
- CI jobs have recently failed before runner assignment; no test steps ran in those attempts.

## Updated verification — 2026-11-08

### ABYA / Brazil

- ABYA's current Brazil-facing product page lists Brazil among supported countries and states that the service offers Free and Performance memberships.
- ABYA states that Free registration does not require a payment method and that the user must own the game in a supported store.
- ABYA also warns that the playable catalogue can vary by country. Its current public game catalogue is rendered dynamically and could not be independently inspected for the exact Wukong entry during this check.
- ABYA's own August 2024 announcement explicitly announced Black Myth: Wukong for streaming through GeForce NOW Powered by ABYA, including Steam and Epic Games Store versions. This is positive historical provider evidence, but not a guarantee of current availability in the Brazil catalogue or a guarantee of free-tier access.
- Therefore the safe user-facing status is: **ABYA Free is a legitimate no-payment cloud-gaming option in Brazil; Wukong availability for the user's current region and Free tier must be confirmed inside the ABYA app/catalogue before relying on it.**

### NASH Preview evidence

- Cloudflare's PR deployment comment reports Build Success and Deployment Success for commit 4ce74c9.
- The PR HEAD was 4ce74c9 at verification time; the immutable Preview URL was https://897269e6-nash.craftg131.workers.dev.
- The immutable Preview /api/health endpoint returned status=online with AI, auth, and memory configured.
- The immutable Preview /api/wukong/status endpoint returned HTTP 401 without a session. This confirms that the endpoint is deployed and session-protected; it does not confirm an authenticated status response or a connected runtime.
- No production deployment was performed.

### CI evidence

- The latest NASH CI and NASH Tests runs for commit 4ce74c9 completed with failure before runner assignment.
- Both jobs reported runner_id=0 and steps=0. No test command ran; these runs provide no test pass/fail result for the code.

### Source references

- ABYA Brazil FAQ / plan / region / ownership requirements: https://abya.com/gfn/pt-BR
- ABYA terms, including section 3.2 botting restrictions: https://abya.com/gfn/pt-br/tos
- ABYA announcement that Wukong joined its GFN cloud catalogue (historical announcement): https://abya.com/pt/news/post/straight-out-gamescom-and-xbox-pc-games-geforce-now-newly-supports-automatic-xbox-sign-
- NVIDIA global GeForce NOW Wukong listing and supported stores: https://gfn.games/en/games/black-myth-wukong/
