# NASH Cinema Studio — especificação funcional e técnica

## Objetivo

Unificar geração de imagens e vídeos em uma experiência simples: o usuário descreve a cena, envia imagens de referência e recebe os arquivos gerados dentro do NASH. O usuário não deve precisar operar diretamente nós, checkpoints ou sessões de GPU para o fluxo normal.

O módulo é um estúdio audiovisual, não apenas dois botões de geração. Deve atender criação de personagens, retratos, cenários cinematográficos, stills, clipes e sequências para videoclipes e filmes.

## Experiência desejada

1. Escrever ou ditar a descrição da cena.
2. Opcionalmente anexar até três referências visuais por cena (rosto/personagem, roupa, cenário ou estilo).
3. Escolher ou carregar um workflow compatível para imagem ou vídeo.
4. O NASH valida os arquivos, encaminha as referências ao executor, preenche os marcadores do workflow e acompanha a execução.
5. Exibir imagens, vídeos e áudio retornados; permitir reprodução, download e compartilhamento.
6. Registrar o resultado e seus metadados na biblioteca persistente quando o armazenamento R2 estiver conectado.

## Motores e responsabilidades

- **NASH CORE:** interpreta a intenção, escolhe o fluxo e coordena etapas, permissões, tentativas e checkpoints.
- **NASH CINEMA STUDIO:** interface única para prompt, referências, workflow, status e resultados.
- **ComfyUI:** executor de workflows de imagem e vídeo, incluindo nós de referência, identidade, pose, composição e animação que estejam instalados.
- **Google Colab:** possível ambiente de GPU para hospedar ComfyUI. No estado atual do repositório, Colab permanece sessão manual e temporária; não existe ponte remota persistente nem OAuth de runtime implementados.
- **FLUX via Workers AI:** caminho rápido de texto-para-imagem já existente. Esse endpoint não recebe referências de imagem; referências devem seguir por um workflow ComfyUI que as consuma.
- **Biblioteca/R2:** armazenamento permanente opcional. A geração atual pode ser baixada mesmo quando R2 não estiver configurado.

## Referências visuais no ComfyUI

O endpoint autenticado `POST /api/comfyui/references` recebe um arquivo multipart no campo `file` e encaminha a imagem ao endpoint ComfyUI `/upload/image`.

Regras de segurança e limites:
- Exige sessão NASH válida e origem same-origin.
- Usa o token ComfyUI somente no servidor; nunca o expõe ao navegador.
- Aceita PNG, JPEG e WebP, com verificação de assinatura do arquivo.
- Limite de 10 MB por imagem e rate limit por IP.
- O nome é sanitizado e o caminho retornado é validado antes de ser usado no workflow.
- O usuário precisa confirmar a execução do workflow, como já ocorre no fluxo de envio de jobs.

No workflow API do ComfyUI:
- Use `{{NASH_PROMPT}}` no campo de texto que receberá a descrição.
- Use `{{NASH_REFERENCE_0}}`, `{{NASH_REFERENCE_1}}` e `{{NASH_REFERENCE_2}}` nos campos de imagem dos nós Load Image.
- O NASH faz upload das referências e substitui os marcadores pelos caminhos de entrada retornados pelo ComfyUI.
- A quantidade de arquivos precisa corresponder aos marcadores sequenciais presentes no workflow.

O upload de uma referência não garante, por si só, preservação facial. O workflow precisa usar nós/modelos adequados (por exemplo, IP-Adapter, PuLID ou InstantID, se instalados e compatíveis). O NASH não deve anunciar identidade consistente sem validar o workflow e o resultado.

## Geração de imagem e vídeo

- O gerador FLUX rápido continua disponível para texto-para-imagem sem referência.
- O estúdio ComfyUI aceita workflow API fornecido pelo usuário e já apresenta resultados de imagem, vídeo e áudio devolvidos pelo histórico ComfyUI.
- A escolha do modelo, checkpoint, sampler, resolução, duração, fps, nós e custos é definida pelo workflow.
- A execução é assíncrona: o NASH envia o job, consulta o histórico e recupera os arquivos quando concluídos.
- A execução de workflow exige confirmação explícita porque pode consumir recursos externos ou créditos.

## Limites conhecidos

- Não há runtime Google Colab conectado automaticamente. O notebook pode ser iniciado manualmente, mas o NASH não deve tratar a sessão como executor disponível sem endpoint HTTPS e token válidos.
- Sessões gratuitas do Colab têm limites, disponibilidade variável e desconexões. Não prometer GPU gratuita ilimitada nem contornar cotas.
- O NASH ainda não instala automaticamente modelos/nós ComfyUI. Seedance, Higgsfield, Genjutsu, FLUX e outros só podem ser oferecidos quando o workflow e as dependências correspondentes estiverem presentes e verificados.
- FLUX Workers AI é geração textual, sem condicionamento por imagem neste endpoint.
- Continuidade de identidade entre múltiplas cenas exige workflows e modelos específicos; uma única imagem de referência não garante identidade perfeita em todos os ângulos.
- Armazenamento persistente de resultados depende de R2; a biblioteca não deve ser descrita como conectada se o binding estiver ausente.

## Próximas fases

1. Validar upload de referência com ComfyUI real em Preview e testar os marcadores em workflows reais de imagem e vídeo.
2. Criar workflows-modelo mantidos pelo NASH para texto-para-imagem, imagem-para-imagem, referência facial, pose/ControlNet, imagem-para-vídeo e texto-para-vídeo.
3. Adicionar um catálogo de modelos/nós que faça health check antes de oferecer um motor.
4. Construir ponte de runtime Colab autorizada, com sessão explícita, endpoint temporário, reconexão e estado de disponibilidade; não automatizar login nem contornar limites.
5. Integrar armazenamento R2, galeria de projetos, personagens e referências reutilizáveis com consentimento do usuário.
6. Evoluir para storyboard, múltiplas cenas, continuidade visual, versões e montagem de sequência.

## Critérios de aceite

- Upload exige sessão válida, mesma origem, formato permitido e limites de tamanho.
- Arquivos malformados e caminhos retornados pelo ComfyUI são rejeitados.
- Marcadores de prompt e referência são substituídos corretamente, sem modificar campos não relacionados.
- O workflow só é enviado após confirmação explícita.
- O usuário vê estado real do job e pode recuperar os arquivos produzidos.
- Testes automatizados, Preview e teste com endpoint ComfyUI real são reportados separadamente. Build bem-sucedido não equivale a geração validada.
