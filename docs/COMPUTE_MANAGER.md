# NASH Compute Manager — versão inicial

## Objetivo

Manter um inventário honesto dos executores de computação, indicar qual recurso está realmente disponível e preparar a alternância segura sem perder tarefas.

## Estado desta versão

- A rota autenticada `GET /api/compute/plan` apresenta o plano e o estado conhecido dos executores.
- Cloudflare Workers AI só é indicado como disponível quando `AI.run` é chamável.
- ComfyUI pode ser reconhecido por `COMFYUI_BASE_URL`, mas só fica executável após health check HTTPS autenticado; endpoint configurado não é prova de geração.
- Google Colab é listado como sessão interativa manual e temporária. Não existe executor remoto conectado ao NASH.
- O plano não cria contas, não alterna identidades para contornar cotas e não promete GPUs gratuitas ilimitadas.
- A resposta marca explicitamente `mode: planning_only` quando não há executor comprovado e `failoverReady: false` até dois endpoints ComfyUI independentes responderem.

## Google Colab: limites e caminho compatível

### Colab Free / runtimes gerenciados

A documentação oficial descreve o Colab gratuito como um serviço de notebook interativo com recursos variáveis e não garantidos. Ela proíbe, entre outras coisas, hospedar serviços web, servir mídia, usar SSH/desktop remoto, contornar a interface do notebook para operar por uma web UI e criar deepfakes. As VMs podem encerrar por inatividade e têm tempo de vida máximo; limites de uso variam.

Consequências para o NASH:
- Não automatizar login, cookies, sessões ou cliques na conta Google.
- Não iniciar ComfyUI como servidor, abrir Quick Tunnel/ngrok/cloudflared ou transformar Colab em endpoint HTTP do Worker.
- Não executar workers persistentes, filas remotas ou tarefas em background no Colab gratuito.
- Não executar Genjutsu/motion transfer que possa criar deepfakes em runtimes gerenciados.
- O notebook `colab/NASH_ComfyUI_Colab.ipynb` é apenas uma sessão manual interativa para chamar a API remota Higgsfield. Ele não usa a GPU do Colab para gerar mídia e não está conectado ao despacho do NASH.

### Colab Enterprise

O Google oferece APIs oficiais de Colab Enterprise dentro do Agent Platform, incluindo `notebookRuntimes` e `notebookExecutionJobs`. Isso é um produto separado do Colab gratuito: exige projeto Google Cloud, região, IAM/roles e runtime template. Compute e armazenamento podem gerar custos e estão sujeitos a quotas. Nenhuma integração será ativada sem consentimento explícito para projeto, IAM e orçamento.

Referências oficiais:
- FAQ e atividades restritas: https://research.google.com/colaboratory/intl/en-GB/faq.html
- REST API Colab Enterprise: https://docs.cloud.google.com/colab/docs/reference/rest
- Controle de acesso IAM: https://docs.cloud.google.com/colab/docs/access-control
- Execução agendada de notebooks: https://docs.cloud.google.com/colab/docs/schedule-notebook-run

### Alternativa manual segura

1. O NASH prepara um arquivo `.ipynb` com parâmetros e células transparentes.
2. O usuário abre o notebook manualmente no Colab e decide quando executar cada célula.
3. O resultado é baixado pelo próprio notebook ou pela interface do Colab.
4. O usuário envia o arquivo de saída ao NASH para armazenamento e continuação da missão.

Esse fluxo não cria sessão remota, não mantém túnel e não concede ao NASH acesso à conta Google. A execução e a transferência de arquivos continuam sob controle do usuário.

## Próximas fases

1. Implementar um protocolo de executor externo com autenticação de curta duração, heartbeat e expiração para ambientes que permitam expressamente esse serviço.
2. Separar tarefas de imagem/vídeo das tarefas textuais e armazenar inputs/outputs em armazenamento persistente.
3. Adicionar despacho, retries idempotentes e retomada por checkpoints, com limites de custo e consentimento.
4. Implementar adaptador ComfyUI server-side com validação de endpoint, autenticação, timeout e proteção contra SSRF.

## Segurança

- Não guardar senha, cookie, token OAuth ou chave de API em prompts, memória, logs ou commits.
- Credenciais devem ser configuradas apenas como secrets no ambiente apropriado.
- Nenhum recurso pago pode ser ativado sem consentimento explícito.
- Sessões temporárias devem ser tratadas como descartáveis; o estado da tarefa deve ficar fora do executor.
