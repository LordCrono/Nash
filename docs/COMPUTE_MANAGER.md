# NASH Compute Manager — versão inicial

## Objetivo

Manter um inventário honesto dos executores de computação, indicar qual recurso está realmente disponível e preparar o caminho para alternância segura sem perder tarefas.

## Estado desta versão

- A rota autenticada `GET /api/compute/plan` apresenta o plano e o estado conhecido dos executores.
- Cloudflare Workers AI é indicado como disponível somente quando o binding `AI.run` existe.
- ComfyUI pode ser reconhecido pela variável `COMFYUI_BASE_URL`, mas aparece como configurado e ainda não conectado: esta versão não envia prompts nem executa workflows nele.
- Google Colab é listado como sessão interativa manual e temporária. O notebook não é tratado como servidor remoto.
- O plano não cria contas, não alterna identidades para contornar cotas e não promete GPUs gratuitas ilimitadas.
- A resposta marca explicitamente `mode: planning_only` e `failoverReady: false`.

## Próximas fases

1. Implementar um protocolo de executor externo com autenticação de curta duração, heartbeat e expiração.
2. Permitir que um notebook iniciado voluntariamente no Colab registre uma sessão autorizada, sem túnel público ou execução em background proibida.
3. Separar tarefas de imagem/vídeo das tarefas textuais e armazenar inputs/outputs em armazenamento persistente.
4. Adicionar despacho, retries idempotentes e retomada por checkpoints, com limites de custo e consentimento.
5. Implementar adaptador ComfyUI server-side com validação de endpoint, autenticação, timeout e proteção contra SSRF.

## Segurança

- Não guardar senha, cookie, token OAuth ou chave de API em prompts, memória, logs ou commits.
- Credenciais devem ser configuradas apenas como secrets no ambiente apropriado.
- Nenhum recurso pago pode ser ativado sem consentimento explícito.
- Sessões temporárias devem ser tratadas como descartáveis; o estado da tarefa deve ficar fora do executor.


## Colab MCP: adaptador preparado, ainda desativado

O módulo `src/colab-mcp.js` encapsula somente ferramentas oficiais do Colab MCP. Ele **não é importado pelo Worker, não expõe rotas e não conecta uma conta Google** nesta etapa.

- O acesso exige OAuth explícito com o escopo oficial do Colab; o token é fornecido ao adaptador em memória e não é persistido por ele.
- A execução externa pelo NASH é bloqueada para Colab Free. O gate exige Pro/Pro+, confirmação positiva de unidades de computação e confirmação explícita por tarefa.
- A ferramenta oficial `get_subscription` confirma apenas o tier (Free/Pro/Pro+); ela **não retorna saldo de Compute Units**. Portanto `positiveComputeUnitsConfirmed` é uma declaração explícita do usuário após conferir o saldo na interface do Colab, não uma verificação automática da API.
- O adaptador consulta runtimes e sessões para reutilizar recursos; a criação é idempotente; saídas são recuperadas apenas de `content/nash-output/` por proxy HTTPS autenticado.
- A exclusão de runtime exige solicitação explícita do usuário ou o erro oficial `TOO_MANY_ACTIVE_RUNTIMES`; a allowlist não inclui shells arbitrários.
- A integração continua desativada até existir fluxo OAuth seguro e consentimento do usuário. Sem isso, o modo suportado é abrir manualmente o notebook no Colab e executar sob controle do usuário; não há túnel persistente nem serviço hospedado no plano gratuito.

