# NASH · ComfyUI Video (Wan 2.1 T2V 1.3B)

Este é o primeiro caminho de vídeo **aberto e local ao ComfyUI**, sem depender de nós PRYX/Higgsfield ou de uma API paga. Usa os nós nativos do ComfyUI e o modelo Wan 2.1 Text-to-Video 1.3B.

## O que o workflow entrega

- Texto para vídeo (T2V), sem imagem inicial.
- 832 × 480, 33 frames, 16 fps (aprox. 2 segundos).
- Saída pelo nó nativo `SaveVideo`; o NASH reconhece arquivos MP4/WebM retornados pelo histórico do ComfyUI.
- Prompt preenchido pelo NASH usando `{{NASH_PROMPT}}`.

## Modelos necessários

O notebook NASH ComfyUI pode baixar os três arquivos se você ativar `ENABLE_WAN_VIDEO = True` na célula opcional:

| Arquivo | Pasta do ComfyUI |
|---|---|
| `wan2.1_t2v_1.3B_fp16.safetensors` | `models/diffusion_models/` |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `models/text_encoders/` |
| `wan_2.1_vae.safetensors` | `models/vae/` |

Os pesos são grandes (aproximadamente 10 GB no total). O download é opcional para não consumir espaço e banda de quem só deseja gerar imagens. A memória de GPU disponível no Colab/Kaggle varia; 480p e 33 frames são um perfil inicial conservador, mas não garantem execução em toda sessão gratuita. Se houver erro de memória, reduza a resolução/frames ou use uma GPU com mais VRAM.

## Como usar no NASH

1. Inicie o notebook ComfyUI e habilite o download Wan na célula opcional.
2. Espere o servidor ComfyUI concluir o carregamento dos modelos.
3. No NASH Studio → Vídeo, selecione o arquivo `public/workflows/wan2.1-t2v-1.3b-api.json` deste repositório.
4. Escreva o prompt em português ou inglês e execute. O marcador `{{NASH_PROMPT}}` será substituído automaticamente.
5. Para validar o Wan diretamente no notebook, execute também a última célula opcional: ela importa o mesmo workflow API do Studio, envia o prompt, aguarda até 30 minutos e salva `NASH_first_video.mp4`. Isso testa o ComfyUI/Wan localmente, antes de configurar o Worker.
6. Aguarde o job no Studio. O NASH consulta o histórico e recupera o arquivo de vídeo para reprodução/download.

## Limites conhecidos

- A primeira geração pode demorar por causa do download dos modelos e do carregamento na GPU.
- Colab/Kaggle gratuitos têm cotas e sessões temporárias; não são hospedagem 24/7.
- Este workflow não instala nem exige PRYX/Higgsfield. Workflows dessas integrações continuam sendo uma opção separada e podem exigir credenciais ou custos do provedor.
- O arquivo API foi montado a partir do workflow oficial Wan 2.1 T2V do Comfy-Org. Mantenha o ComfyUI atualizado para ter os nós nativos `EmptyHunyuanLatentVideo`, `CreateVideo` e `SaveVideo`.

## Referências oficiais

- [Workflow oficial Wan 2.1 Text-to-Video](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/text_to_video_wan.json)
- [Modelos Wan 2.1 empacotados para ComfyUI](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged)
- [Suporte nativo Wan 2.1 no ComfyUI](https://blog.comfy.org/p/wan21-video-model-native-support)
