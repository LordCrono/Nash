# NASH Generation Model Catalog

Updated: 2026-11-08

This catalog currently inventories 61 selected model routes across image, video, audio, and 3D generation. It deliberately distinguishes a model being listed by a provider from being configured and callable in NASH.


## Provider catalog refresh — 2026-11-08

The official Runway Dev index currently lists 64 models. NASH added six selected routes after checking their exact model IDs against the official model catalog/API reference: GPT Image 2.6 Flare, GPT Image 2.6 Sunburst, Nano Banana 2.1, Ideogram Vector, Gemini Omni 1.2 Flash, and Kling 4.0 Flash.

These entries include starting-price hints from the provider's catalog, not guaranteed quotes. Final charges depend on model options, resolution, duration, references and account pricing. The six routes remain `catalog_only`: model IDs were checked, but request schemas, account entitlement, regional availability and a real generation have not been validated. No paid request was sent.

## Current state

- Only FLUX.1 schnell through the existing Cloudflare Workers AI route is marked `connected_in_nash`.
- The ComfyUI executor is being developed separately in draft PR #24; it is not yet a connected UI generation path.
- Every other entry is `catalog_only` or `investigate`: do not display it as ready, do not attempt a paid call, and do not claim credentials are configured.
- No provider key, secret, account cookie, or user token belongs in the browser or repository. Configure secrets server-side in Cloudflare.
- Model catalogs and provider availability change. Refresh provider catalogs before enabling a model, and retain a last-verified timestamp.

## Provider strategy

1. **Runway Dev unified API** is the first integration target for broad model coverage: one server-side adapter can reach Runway, Seedance, Kling, Veo, MiniMax, WAN, Grok and image/audio families where enabled by the account.
2. **Higgsfield API** is a dedicated route for Genjutsu Motion Control (`hf_mult_motion_control`), Genjutsu Lite Motion Control (`hf_mult_motion_control_flash`), Genjutsu object replacement, Cinema Studio 4.0 and its model-specific workflows. Keep its own adapter because request shapes and credentials differ.
3. **Pika API** is an additional provider route for Pika-native generation and partner models exposed in its catalog.
4. **Google Gemini API** is the direct route for Nano Banana when direct provider access is preferred.
5. **Cloudflare Workers AI** remains the low-friction default route for FLUX and compatible models.
6. **ComfyUI** is the custom-workflow/local-model executor, not a commercial model API.

## Catalog fields

- `id`: stable NASH identifier.
- `provider` and `modelId`: exact route and provider model identifier.
- `inputs`, `outputs`, `capabilities`: used by the Studio UI to show only compatible controls.
- `nashStatus`: operational status in NASH, not a statement about the vendor's general availability.
- `source`: provider documentation/catalog used to register the route.

## Safe rollout sequence

1. Add a server-side provider adapter and a provider health/capability check.
2. Add a normalized asynchronous job contract: submit, poll, cancel where supported, retrieve output.
3. Enforce file size, MIME type, URL allowlists, timeout, rate limits, user session and cost confirmation.
4. Add model-specific validation for references, aspect ratio, duration, resolution and audio.
5. Store outputs in persistent object storage; do not rely on temporary provider URLs.
6. Add a Studio UI selector that filters by modality and capability and labels unavailable models as requiring setup.
7. Run unit tests, provider sandbox tests and end-to-end Preview tests before changing a model to `connected_in_nash`.

## Important limitations

- Provider catalog visibility does not guarantee the user's account has access, regional availability, free quota, or an active billing balance.
- Some model IDs in the same family are different provider routes; keep them separate so request schemas and billing remain correct.
- A model that accepts a reference image is not automatically suitable for real-person identity transfer. Respect provider policies and require the user's authorization for likeness media.
- The catalog is not a promise that all models can be enabled for free. Video generation is commonly metered and may incur per-second charges.

## Sources

- [Runway Dev model catalog](https://docs.dev.runwayml.com/guides/models/)
- [Runway Dev API reference](https://docs.dev.runwayml.com/api/)
- [Higgsfield API catalog](https://open.higgsfield.ai/explore)
- [Higgsfield Seedance 2.5 API reference](https://open.higgsfield.ai/models/bytedance/seedance-2.5/image-to-video/api-reference)
- [Pika API catalog](https://dev.pika.art/)
- [Google DeepMind Nano Banana](https://deepmind.google/models/gemini-image/)
- [Cloudflare Workers AI models](https://developers.cloudflare.com/workers-ai/)
- [ComfyUI documentation](https://docs.comfy.org/)
