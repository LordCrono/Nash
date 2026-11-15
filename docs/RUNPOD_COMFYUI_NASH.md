# NASH + ComfyUI em GPU na nuvem (RunPod Pod)

## Objetivo e estado

Este runbook conecta o Estúdio de Imagens do NASH a uma instância ComfyUI real por HTTPS, usando o gateway autenticado já existente em `scripts/nash_comfyui_gateway.py`.

O NASH já implementa:
- envio de workflow pela API nativa `POST /prompt`;
- consulta de execução em `/history/{prompt_id}`;
- recuperação de imagem por `/view`;
- seleção ComfyUI no Estúdio de Imagens e no Compute Manager;
- validação de endpoint HTTPS, token, checkpoint e sessão do proprietário.

Este documento prepara a conexão. **Não significa que exista uma GPU provisionada ou que a geração esteja ativa.** A criação do Pod e a configuração dos secrets dependem do proprietário. Não há provisionamento automático, cobrança ou alteração de secrets por este runbook.

## Arquitetura

```text
NASH PWA
  -> Cloudflare Worker (sessão do proprietário)
  -> HTTPS + Bearer token
  -> RunPod HTTPS proxy :8190
  -> NASH ComfyUI Gateway (Basic Auth para navegador; Bearer para Worker)
  -> ComfyUI local :8188
  -> checkpoint instalado no Pod
```

A porta 8188 do ComfyUI não deve ser publicada diretamente. Exponha a porta 8190 do gateway. O gateway bloqueia redirecionamentos, exige credenciais, valida a origem nas operações de navegador e encaminha WebSocket para o ComfyUI.

## 1. Criar o Pod (ação do proprietário; pode gerar cobrança)

1. Abra https://www.runpod.io/ e entre na conta.
2. Escolha **Pods**, depois um template oficial **ComfyUI - CUDA 12.8** (Template ID `cw3nka7d08`) para GPUs anteriores à geração Blackwell; para RTX 5090/Blackwell, use **ComfyUI - CUDA 13** (ID `2lv7ev3wfp`).
3. Antes de confirmar, confira o preço por hora da GPU, armazenamento e região. Não selecione uma GPU nem clique em Deploy sem aprovar o custo.
4. Configure volume persistente montado em `/workspace`.
5. Exponha `8190/http` para o gateway e mantenha `8188` privado dentro do Pod. Jupyter/SSH podem ser habilitados apenas se forem necessários para administração.
6. Registre o Pod ID e o preço exibido. A URL pública do gateway seguirá `https://<POD_ID>-8190.proxy.runpod.net`.

O Pod consome GPU enquanto estiver ligado. Pare-o quando não estiver gerando; armazenamento persistente pode continuar sendo cobrado. A disponibilidade da GPU após parar/reiniciar não é garantida.

## 2. Preparar o modelo e o gateway

1. Abra o Jupyter/terminal do Pod.
2. Confirme que o ComfyUI iniciou em `http://127.0.0.1:8188`.
3. Instale a dependência do gateway: `python -m pip install aiohttp`.
4. Envie o arquivo `scripts/nash_comfyui_gateway.py` deste repositório para `/workspace/nash_comfyui_gateway.py`.
5. No ComfyUI, confirme o nome exato de um checkpoint compatível com `CheckpointLoaderSimple` e instale-o em `ComfyUI/models/checkpoints/`. O nome do arquivo, incluindo extensão, será o valor de `COMFYUI_CHECKPOINT`. Não presuma que o template já contém um checkpoint.
6. Configure no ambiente do Pod:
   - `NASH_COMFY_UPSTREAM=http://127.0.0.1:8188`
   - `NASH_COMFY_GATEWAY_HOST=0.0.0.0`
   - `NASH_COMFY_GATEWAY_PORT=8190`
   - `NASH_COMFY_TOKEN`: segredo aleatório forte com pelo menos 32 caracteres
   - `NASH_COMFY_BASIC_USER`: usuário administrativo não padrão
   - `NASH_COMFY_BASIC_PASSWORD`: senha forte com pelo menos 16 caracteres
7. Inicie o gateway: `python /workspace/nash_comfyui_gateway.py`.
8. Teste `https://<POD_ID>-8190.proxy.runpod.net/nash-gateway/health`. O endpoint exige autenticação; uma chamada sem credenciais deve receber 401. Não exponha a porta 8188 publicamente.

O processo do gateway precisa ser reiniciado após reinicialização do Pod. Configure um mecanismo de inicialização persistente somente depois de validar o primeiro teste manual.

## 3. Configurar o NASH Preview

No ambiente **Preview** do Cloudflare Worker que serve o NASH, configure os seguintes secrets/vars. Não os coloque no Git, no HTML ou no JavaScript:

| Nome | Valor |
|---|---|
| `COMFYUI_BASE_URL` | URL HTTPS do gateway RunPod, sem caminho adicional |
| `COMFYUI_PUBLIC_URL` | A mesma URL HTTPS, para o link administrativo |
| `COMFYUI_API_TOKEN` | O mesmo valor de `NASH_COMFY_TOKEN` |
| `COMFYUI_CHECKPOINT` | Nome exato do checkpoint instalado |

Use os secrets do Preview, não os de produção. Não compartilhe os valores no chat. O token deve ser rotacionado se for exposto.

## 4. Critérios de validação

A conexão só será considerada funcional quando todos estes itens tiverem evidência:

1. `GET /api/capabilities` autenticado informa `integrations.comfyui=true` e `comfyuiCheckpointConfigured=true`.
2. `GET /api/compute/plan` identifica o executor ComfyUI como saudável.
3. Uma geração de teste iniciada no Estúdio com motor **ComfyUI** retorna um `promptId` e estado `submitted`.
4. O polling termina com estado `completed`, com arquivo real em `outputs`.
5. A rota autenticada de saída recupera bytes cuja assinatura MIME é válida.
6. O NASH exibe a imagem e, quando R2 estiver configurado, salva a imagem na Biblioteca.

Um health check ou `promptId` isolado não prova que a imagem foi gerada. Não marcar como concluído até recuperar e abrir um arquivo real.

## Segurança e custo

- Não publique a porta 8188 diretamente.
- Não reutilize senha de login do NASH como Basic Auth do gateway.
- Não comite tokens, senhas ou chaves de API.
- O Pod é uma infraestrutura paga. A criação, GPU escolhida e duração da execução precisam de aprovação do proprietário.
- O código atual usa workflow de checkpoint tradicional. Workflows FLUX específicos exigem grafo/modelos compatíveis e não devem ser selecionados como checkpoint tradicional.
- A geração não remove limites de GPU, quotas ou custos do provedor.

## Referências oficiais

- Templates ComfyUI RunPod: https://github.com/runpod/runpod-plugins-official/blob/main/plugins/runpod/skills/runpod-templates/reference/comfyui.md
- URLs e portas de Pods: https://docs.runpod.io/runpodctl/reference/runpodctl-remove-pods
- ComfyUI como API serverless (alternativa futura): https://www.runpod.io/blog/deploy-comfyui-as-a-serverless-api-endpoint
