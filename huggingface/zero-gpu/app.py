import spaces  # Import before torch/diffusers so ZeroGPU can patch CUDA placement.
import gradio as gr
from pathlib import Path

# The Diffusers SD 1.5 LCM pipeline is loaded at module scope in nash_workflow.py.
# ZeroGPU captures .to('cuda') at startup and allocates real GPU only for this handler.
try:
    from nash_workflow import generate
except Exception as exc:  # surfaced as a setup error in the Space UI
    generate = None
    WORKFLOW_IMPORT_ERROR = f"{type(exc).__name__}: {exc}"
else:
    WORKFLOW_IMPORT_ERROR = ""


@spaces.GPU(duration=30)
def generate_image(prompt: str):
    prompt = (prompt or "").strip()
    if not prompt:
        raise gr.Error("Digite um prompt.")
    if generate is None:
        raise gr.Error(
            "Modelo SD 1.5 LCM não foi carregado. Verifique os arquivos, dependências "
            "e a inicialização do Space. "
            f"Detalhe: {WORKFLOW_IMPORT_ERROR}"
        )

    result = generate(prompt)
    if isinstance(result, (str, Path)):
        result = str(result)
        if not Path(result).is_file():
            raise gr.Error("O executor Diffusers não retornou um arquivo de imagem existente.")
    if result is None:
        raise gr.Error("O executor Diffusers terminou sem retornar uma imagem.")
    return result


demo = gr.Interface(
    fn=generate_image,
    inputs=gr.Textbox(label="Prompt", lines=4, placeholder="Descreva a imagem..."),
    outputs=gr.Image(label="Imagem gerada", type="filepath"),
    title="NASH · SD 1.5 LCM ZeroGPU",
    description=(
        "Executor Diffusers gratuito sob demanda. Não executa grafos ComfyUI; a disponibilidade e a cota diária "
        "do ZeroGPU dependem da Hugging Face."
    ),
    # Keep this stable: the NASH Worker calls /gradio_api/call/generate_image.
    api_name="generate_image",
)

if __name__ == "__main__":
    demo.launch()
