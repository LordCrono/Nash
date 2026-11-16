# NASH ComfyUI image quality profiles

The NASH image engine uses ComfyUI workflows. The Kaggle quality runtime is a validation/runtime bootstrap, not proof of an autonomous production runner.

## Profiles

### SDXL Quality (text to image)
- Checkpoint: `sd_xl_base_1.0.safetensors`
- Canvas: 1024 × 1024
- Sampler: DPM++ 2M / Karras
- Steps: 30
- CFG: 5.5
- One image per job by default
- Workflow: `public/workflows/sdxl-quality-t2i-api.json`

This replaces the old DreamShaper 8 LCM 512 × 512 / 4-step smoke profile as the quality target. LCM remains useful for fast previews, not the default final render.

### SDXL Reference (image to image)
- Input: user-provided reference image loaded into ComfyUI
- VAE encode → KSampler → decode
- Denoise: 0.35 default, configurable per mission
- Steps: 28
- Workflow: `public/workflows/sdxl-reference-img2img-api.json`

This preserves broad composition and visual cues better than text-only generation. It is not a guarantee of exact identity or pixel-perfect preservation. Identity-sensitive work needs a validated IP-Adapter/FaceID workflow and the required model weights; pose/layout control needs compatible ControlNet models. Those custom nodes and weights are not claimed installed yet.

## Video
- ComfyUI Wan 2.1 T2V 1.3B graph remains `public/workflows/wan2.1-t2v-1.3b-api.json`
- Current graph target: 832 × 480, 33 frames, 16 FPS (about 2.06 seconds)
- This is a low-memory proof profile, not a final high-resolution video preset.

## Runtime
Use `notebooks/NASH_ComfyUI_Kaggle_Quality.ipynb` for the clean Kaggle bootstrap and SDXL PNG smoke test. The earlier `NASH_ComfyUI_Kaggle.ipynb` contains a malformed concatenated code cell and should not be used as the validation notebook.

## Acceptance criteria
1. The workflow is accepted by a live ComfyUI API.
2. The queue/history reaches completed without node errors.
3. A real PNG/MP4 is fetched from ComfyUI and its bytes/MIME are validated.
4. The NASH Studio displays the recovered artifact.
5. For reference mode, run a controlled comparison against the source image and verify the intended subject/composition retention.

A successful unit test, Preview deployment, or `/system_stats` response does not satisfy the generation acceptance criteria.
