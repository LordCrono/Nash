# NASH + ComfyUI + Higgsfield

## Integração Higgsfield no ComfyUI

O pacote utilizado é [PRYX ComfyUI Higgsfield](https://github.com/PRYX-STUDIO/pryx-comfyui-higgsfield), fixado nesta integração na revisão `e74bbf597f4fe15014f94f472124bf168662b034`. Ele usa a API oficial Higgsfield e carrega o catálogo de modelos, schemas e opções da conta conectada.

Capacidades incluídas pelo pacote:
- Imagem: geração e edição por modelos disponíveis no catálogo, incluindo SOUL, Recraft, Ideogram, Z-Image, Marketing Studio e outros.
- Vídeo: texto para vídeo, imagem para vídeo, referências para vídeo, edição e extensão.
- Movimento: Genjutsu Motion Transfer, Object Swap, Restyle e variantes Light quando disponíveis na conta.
- Seedance 2.5: texto para vídeo, imagem para vídeo, referência para vídeo, edição e extensão, conforme endpoints ativos no catálogo.
- Seedance 2.0: texto para vídeo, imagem para vídeo e referência para vídeo. O catálogo PRYX consultado não apresenta um ID separado chamado “Seedance 2 Fast”; não tratamos os nomes como equivalentes sem confirmação do provedor.
- Referências multimodais: imagens, vídeos e áudio, com validação de formatos e limites.

A disponibilidade efetiva depende da conta e do catálogo devolvido pela API Higgsfield. O nome no catálogo não garante acesso ou créditos.

## Instalação no ComfyUI

Para Windows, o repositório inclui `scripts/setup-nash-comfyui.ps1`. Execute o PowerShell na pasta do repositório NASH com `Set-ExecutionPolicy -Scope Process Bypass` e depois `.scripts\setup-nash-comfyui.ps1`. O script instala ComfyUI em modo CPU, instala o pacote PRYX e cria um gateway com Basic Auth para o navegador e Bearer token para o Worker. As credenciais ficam em `%USERPROFILE%\NASH-ComfyUI\private-credentials.txt`, com permissões restritas ao usuário atual. O Quick Tunnel é temporário; mantenha o computador ligado durante o uso. Para encerrar os processos, execute `.scripts\stop-nash-comfyui.ps1` no PowerShell. O arquivo de credenciais não é apagado.

1. Instale ComfyUI 0.35.0 ou superior.
2. Clone o pacote PRYX em `ComfyUI/custom_nodes/pryx-comfyui-higgsfield`.
3. Instale `requirements.txt` com o mesmo Python usado pelo ComfyUI.
4. Reinicie ComfyUI.
5. Em Settings → PRYX ComfyUI Higgsfield → Credentials, configure a chave API no formato `key-id:key-secret`, ou use `HF_KEY` no ambiente do processo.
6. Reinicie ComfyUI se a descoberta do catálogo pedir.

A chave da API Higgsfield é independente da conexão Higgsfield usada dentro do ChatGPT. Nunca a coloque no workflow, no navegador, no GitHub ou no chat.

## Conectar o NASH ao computador

1. Baixe o repositório NASH como ZIP pelo GitHub (Code → Download ZIP) e extraia no Windows.
2. Instale Python 3.11, 3.12 ou 3.13 e Git for Windows.
3. Abra PowerShell na pasta extraída do repositório e execute:
   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\scripts\setup-nash-comfyui.ps1
   ```
4. O script inicia ComfyUI, o gateway autenticado e um Cloudflare Quick Tunnel. Copie a URL e credenciais do arquivo `%USERPROFILE%\NASH-ComfyUI\private-credentials.txt`.
5. No painel Cloudflare, abra **Workers e Pages → nash → Configurações → Variáveis e segredos**. Adicione `COMFYUI_BASE_URL` e `COMFYUI_PUBLIC_URL` como variáveis de texto e `COMFYUI_API_TOKEN` como Secret. Salve e publique a nova configuração do Worker.
6. Entre no NASH pelo iPhone e abra a Central de capacidades. O link **Abrir ComfyUI · Higgsfield** aparece quando o endpoint está configurado; o navegador pedirá usuário e senha Basic Auth do arquivo local.
7. No ComfyUI, abra **Settings → PRYX ComfyUI Higgsfield → Credentials**, salve a chave API Higgsfield e valide a estimativa. Os nós Seedance e Genjutsu passam a aparecer no catálogo quando liberados pela conta.

O Quick Tunnel é temporário: se ele for reiniciado, a URL pode mudar e as duas variáveis de URL do Worker precisam ser atualizadas. Para uso contínuo, configure um Cloudflare Tunnel nomeado no seu próprio domínio.

## Segurança de custos

- Os nós de geração começam em `estimate_only`.
- Confira créditos e valor em USD antes de alterar para `generate`.
- Use `max_usd` positivo para bloquear estimativas ausentes ou acima do limite.
- O pacote não repete automaticamente um POST de geração após timeout ambíguo.
- Estimativa não é recibo final; cobranças reais podem variar conforme o serviço.

## Colab gerenciado

O notebook `colab/NASH_ComfyUI_Colab.ipynb` é uma sessão manual interativa para chamar a API remota Higgsfield; a geração não usa a GPU do Colab. Ele não inicia servidor ComfyUI, túnel ou executor remoto. As células de estimativa enviam prompts ao provedor, mas os botões de geração paga permanecem desativados por padrão.

O fluxo Genjutsu/motion transfer foi removido do notebook porque a FAQ oficial do Colab proíbe criar deepfakes em runtimes gerenciados. Não use Colab Free ou Enterprise para esse fluxo. Use somente ambiente próprio ou serviço que permita expressamente esse uso, com direitos e consentimento adequados.

O Colab gratuito não pode ser transformado em servidor web, endpoint remoto, worker persistente ou interface de geração acessada por túnel. A alternativa suportada é abrir o `.ipynb` manualmente, executar células interativas e baixar o resultado pelo próprio notebook. Consulte a [FAQ oficial do Colab](https://research.google.com/colaboratory/intl/en-GB/faq.html) e a [documentação REST do Colab Enterprise](https://docs.cloud.google.com/colab/docs/reference/rest) para distinguir o produto gratuito do serviço Enterprise.

## Conexão ao NASH no iPhone

O Worker do NASH contém um executor ComfyUI autenticado para workflows e o Estúdio de imagens pode selecionar ComfyUI. Para conexão remota, o endpoint precisa ser um gateway HTTPS controlado pelo usuário, com autenticação Bearer, e o Worker precisa receber `COMFYUI_BASE_URL` e `COMFYUI_PUBLIC_URL` como variáveis, além de `COMFYUI_API_TOKEN` como Secret. `COMFYUI_CHECKPOINT` só é necessário para a opção de geração local por checkpoint; não é necessário para os nós Higgsfield PRYX. O ComfyUI padrão não deve ser exposto diretamente à internet.

O Colab gratuito não é um host válido para esse endpoint. Use um computador/servidor próprio ou um ambiente de computação que permita explicitamente servir a API. A geração Higgsfield é remota; o computador local funciona como orquestrador e não precisa baixar modelos de vídeo.


## Compute Manager e GPU secundária

O NASH agora faz health check autenticado em `COMFYUI_BASE_URL` e pode usar um segundo runtime independente quando configurado:

- `COMFYUI_BASE_URL` + `COMFYUI_API_TOKEN`: executor ComfyUI primário.
- `COMFYUI_SECONDARY_BASE_URL` + `COMFYUI_SECONDARY_API_TOKEN`: segundo executor ComfyUI.
- `COMFYUI_CHECKPOINT`: nome do checkpoint disponível nos dois executores para a rota de imagem automática.

O modo Automático do Estúdio de Imagens tenta um executor ComfyUI saudável, alterna para a GPU secundária se o primário não estiver saudável ou falhar na submissão e, por último, usa FLUX/Workers AI quando disponível. A recuperação e download do job identificam qual executor recebeu a tarefa.

O painel só informa **Failover entre GPUs disponível** quando os dois endpoints ComfyUI passam no health check. Workers AI é inferência gerenciada, não uma GPU secundária. Falha depois que um workflow foi aceito pelo ComfyUI ainda exige consulta do job e não é repetida automaticamente para evitar duplicar geração/custos.
