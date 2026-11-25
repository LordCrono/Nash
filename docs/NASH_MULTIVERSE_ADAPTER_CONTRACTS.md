# MULTIVERSE adapter contracts (Phase 1 blueprint)

This document defines a read-only inventory contract and explicit action gates before any platform adapter can provision or execute workloads.

## Environment descriptor
Each adapter must report a normalized descriptor:
- `adapterId`: stable adapter identifier.
- `platform`: `linux`, `windows`, or `android`.
- `runtimeType`: host, container, VM, device bridge, or remote (only when grounded).
- `detection`: detected / not-detected / unknown.
- `availability`: available / unavailable / unknown.
- `authorization`: authorized / unauthorized / unknown.
- `capabilities`: list of supported actions, each with evidence and constraints.
- `resources`: measured values or null; never estimate and present as measurements.
- `lastProbeAt`: timestamp.
- `evidence`: references to probe output, sanitized to remove credentials and private data.

## State distinctions
Detection is not availability. Availability is not authorization. Authorization is not execution. A capability must not be presented as ready until the relevant state and evidence are present.

## Read-only Phase 1 probe
Probes may inspect software presence, platform identity, connected-device state, and resource information only when access is granted. They must not install, launch, modify, mount, connect remotely, or consume GPU/compute.

## Adapter interface (conceptual)
- `probeReadOnly()`: returns descriptor and evidence.
- `estimateRequirements(task)`: returns bounded requirements, explicitly marked estimates.
- `validateAuthorization(action)`: checks explicit consent and permission scope.
- `execute(action, checkpoint)`: reserved for later phases; refuses unless authorization, resource checks, and safety validation succeed.
- `cancel(actionId)`: reserved for later phases; cancellation must be reported accurately.

## Scheduler refusal rules
Refuse scheduling when resource measurements are absent or stale, user authorization is absent, paid/credit-based compute would be required, environment is not available, task exceeds known limits, or capability claims lack evidence. Prefer serial execution on constrained devices. Parallel execution requires explicit limits and measured capacity.

## Platform adapter initial scope
- Linux: read-only identify shell/runtime, Python, Git, container support, and GPU status when safely measurable.
- Windows: read-only identify OS/runtime, installed tools, virtualization capability only if safely queryable.
- Android: read-only detect authorized ADB/device presence and query basic device/runtime metadata; do not install APKs or change settings.

## Acceptance checks
- Unknown values remain unknown rather than fabricated.
- Probe output is sanitized.
- Probe path performs no writes and does not launch workloads.
- Scheduler refuses unsafe/unauthorized or resource-unknown jobs.
- Consent is scoped to a specific action and not reused for unrelated actions.
