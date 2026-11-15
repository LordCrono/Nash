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

O Space falha de forma explícita enquanto `nash_workflow.py` não existir; não retorna imagem simulada.

## Regras de custo

- Selecione somente ZeroGPU gratuito e confirme a elegibilidade/cota da conta.
- Não habilite hardware dedicado, PRO, créditos ou billing.
- Não há fallback para provedores pagos.
- A cota gratuita documentada é limitada e sujeita a mudanças/fila.

## API

Após publicar, consulte `/gradio_api/openapi.json` no Space para confirmar o endpoint e o contrato efetivamente publicado. O Worker NASH deverá consumir o contrato Gradio documentado pelo Space; não usar as rotas nativas `/prompt`, `/history` ou `/view` do servidor ComfyUI.
