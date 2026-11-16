# NASH Colab Runtime Orchestrator

## Objetivo

Permitir que o NASH solicite e gerencie runtimes GPU do Google Colab pela API oficial, sem exigir que o proprietário abra e execute manualmente um notebook a cada missão.

A integração é separada do executor ComfyUI: Colab fornece o runtime GPU; o NASH prepara o ComfyUI dentro do runtime, executa o workflow pelo loopback e transfere o arquivo de saída pelo canal oficial do runtime.

## API oficial

O serviço é `colaboratory.googleapis.com`. A API oferece:
- `runtimespecs.list`: lista aceleradores e elegibilidade da conta.
- `runtimes.list`: encontra runtimes existentes para reutilização.
- `runtimes.create`: solicita um runtime com uma especificação elegível.
- `runtimes.get` e `runtimes.delete`: consulta e encerra runtimes.
- O runtime é um servidor Jupyter gerenciado. O caminho preferido é o servidor MCP oficial do Colab (`https://colaboratory.googleapis.com/mcp`), com `create_session` e `execute_code`; a API Jupyter e `connectionInfo` são usadas apenas para transferência autenticada de arquivos. A execução deve ocorrer dentro do kernel interativo do notebook.

Referência: https://developers.google.com/colab/api/reference/rest

## OAuth

O fluxo Google já existente no NASH agora solicita também o escopo:
`https://www.googleapis.com/auth/colaboratory`

O consentimento precisa ser renovado pelo proprietário em **Conectar conta Google**, pois o token anterior não contém esse escopo. O NASH nunca deve pedir senha Google, copiar cookies do navegador ou receber tokens em mensagens.

A credencial de atualização continua criptografada com AES-GCM e armazenada no Durable Object privado. O access token é obtido server-side e nunca enviado ao frontend.

## Configuração Google Cloud

1. Selecione o projeto Google Cloud associado ao OAuth Client ID do NASH.
2. Ative a API Colab / Colaboratory e habilite o acesso ao servidor MCP remoto, conforme as exigências atuais do Google Cloud.
3. Mantenha o OAuth Client Web existente e o redirect URI já cadastrado para o NASH.
4. Confirme que o escopo Colab aparece na tela de consentimento.
5. No NASH Preview, use **Conectar conta Google** e aceite a permissão adicional.
6. Não habilite faturamento, hardware dedicado, Colab Pro ou créditos pagos.

## Regras do executor

- Consultar especificações e elegibilidade antes de solicitar GPU.
- Reutilizar um runtime GPU elegível já ativo antes de criar outro.
- Criar runtime somente após ação explícita do usuário para iniciar uma geração.
- Usar identificador de requisição UUID para criação idempotente.
- Tratar falta de capacidade, quota, limite de runtimes e rate limit como bloqueios recuperáveis; nunca tentar contorná-los com plano pago.
- Não registrar tokens de runtime, connectionInfo, refresh tokens ou access tokens em logs, respostas ou ledger.
- Não encerrar runtimes preexistentes pertencentes ao usuário. Encerrar somente runtimes criados pelo NASH, após confirmação de que não há tarefa ativa.
- Persistir checkpoints e IDs de operação/runtime sem credenciais efêmeras.
- Não declarar o gerador pronto até provar: runtime criado/reutilizado, ComfyUI saudável, prompt submetido, PNG/MP4 recuperado e mídia exibida no Studio.

## Estado desta etapa

A expansão do escopo OAuth foi adicionada ao código e há teste de contrato para confirmar que o consentimento solicita `colaboratory`. A integração operacional de runtime, as rotas do executor e a prova real de GPU ainda precisam ser implementadas e validadas. A conexão Google só acontece depois do consentimento na interface do NASH.

## Controlador inicial no Worker (Nível 2)

A primeira camada operacional foi adicionada ao branch de desenvolvimento:

- `GET /api/colab/status`: consulta elegibilidade e runtimes, sem devolver `connectionInfo`, URL de runtime ou token efêmero.
- `POST /api/colab/runtime/start`: exige sessão NASH válida, mesma origem e confirmação explícita de que a conta usa Colab gratuito e não autoriza plano/crédito/GPU paga.
- `GET /api/colab/operation?name=operations/...`: consulta uma operação de criação e retorna apenas identidade/status do runtime, nunca o token de conexão.
- O seletor inicial só considera GPU T4 com shape padrão e elegibilidade positiva. Não tenta L4, A100, GPU dedicada, PRO ou fallback pago.
- Se já existir um runtime T4 padrão, a rota não cria outro silenciosamente: exige escolha explícita de reutilização.
- A criação usa UUID4 como `requestId` para idempotência.

**Limitação importante:** o campo `eligible` da API é elegibilidade técnica, não uma garantia contratual de preço. A proteção econômica também depende de o proprietário confirmar que sua conta está no plano gratuito. O NASH não ativa billing, não altera assinatura e não compra créditos. Se a conta ou a disponibilidade não permitir o perfil T4 padrão, a geração deve parar sem tentar aceleradores pagos.

A automação de instalação e geração inicial de PNG foi conectada ao Studio no código. Ainda não há prova de runtime Colab real, checkpoints/retomada no Durable Object ou geração de vídeo. Não marcar gerador como pronto até a prova real de PNG exibido no Studio.


## Correção de arquitetura — sem túnel público

A revisão de 16/11/2026 removeu dos notebooks Colab e Kaggle o Cloudflare Quick Tunnel e o gateway HTTP público. O ComfyUI agora escuta somente em `127.0.0.1:8188`; o teste de imagem chama a API local e valida a assinatura binária PNG. Os notebooks não imprimem endpoint/token público.

Motivo: a FAQ oficial do Colab lista como atividades proibidas nos runtimes gerenciados gratuitos o oferecimento de serviços web/servidores de mídia, proxies remotos, controle remoto e contornar a UI do notebook para interagir primariamente por uma web UI. O NASH não deve depender de túnel, proxy ou UI pública para ComfyUI em Colab gratuito. Referência: https://research.google.com/colaboratory/faq.html

## Caminho de automação permitido a investigar

A documentação oficial do Colab agora fornece MCP para gestão de runtimes e execução de código Jupyter:
- `list_runtime_specs`, `list_runtimes`, `create_runtime`, `get_runtime`.
- `create_session` e `execute_code` para executar Python no kernel do notebook.
- `execute_code` retorna texto, não imagens; arquivos devem ser transferidos por HTTP autenticado usando `connectionInfo.url` e o header `X-Colab-Runtime-Proxy-Token`.
- O `executionId` UUID permite retomar uma chamada que ultrapasse o limite de 600 segundos sem duplicar execução.
- O token do runtime expira em aproximadamente uma hora e nunca deve ser persistido em Work Ledger, logs, frontend ou respostas.

Fontes oficiais:
- https://developers.google.com/colab/api/reference/mcp
- https://developers.google.com/colab/api/reference/mcp/tools_list/execute_code
- https://developers.google.com/colab/api/reference/mcp/tools_list/get_runtime

O módulo `src/colab-mcp.js` implementa chamadas MCP, criação de sessão, execução Python com `executionId`, geração de código ComfyUI restrito a loopback e transferência de PNG com validação de domínio, MIME, tamanho e assinatura binária. As rotas autenticadas `/api/colab/session` e `/api/colab/comfyui/generate` e a seleção do motor no NASH Studio já estão conectadas no código. Ainda faltam checkpoints/retomada no Durable Object e prova de PNG gerado por runtime Colab real e exibido na interface.

## Kaggle como executor alternativo

O Kaggle oferece notebooks com GPU gratuita quando há disponibilidade, fila e quota semanal variável (a documentação de uso eficiente menciona 30 horas ou mais dependendo da demanda; a documentação de notebooks informa sessões GPU de até 12 horas). Não é GPU infinita. O notebook Kaggle é uma alternativa manual/reprodutível por enquanto; não existe nesta PR um controlador oficial de execução remota Kaggle. Não afirmar que o NASH já automatiza Kaggle.
Referências:
- https://www.kaggle.com/docs/efficient-gpu-usage
- https://www.kaggle.com/docs/notebooks


## Implementação incremental mais recente

- Os notebooks Colab/Kaggle foram reparados: células Python agora têm quebras de linha válidas; o ComfyUI escuta somente em `127.0.0.1:8188`; o teste de imagem valida a assinatura PNG.
- Removidos Quick Tunnel, gateway público e impressão de URL/token. Não se deve transformar o runtime gratuito em serviço web público.
- `src/colab-mcp.js` implementa o cliente MCP oficial, criação de sessão, execução retomável de Python, construção de uma missão de geração de imagem ComfyUI e recuperação de PNG por conexão efêmera do runtime.
- `POST /api/colab/session` exige sessão NASH e mesma origem; não aceita código Python do frontend.
- A transferência de arquivo mantém token Colab apenas em memória, aceita somente URL HTTPS do domínio Google esperado e valida PNG com limite de 60 MB.
- Testes de contrato foram adicionados para MCP/SSE, validação de sessão, UUID4, segurança de prompt, loopback e transferência de PNG. CI ainda precisa executar com sucesso.

**Integração adicionada nesta etapa:**

- `POST /api/colab/comfyui/generate` exige sessão NASH, mesma origem, confirmação explícita de uso gratuito, UUID4 e sessão `nash-*` vinculada ao runtime.
- O Worker confirma que o runtime ainda pertence à conta Google conectada e corresponde ao perfil T4 padrão; não tenta aceleradores pagos.
- O código Python é construído no servidor a partir de um prompt validado; o frontend não pode enviar Python arbitrário.
- O ComfyUI escuta somente em `127.0.0.1:8188`, verifica CUDA, instala dependências/modelo e executa um workflow SD 1.5 LCM de 512×512.
- O PNG recebe nome único, é recuperado pela conexão HTTPS efêmera do Colab, validado por MIME/assinatura/tamanho e devolvido como resposta binária `image/png` ao Studio. O caminho desta etapa não depende de R2 nem de túnel público.
- A UI permite selecionar **ComfyUI · Google Colab T4 gratuito** depois de abrir a sessão Jupyter e recebe o PNG diretamente para visualização/download.

**Limites ainda abertos:** ainda não existe prova de execução real usando a conta Google do proprietário; CI não forneceu evidência executável (os runs falharam sem logs de job recuperáveis); a execução ainda é uma chamada HTTP síncrona e não tem checkpoint/retomada de missão no Durable Object após desconexão do navegador; a imagem inicial é 512×512 LCM, não o perfil de alta fidelidade/SDXL; geração de vídeo não está ligada. Não declarar o gerador pronto até o primeiro PNG real aparecer no Studio.
