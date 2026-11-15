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
