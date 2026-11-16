"""Low-memory SD 1.5 LCM inference for the NASH Hugging Face ZeroGPU Space.

The model is loaded lazily inside the GPU allocation and cached for subsequent
requests handled by the same Space process.
"""
import torch
from diffusers import DiffusionPipeline, LCMScheduler

MODEL_ID = "Lykon/dreamshaper-8-lcm"
PIPELINE = None


def _load_pipeline():
    global PIPELINE
    if PIPELINE is None:
        if not torch.cuda.is_available():
            raise RuntimeError("ZeroGPU não alocou uma GPU CUDA para esta execução.")
        pipe = DiffusionPipeline.from_pretrained(
            MODEL_ID,
            torch_dtype=torch.float16,
            use_safetensors=True,
        )
        pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
        pipe.enable_attention_slicing()
        PIPELINE = pipe.to("cuda")
    return PIPELINE


def generate(prompt: str):
    """Generate one 512x512 image using the LCM low-step profile."""
    clean_prompt = (prompt or "").strip()
    if not clean_prompt:
        raise ValueError("O prompt não pode ficar vazio.")
    if len(clean_prompt) > 2048:
        raise ValueError("O prompt ultrapassa 2.048 caracteres.")

    pipe = _load_pipeline()
    generator = torch.Generator(device="cuda").manual_seed(
        int(torch.randint(0, 2**31 - 1, (1,), device="cuda").item())
    )
    result = pipe(
        prompt=clean_prompt,
        negative_prompt="blurry, low quality, watermark, malformed",
        width=512,
        height=512,
        num_inference_steps=4,
        guidance_scale=1.5,
        generator=generator,
    )
    if not result.images:
        raise RuntimeError("O modelo não retornou uma imagem.")
    return result.images[0]
