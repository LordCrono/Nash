# NASH ComfyUI runners

O NASH agora tem dois caminhos de execução para o servidor ComfyUI real:

- Google Colab — GPU temporária quando disponível.
- Kaggle Notebooks — segundo ambiente de GPU temporária, sujeito à cota e disponibilidade.

Os dois notebooks instalam o ComfyUI oficial, carregam o checkpoint DreamShaper8_LCM.safetensors, executam uma imagem de teste e abrem um Cloudflare Quick Tunnel protegido por Bearer Token.

## Abrir os notebooks

- [NASH_ComfyUI_Colab.ipynb](./NASH_ComfyUI_Colab.ipynb)
- [NASH_ComfyUI_Kaggle.ipynb](./NASH_ComfyUI_Kaggle.ipynb)

## Conectar ao Worker Preview

Depois que a célula de conexão terminar, configure no ambiente Preview do Worker:

| Nome | Tipo | Valor |
|---|---|---|
| COMFYUI_BASE_URL | Variable | URL https://...trycloudflare.com exibida no notebook |
| COMFYUI_API_TOKEN | Secret | Token aleatório exibido no notebook |
| COMFYUI_CHECKPOINT | Variable | DreamShaper8_LCM.safetensors |
| COMFYUI_PROFILE | Variable | sd15-lcm |

O token não deve ser commitado, enviado em mensagens ou colocado no notebook compartilhado. Configure-o apenas como Secret do Worker.

## Segurança e limitações

- O gateway local permite somente /prompt, /history/{id}, /view e /system_stats; exige Bearer Token e valida nomes/caminhos de saída.
- Cloudflare Quick Tunnel gera uma URL temporária; a URL muda quando a sessão é reiniciada.
- Colab e Kaggle podem interromper sessões, limitar GPU, fila, tempo e armazenamento. Não são servidores 24/7.
- Não há provisionamento pago nem cobrança automática.
- O checkpoint LCM usa um perfil de baixa carga (512×512, 4 passos). O perfil padrão do NASH permanece inalterado.
- Para endpoint estável, a próxima evolução é configurar um Cloudflare Named Tunnel gratuito com domínio controlado pelo usuário, sem expor portas locais.
- ZeroGPU é um executor alternativo separado, baseado em Diffusers com SD 1.5 LCM; não executa grafos/custom nodes ComfyUI nem é um servidor ComfyUI persistente. Veja `huggingface/zero-gpu/README.md`.

## Critério de validação

1. O notebook confirma GPU NVIDIA e inicia /system_stats.
2. O workflow de teste retorna uma imagem PNG real.
3. O Worker NASH autentica no gateway e consulta o health check.
4. O Studio envia um prompt, acompanha o histórico e exibe a imagem recuperada.

O notebook não declara a integração NASH pronta apenas por iniciar o servidor: a etapa 3 e a geração pelo Studio ainda precisam ser executadas com o endpoint real.
