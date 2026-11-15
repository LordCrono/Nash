---
title: NASH ComfyUI ZeroGPU
emoji: 🎨
colorFrom: purple
colorTo: blue
sdk: gradio
sdk_version: 5.49.1
app_file: app.py
pinned: false
---

# NASH · ComfyUI ZeroGPU

Space Gradio para executar um workflow ComfyUI exportado para Python em hardware ZeroGPU.

## Preparação obrigatória

1. Exporte um workflow de texto-para-imagem do ComfyUI usando ComfyUI-to-Python-Extension.
2. Adapte o código exportado para `nash_workflow.py`, expondo:
   `generate(prompt: str) -> PIL.Image.Image | str | pathlib.Path`.
3. Garanta que o modelo e os custom nodes estejam disponíveis no ambiente e que os caminhos de modelos estejam corretos.
4. Publique este diretório em um Hugging Face Space configurado com hardware **ZeroGPU**.

O Space falha de forma explícita enquanto `nash_workflow.py` não existir; não retorna imagem simulada. O ZeroGPU foi projetado para Spaces baseados em PyTorch e atualmente exige SDK Gradio; executar o runtime/export de ComfyUI nesse ambiente ainda precisa de validação de compatibilidade, não é garantido apenas por selecionar ZeroGPU.

## Regras de custo

- Selecione somente ZeroGPU gratuito e confirme a elegibilidade/cota da conta.
- Não habilite hardware dedicado, PRO, créditos ou billing.
- Não há fallback para provedores pagos.
- A documentação atual informa 5 minutos diários de GPU para conta gratuita, 2 minutos para uso sem autenticação e 40 minutos para PRO; a cota reseta 24 horas após o primeiro uso. Fila e prioridade dependem da cota restante.
- Para hospedar ZeroGPU próprio em conta pessoal gratuita, a conta precisa estar em situação regular, com e-mail verificado e mais de 30 dias de existência; o limite é de 2 Spaces.
- A disponibilidade e os limites podem mudar; não trate esses minutos como garantia de capacidade contínua.

## Exportar e adaptar o workflow real

O Space não executa um arquivo JSON de workflow diretamente. Ele precisa do script Python gerado pelo projeto [ComfyUI-to-Python-Extension](https://github.com/pydn/ComfyUI-to-Python-Extension), além do runtime ComfyUI, das dependências dos custom nodes e dos modelos usados pelo grafo.

1. Abra no ComfyUI um workflow de **texto para imagem** que já funcione. Não comece com vídeo, ControlNet ou múltiplos modelos: a cota ZeroGPU é curta.
2. Instale o custom node ComfyUI-to-Python-Extension, reinicie o ComfyUI e use **File → Save As Script** (ou exporte em API format e use o CLI do projeto).
3. O script exportado é um executor single-shot, não uma função web pronta. Adapte os parâmetros do nó de texto para receber o prompt recebido pelo Gradio e faça a função `generate(prompt)` devolver o arquivo/imagem final.
4. Coloque o código adaptado como `nash_workflow.py`. Copie também as dependências dos custom nodes para o único `requirements.txt` do Space e mapeie cada checkpoint/VAE/encoder para um arquivo acessível no Space. Não envie pesos grandes pelo Git.
5. Teste o script isoladamente no mesmo runtime Python antes de publicar. Só então valide a API Gradio em `/gradio_api/openapi.json`.

### Publicação gratuita

- Crie um Space com SDK **Gradio** e hardware **ZeroGPU gratuito**, se a conta tiver essa opção/grant disponível.
- Se a opção ZeroGPU não aparecer, pare: não selecione GPU dedicada, CPU pago, PRO, créditos ou billing como substituto.
- Envie os arquivos do diretório `huggingface/zero-gpu/` para a raiz do Space, junto com `nash_workflow.py`, runtime ComfyUI necessário, custom nodes e dependências.
- Configure o hardware ZeroGPU e aguarde o build. O `app.py` fixa explicitamente `api_name="generate_image"` para manter o contrato com o Worker (`/gradio_api/call/generate_image`). Depois confira esse endpoint em `/gradio_api/openapi.json`.
- Defina no Worker NASH `HF_ZERO_GPU_SPACE_URL` com a URL pública `.hf.space`. O token `HF_ZERO_GPU_TOKEN` só é necessário se o Space for privado/protegido.

**Limitação importante:** o fluxo de exportação exige um workflow ComfyUI que já funcione e uma adaptação Python específica para seus nós/modelos. O repositório ainda não contém esse export validado; não inventamos um checkpoint nem declaramos geração pronta sem testar uma imagem real.

## API

Após publicar, consulte `/gradio_api/openapi.json` no Space para confirmar o endpoint e o contrato efetivamente publicado. O Worker NASH deverá consumir o contrato Gradio documentado pelo Space; não usar as rotas nativas `/prompt`, `/history` ou `/view` do servidor ComfyUI.
