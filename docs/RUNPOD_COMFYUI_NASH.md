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


---

# Rota gratuita prioritária: workflow ComfyUI exportado para Hugging Face ZeroGPU

## Por que esta rota muda a arquitetura

RunPod e GPUs dedicadas são pagas. Para manter a meta de R$0, a alternativa viável é usar **Hugging Face Spaces ZeroGPU**, que oferece execução GPU compartilhada sob demanda. A documentação informa 5 minutos diários de GPU para conta gratuita; há fila e limites, portanto não é uma GPU contínua nem um serviço garantido.

O ZeroGPU aceita aplicações Gradio com PyTorch, não um servidor ComfyUI arbitrário exposto na porta 8188. A rota oficial documentada pela Hugging Face é exportar o workflow do ComfyUI para Python usando **ComfyUI-to-Python-Extension**, encapsular o código exportado em uma função Gradio e executar essa função com `@spaces.GPU`.

**Precisão importante:** isso executa a lógica exportada do workflow ComfyUI em uma aplicação Gradio/ZeroGPU. Não mantém a interface/servidor ComfyUI completo rodando. A saída de imagem pode ser devolvida ao NASH; o protocolo `POST /prompt` do servidor ComfyUI não é usado nessa rota.

## Arquitetura gratuita proposta

```text
NASH PWA
  -> NASH Worker (sessão do proprietário)
  -> Hugging Face Gradio Space API
  -> fila ZeroGPU (cota diária do usuário)
  -> Python exportado do workflow ComfyUI
  -> imagem gerada
  -> retorno ao NASH / Biblioteca
```

## Etapas de implementação

1. Escolher um workflow simples de texto-para-imagem no ComfyUI e exportá-lo para Python com ComfyUI-to-Python-Extension.
2. Mapear os modelos e custom nodes necessários para pacotes/arquivos acessíveis no Hugging Face Hub. O tutorial oficial alerta que os arquivos de modelos precisam ser mapeados manualmente para os diretórios esperados pelo workflow.
3. Criar um Space Gradio com hardware ZeroGPU, quando a conta for elegível. Contas pessoais gratuitas em boas condições podem hospedar até dois Spaces ZeroGPU; para hospedar, a documentação exige e-mail verificado e conta com mais de 30 dias.
4. Encapsular a função exportada em `@spaces.GPU` e expor uma função Gradio para receber prompt e parâmetros, executar o workflow e devolver a imagem.
5. Publicar o Space e verificar o endpoint Gradio API em `/gradio_api/openapi.json`.
6. Adicionar no NASH um executor separado, por exemplo `huggingface-zero-gpu`, que envia o pedido à API Gradio e acompanha o resultado. Não reutilizar o cliente ComfyUI nativo, pois os protocolos são diferentes.
7. Validar com uma imagem pequena, confirmar bytes/imagem no NASH e exibir a cota/limite diário ao usuário.

## Limites e proteção contra cobrança

- ZeroGPU: 5 minutos diários para conta gratuita, sujeito à fila e às regras vigentes.
- Não selecionar hardware dedicado pago (T4/L4/A10G/L40S/A100 etc.).
- Não adicionar cartão, comprar créditos ou ativar plano PRO.
- Não chamar endpoints pagos de inferência como fallback automático.
- Se a cota acabar ou o Space estiver indisponível, o NASH deve informar `quota_exhausted` ou `provider_unavailable`, preservar o prompt e permitir nova tentativa quando a cota voltar.
- Modelos FLUX grandes e workflows com muitos custom nodes podem exceder a janela gratuita. Começar com um workflow SD/SDXL leve ou outro modelo permitido e compatível; medir o tempo real antes de declarar suporte.
- Nenhum segredo Hugging Face deve ser exposto no cliente. Se o Space for público e não exigir token, o NASH deve usar apenas a API pública com limites; se token for necessário, guardar como secret no Worker.

## API NASH implementada nesta branch

O Worker agora oferece um adaptador Gradio separado do cliente ComfyUI nativo:

- `POST /api/huggingface/zero-gpu/generate` — corpo `{"prompt":"...","approveExecution":true}`; retorna `eventId`.
- `GET /api/huggingface/zero-gpu/jobs/{eventId}` — consulta fila/execução e, ao concluir, retorna referência de arquivo.
- `GET /api/huggingface/zero-gpu/output?path={path}` — recupera a imagem pelo Worker autenticado.

Configuração somente no ambiente Preview do Worker:
- `HF_ZERO_GPU_SPACE_URL`: URL base HTTPS do Space, no formato `https://<nome>.hf.space`.
- `HF_ZERO_GPU_API_NAME`: nome da função Gradio; padrão `generate_image`.
- `HF_ZERO_GPU_TOKEN`: opcional, somente se o Space exigir autenticação; armazenar como secret.

As rotas exigem sessão NASH; envio exige mesma origem, rate limiter e `approveExecution: true`. O adaptador aceita apenas host `.hf.space`, limita prompt a 2.048 caracteres e a imagem recuperada a 12 MB. O contrato de resposta deve ser confirmado no Space publicado, pois Gradio pode variar conforme a versão e o endpoint exposto.

## Critérios de aceite da rota gratuita

1. O Space está configurado explicitamente como ZeroGPU (não hardware dedicado pago).
2. O workflow exportado carrega sem dependências ausentes e a função Gradio recebe uma solicitação.
3. O decorator `@spaces.GPU` aloca GPU e termina dentro da cota gratuita.
4. A API Gradio devolve um arquivo de imagem válido.
5. O NASH exibe e salva a imagem, registrando provedor, workflow, duração e estado da cota.
6. Teste negativo: cota esgotada/Space indisponível não dispara cobrança nem fallback pago.

## Fontes oficiais

- Hugging Face: exportar workflows ComfyUI para Gradio + ZeroGPU: https://huggingface.co/blog/run-comfyui-workflows-on-spaces
- ZeroGPU: elegibilidade, Gradio, compatibilidade e cotas: https://huggingface.co/docs/hub/spaces-zerogpu
- Gradio Spaces como API: https://huggingface.co/docs/hub/spaces-api-endpoints

## Estado

Esta rota é a **prioridade gratuita proposta**, ainda não implementada nem validada. O gateway RunPod permanece como opção futura, explicitamente paga e desativada por padrão. Não afirmar que o NASH gera imagens via ZeroGPU até o teste de imagem real ser concluído.
