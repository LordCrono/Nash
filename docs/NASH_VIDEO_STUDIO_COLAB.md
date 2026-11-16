# NASH Video Studio — arquitetura inicial

## Objetivo
Oferecer um espaço único no NASH para criar imagens que poderão compor vídeos, recebendo instruções por texto ou voz e usando workflows ComfyUI.

## O que já existe no código-base desta linha
- Estúdio de imagens com seleção de executor automático, FLUX/Cloudflare ou ComfyUI.
- Rotas ComfyUI autenticadas para envio de workflow, consulta de estado e recuperação de mídia.
- Estúdio de vídeo que aceita workflow ComfyUI no formato API e injeta o prompt no marcador `{{NASH_PROMPT}}`.
- Biblioteca de mídia privada (R2) para guardar resultados; imagens geradas e mídias de workflows de vídeo podem ser salvas pela própria interface, respeitando os tipos aceitos e o limite de 25 MB por arquivo.
- Reconhecimento de voz pt-BR no chat.

## Primeira entrega desta branch
- Adiciona ditado pt-BR diretamente ao campo de prompt do Estúdio de imagens.
- A transcrição é inserida no campo, sem iniciar geração automaticamente; o usuário pode revisar e confirmar.
- Atualiza o cache PWA para servir o novo JavaScript.

## Google Colab: limite operacional importante
O notebook existente `colab/NASH_ComfyUI_Colab.ipynb` instala ComfyUI e o nó PRYX Higgsfield e permite executar testes interativos dentro do próprio notebook. Ele não inicia um servidor web nem cria túnel público.

O Colab gratuito não deve ser tratado como host permanente/API pública para o NASH. As regras do Colab restringem hospedar serviços web e usar a VM como servidor remoto. Portanto, uma conexão direta NASH → endpoint ComfyUI hospedado no Colab gratuito não será prometida nem simulada.

## Modos de operação
1. **Colab interativo:** abrir o notebook, instalar/iniciar os componentes previstos e executar os testes dentro do ambiente Colab. O prompt pode ser copiado do NASH e o resultado importado para a Biblioteca.
2. **Geração integrada no NASH:** selecionar ComfyUI no Estúdio. Para isso, o Worker precisa de um gateway HTTPS autenticado em ambiente de computação que permita hospedar a API (por exemplo, máquina própria ou servidor autorizado), com `COMFYUI_BASE_URL`, `COMFYUI_API_TOKEN` e configuração correspondente no Preview.
3. **Geração automática:** usar o Compute Manager existente, sujeito aos executores configurados, limites e consentimentos de custo.

## Segurança e custo
- Não colocar chaves Higgsfield, tokens ComfyUI ou credenciais Google no navegador, notebook versionado ou Git.
- Não expor a API ComfyUI sem gateway e autenticação.
- Não iniciar geração paga sem consentimento explícito e estimativa/custo visível quando o provedor oferecer essa informação.
- Colab gratuito pode desconectar ou encerrar a sessão; não é armazenamento permanente nem SLA de execução.

## Próximas etapas
1. Validar o ditado no Android/iPhone e o fluxo de revisão do prompt.
2. Consolidar o notebook Colab como instalador/testador de imagem local e registrar a compatibilidade de GPU/modelos.
3. Escolher o runtime autorizado para a conexão direta do NASH com ComfyUI.
4. Validar fila, progresso, cancelamento e retomada; a ação de salvar resultados na Biblioteca já está disponível na interface, ainda dependendo de runtime real para validação ponta a ponta.
5. Expandir a criação de imagens para sequências/quadros e só então automatizar a montagem de vídeo.


## Interface: aba dedicada de vídeo
- A navegação principal separa Imagens e Vídeo, levando diretamente a cada área do estúdio.
- O cartão inicial "Criar vídeos" abre a área de vídeo.
- O campo de prompt de vídeo aceita ditado em português (pt-BR), com revisão antes da confirmação do workflow.
- O modo de imagem mantém seu próprio ditado e fluxo de geração.
- A interface não afirma que o Colab gratuito é um servidor remoto permanente. A geração integrada depende de um ComfyUI acessível por gateway autenticado; o notebook documenta o modo interativo.

## Runtime gratuito investigado: Hugging Face Spaces ZeroGPU

### Decisão técnica
O caminho gratuito mais promissor para um endpoint remoto é converter o workflow ComfyUI em Python e executá-lo dentro de uma função Gradio protegida por `@spaces.GPU`, hospedada em um Space ZeroGPU. O NASH chamará o endpoint Gradio pela API HTTPS documentada pelo Hugging Face.

Isso **não** hospeda a interface web tradicional do ComfyUI nem mantém um servidor ComfyUI persistente. O backend executa o grafo exportado do ComfyUI em uma chamada sob demanda. É uma adaptação do workflow ComfyUI para o modelo serverless do ZeroGPU.

### Limites confirmados na documentação do provedor
- ZeroGPU aceita Spaces com SDK Gradio; não é um host genérico para manter o servidor web do ComfyUI ligado.
- Contas pessoais gratuitas elegíveis (e-mail verificado e conta com mais de 30 dias, em boa situação) podem hospedar até dois Spaces ZeroGPU.
- Cota indicada para conta gratuita: 5 minutos de GPU por dia; chamadas sem autenticação têm cota menor. A fila é compartilhada e pode variar.
- O endpoint Gradio pode ser chamado por HTTPS; o token Hugging Face deve ficar em secret no Worker, nunca no navegador ou no Git.
- Modelos e dependências precisam ser compatíveis com ZeroGPU; o tempo de carregamento e o cold start também precisam ser medidos.

### Plano de implementação
1. Criar um Space Gradio ZeroGPU com uma função de geração que executa um workflow ComfyUI exportado para Python.
2. Começar com um workflow mínimo de texto para imagem, modelo aberto e sem nós pagos/gated; limitar resolução e passos para caber na cota.
3. Proteger o endpoint com um segredo próprio validado no Space e chamar a API Gradio pelo Worker NASH.
4. Adaptar o Worker para submeter a geração, acompanhar a fila/evento e devolver a imagem ao Estúdio.
5. Testar cota, concorrência, timeout, cold start, falhas e salvamento na Biblioteca.
6. Manter o endpoint ComfyUI HTTPS tradicional como modo alternativo para quem tiver runtime próprio.

### Bloqueios e garantias
- A conta Hugging Face e a criação/autorização do Space precisam ser feitas pelo proprietário; não há token Hugging Face disponível no repositório.
- Não foi criado Space nem gerada imagem nesta etapa.
- ZeroGPU é gratuito dentro da cota publicada, não ilimitado nem garantido; ao esgotar a cota, o NASH deve parar e informar, nunca migrar silenciosamente para executor pago.
- Não usar chave Higgsfield nem exigir conta paga para o caminho gratuito.
- Não armazenar tokens em arquivos versionados, notebook ou frontend.

### Referências oficiais
- ZeroGPU e cotas: https://huggingface.co/docs/hub/spaces-zerogpu
- Spaces como API: https://huggingface.co/docs/hub/spaces-api-endpoints
- Tutorial oficial de workflow ComfyUI exportado para Gradio/ZeroGPU: https://huggingface.co/blog/run-comfyui-workflows-on-spaces

## Caminho imediato sem criar conta nova

O NASH já possui um segundo executor de imagem integrado: `POST /api/images/generate`, usando o binding Workers AI existente e o modelo `@cf/black-forest-labs/flux-1-schnell`. A interface oferece a opção **FLUX.1 schnell · Cloudflare**. Esse caminho não exige conta Hugging Face, token adicional nem servidor ComfyUI.

A documentação oficial da Cloudflare informa uma alocação de 10.000 Neurons por dia sem custo, inclusive no plano Free; o uso acima dessa alocação em plano Workers Paid é cobrado. A cota zera às 00:00 UTC e, ao esgotar limites no plano Free, novas operações falham. Como o NASH também usa Workers AI para outras funções, não se deve converter essa alocação em promessa de número fixo de imagens.

**Regra free-first:** não selecionar automaticamente um executor que possa cobrar; não ativar billing, créditos ou plano pago; interromper e informar quando a cota não estiver disponível. A configuração atual do Worker não consegue verificar o saldo global de Neurons nem o plano de cobrança da conta, portanto não é possível garantir ausência de cobrança em uma conta Workers Paid sem conferir o painel de uso e billing do proprietário.

### O que isso resolve e o que não resolve
- Resolve uma geração de imagem dentro do NASH sem abrir conta nova, se o binding Workers AI estiver ativo e houver cota gratuita disponível.
- Não é ComfyUI; é FLUX executado pela Cloudflare.
- Não comprova que o ComfyUI está conectado nem que a Biblioteca R2 está configurada.
- O caminho ComfyUI continua disponível quando um endpoint HTTPS autenticado, token e checkpoint forem fornecidos.

Fonte oficial de cotas: https://developers.cloudflare.com/workers-ai/platform/pricing/

## Alternativa sem conta Hugging Face: Space público compartilhado (experimental)

A documentação oficial permite usar Spaces ZeroGPU públicos sem autenticação; a cota de visitante não autenticado é de 2 minutos de GPU por dia, com prioridade de fila baixa. Isso permite testar um backend comunitário sem criar conta, mas não hospedar o nosso próprio Space.

Candidato técnico encontrado: `oookto/qwen21-comfyui-spaces`, anunciado como Qwen-Image 2.1 com ComfyUI executado in-process no ZeroGPU e API Gradio/FastAPI. A API publicada no README histórico descreve `POST /api/generate`; o código/estado atual do endpoint precisa ser confirmado antes de integração. Não assumir disponibilidade, formato de resposta ou compatibilidade com o nosso workflow sem smoke test.

- Vantagem: não requer conta HF própria nem token para testar um Space público, sujeito às regras e cotas do serviço.
- Limite: serviço de terceiro, fila compartilhada, disponibilidade e política de uso controladas pelo proprietário.
- Privacidade: o prompt e eventuais imagens de referência seriam enviados ao Space comunitário; não enviar conteúdo privado ou sensível.
- Cota: visitantes sem login têm 2 minutos/dia; uma geração longa pode consumir a maior parte ou toda a cota.
- Segurança: nunca encaminhar sessão, cookies, tokens ou dados pessoais do NASH. Não usar Space público como destino de arquivos privados.
- Critério de entrada: confirmar API pública atual, resposta binária/URL, limite de tamanho, política de retenção, estabilidade e execução sem autenticação; só então criar adaptador isolado com timeout, limite de chamadas e opt-in explícito na UI.
- Se o Space estiver indisponível ou a cota acabar, parar e informar; não trocar para executor pago automaticamente.

Referências:
- Cota oficial ZeroGPU para visitantes anônimos e Spaces públicos: https://huggingface.co/docs/hub/spaces-zerogpu
- API oficial de Spaces Gradio: https://huggingface.co/docs/hub/spaces-api-endpoints
- Space comunitário candidato: https://huggingface.co/spaces/oookto/qwen21-comfyui-spaces
