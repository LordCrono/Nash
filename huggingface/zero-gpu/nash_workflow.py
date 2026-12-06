"""SD 1.5 LCM inference for the NASH Hugging Face ZeroGPU Space."""
import torch
from diffusers import DiffusionPipeline, LCMScheduler

MODEL_ID = "Lykon/dreamshaper-8-lcm"

# ZeroGPU supports CUDA emulation during Space startup. Loading and moving the
# pipeline here avoids spending the visitor's allocated GPU time on model load.
PIPELINE = DiffusionPipeline.from_pretrained(
    MODEL_ID,
    torch_dtype=torch.float16,
    use_safetensors=True,
)
PIPELINE.scheduler = LCMScheduler.from_config(PIPELINE.scheduler.config)
PIPELINE.enable_attention_slicing()
PIPELINE.to("cuda")


def generate(prompt: str):
    """Generate one 512x512 image with four LCM steps."""
    clean_prompt = (prompt or "").strip()
    if not clean_prompt:
        raise ValueError("O prompt não pode ficar vazio.")
    if len(clean_prompt) > 2048:
        raise ValueError("O prompt ultrapassa 2.048 caracteres.")

    generator = torch.Generator(device="cuda").manual_seed(
        int(torch.randint(0, 2**31 - 1, (1,), device="cuda").item())
    )
    result = PIPELINE(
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
