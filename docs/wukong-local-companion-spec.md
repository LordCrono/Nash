# Wukong Local Companion — technical specification

Status: proposed design only. This document does not implement a game runtime, install software, enable controls, or claim compatibility with Black Myth: Wukong.

## Objective

Provide a future bridge between the NASH PWA/Worker and a Windows PC owned or explicitly controlled by the user, where the user has installed a legitimate copy of Black Myth: Wukong. The game executes on that PC. NASH remains the mission coordinator; the local companion performs narrowly scoped capture and input operations.

## Non-goals

- Do not run the game inside Google Colab, a notebook, or a Cloudflare Worker.
- Do not use ABYA/GeForce NOW as an automation endpoint. Their botting restrictions make that path unsupported.
- Do not download, distribute, crack, or bypass DRM for game files.
- Do not inject into the game process, read game memory, bypass anti-cheat, hide automation, or evade platform restrictions.
- Do not enable autonomous play unless the game/publisher terms and host environment explicitly permit it.

## Proposed topology

1. NASH PWA / Worker: authenticated mission UI, runtime discovery, audit events and policy gates.
2. Local Companion (Windows): separately installed, user-started process running only on the user's machine.
3. Game: launched and owned by the user; never hosted by NASH.
4. Capture adapter: obtains frames only after explicit OS/user permission (for example, Windows-supported window/display capture).
5. Input adapter: accepts only a small allowlist of game-control actions, subject to a visible user-enabled session.

The first prototype should be local-first: the companion exposes a loopback-only API and the user opens the NASH UI on the same PC. Remote relay through the Worker is a later design decision, not assumed in this specification.

## Pairing and network security

- Bind only to loopback (127.0.0.1 / ::1); never listen on 0.0.0.0 by default.
- Pair with a short-lived, single-use code displayed by the companion and entered by the authenticated user in NASH.
- Exchange a scoped session token; keep it in memory where possible, expire it quickly, rotate it on reconnect, and revoke it on disconnect.
- Enforce exact allowed origins, CORS, Origin validation, CSRF protections, strict request schemas, payload-size limits, rate limits, and replay/staleness checks.
- Reject requests from non-loopback interfaces and unknown clients. Do not expose a public port or create router/firewall rules.
- Do not place API keys, NASH session secrets, or game-store credentials in the companion.

## Runtime protocol (proposed)

Protocol version: nash-wukong-local-v1

- GET /health: reports companion version, readiness, supported capture/input adapters, and game identity only when positively verified. It must not claim the game is ready based only on a process name.
- POST /session/pair: consumes a one-time pairing code and returns a short-lived scoped token.
- POST /session/stop: revokes the active control session and clears queued actions.
- POST /capture/start and /capture/stop: start/stop OS-authorized capture; capture must have a visible indicator.
- POST /control/action: accepts one enumerated action, bounded duration, sequence number, and expiry. Unknown actions, oversized durations, expired commands, duplicates, and malformed payloads are rejected.
- GET /events: exposes bounded status events; never includes secrets, unrelated desktop content, or raw credentials.

All endpoints require a paired session except the minimal loopback health endpoint. Transport and origin restrictions must be validated in the actual target browsers before implementation is selected.

## Control policy

- Default state: disconnected; all controls disabled.
- Manual assisted mode: user remains in control; NASH may suggest actions. Any input forwarding must be visible, bounded, and explicitly enabled for the current session.
- Autonomous mode: disabled by default and unavailable until a separate compatibility and terms review is recorded. A user must explicitly enable it for each session.
- Emergency stop: always visible in the companion and NASH UI; it immediately stops capture, cancels queued actions, releases held keys/buttons, and revokes the session.
- Allowlist only necessary movement/combat controls. No arbitrary shell, command execution, keyboard shortcuts outside the game allowlist, mouse automation outside the game window, or macros.
- No input while the game is unfocused, the session is stale, the companion loses its heartbeat, or the user has not explicitly enabled the current mode.

## Privacy and data handling

- Frame capture is opt-in, scoped to the game window where technically supported, and visibly indicated.
- Do not record or upload frames by default. Any cloud vision request requires a separate disclosure and user action.
- Do not persist screenshots, audio, keystrokes, or gameplay recordings unless the user explicitly requests a specific recording workflow.
- Never capture passwords, payment data, chat windows, or unrelated desktop content intentionally.
- Provide a local log of pairing, mode changes, start/stop, rejected commands, and emergency-stop events without secrets or raw frame data.

## Implementation sequence and acceptance gates

1. Compatibility research: confirm Windows version, game launcher/version, publisher terms, anti-cheat behavior, capture APIs, browser loopback restrictions, and whether input automation is permitted. No controls yet.
2. Health-only prototype: companion reports version and readiness; NASH can discover it. No screen capture and no inputs.
3. Pairing prototype: one-time pairing, origin checks, scoped token, expiry, revocation, and negative security tests.
4. Capture prototype: explicit OS permission, visible indicator, game-window-only capture, no default persistence.
5. Manual control prototype: allowlisted bounded actions, focus check, key release on disconnect, emergency stop, and real integration tests.
6. Autonomous mode review: only if permitted by game/publisher/provider terms and independently safety-tested. Otherwise omit the mode entirely.

A stage is not complete based on a mock, static test, or successful Worker deployment. Require execution on the target Windows host, negative tests, recorded evidence, and a documented compatibility result.

## Current NASH status

- PR #116 contains the Wukong panel and authenticated Worker status-discovery route.
- The current Preview health endpoint was observed online; the protected Wukong status endpoint returned 401 without a session.
- No local companion exists or is connected.
- No game capture or input transport is implemented.
- All Wukong controls must remain disabled.
- GitHub Actions for commit 4de9ddc failed before runner assignment (runner_id=0, no steps); the test suites did not execute.

## Next implementation decision

Before writing the companion, inspect the actual repository runtime structure and select a Windows packaging/runtime stack compatible with project licensing and the user's available PC. Build the health-only local prototype first; do not jump directly to input automation.
