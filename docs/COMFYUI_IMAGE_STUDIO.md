# NASH ComfyUI Image Studio

## User flow

1. The operator selects **ComfyUI** in the image studio and submits a text prompt.
2. The Worker validates the NASH session, same-origin request, rate limit and server-side ComfyUI configuration.
3. The Worker builds a fixed text-to-image workflow using the configured checkpoint; the browser cannot choose arbitrary node classes or a checkpoint.
4. The Worker submits the workflow to the configured HTTPS ComfyUI gateway.
5. The browser polls the authenticated job endpoint and retrieves the validated image through the Worker output proxy.
6. The result is exposed through the existing download and share controls.

## Required Preview configuration

- `COMFYUI_BASE_URL`: HTTPS origin/path of a dedicated ComfyUI gateway.
- `COMFYUI_API_TOKEN`: server-side Bearer credential validated by that gateway.
- `COMFYUI_CHECKPOINT`: exact checkpoint filename installed in the ComfyUI instance.

Do not place credentials in workflows, prompts, URLs, frontend configuration, or chat messages.

## Workflow defaults

The server creates a basic SD/SDXL-compatible graph with CheckpointLoaderSimple, positive and negative CLIP encoders, EmptyLatentImage (1024x1024), KSampler (20 steps, Euler/normal, CFG 7), VAEDecode and SaveImage. Checkpoint compatibility, VRAM requirements, custom nodes and sampler availability depend on the installed ComfyUI environment.

## Security and operational boundaries

- Only the fixed workflow is exposed by this studio route; arbitrary workflow submission remains a separate authenticated API.
- The ComfyUI gateway must enforce Bearer authentication and network egress restrictions. HTTPS and hostname checks in the Worker do not independently prevent DNS rebinding or a compromised gateway.
- Job status is polled for up to three minutes in the browser. If it takes longer, the job may continue in ComfyUI and can be checked again later using its prompt ID; this UI currently does not persist that ID across reloads.
- Outputs are fetched through the authenticated Worker proxy but are not yet copied to R2. Temporary ComfyUI cleanup may remove them.
- No real ComfyUI endpoint or checkpoint is provisioned by this change. A Preview smoke test with an authorized instance is required before marking the capability functional.
- FLUX.1 schnell remains the default and is not replaced.

## Validation

Unit tests cover workflow structure, checkpoint/prompt validation, session requirements, same-origin protection and mocked ComfyUI submission. These tests do not prove a real model load, GPU execution, image quality, provider availability or end-to-end Preview behavior.
