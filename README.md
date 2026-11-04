# NASH

Projeto de uma inteligência artificial pessoal, modular, acessível e adaptável, com autonomia controlada pelo usuário.

## Estado atual

A implementação do EVOLVER está isolada na branch `feat/nash-evolver-foundation`, aberta como proposta de integração sobre `feat/session-auth`. Ela contém a interface web, um Worker Cloudflare com autenticação por sessão, rota de conversa com Workers AI e testes automatizados. A publicação e a inferência reais ainda dependem de configuração e validação no Cloudflare.

O modelo inicial é `@cf/meta/llama-3.2-3b-instruct`. Os testes automatizados usam IA simulada e não comprovam inferência real. Esta branch agora inclui memória persistente do proprietário em Durable Object SQLite, com editor, controle de versão e integração como contexto no chat; a operação real ainda depende de publicar e validar o Preview. O backend agora possui adaptadores selecionáveis para Workers AI, OpenAI, Claude e Gemini; os três provedores externos exigem chaves próprias configuradas como secrets no Preview.

## Documentação técnica

- [Arquitetura atual](docs/ARQUITETURA.md)
- [NASH Research Lab — protocolo e auditoria inicial](docs/RESEARCH_LAB.md)
- [Corpus inicial de benchmark dos modelos](research/benchmark-cases.json)
- [Plano de evolução](docs/PLANO_DE_EVOLUCAO.md)
- [Guia de validação do Preview](docs/GUIA_DE_TESTE_PREVIEW.md)
- [Histórico da fundação do backend](BACKEND_MVP.md)

## Arquivos principais

- `index.html`: estrutura da interface.
- `style.css`: identidade visual e layout responsivo.
- `App.js`: comportamento da interface e chamadas à API.
- `src/index.js`: backend experimental com autenticação e rota protegida de conversa.
- `wrangler.jsonc`: configuração do Worker, assets e bindings de IA.
- `.assetsignore`: exclui código do servidor, testes e documentação dos assets públicos.
- `package.json`: comandos de desenvolvimento e teste.
- `tests/worker.test.js`: testes automatizados do Worker.
- `.github/workflows/nash-preview.yml`: testes e publicação isolada do Worker de preview.
- `src/evolver.js`: auditoria somente leitura do próprio repositório, executada pelo NASH EVOLVER; permite selecionar a referência Git por `NASH_EVOLVER_REF` e remove padrões conhecidos de credenciais do conteúdo analisado.
- `src/memory.js`: Durable Object SQLite que armazena a memória persistente do proprietário. A instalação atual é single-owner; não habilitar múltiplas contas sem isolamento por usuário.

## Desenvolvimento

- `npm test`: executar os testes automatizados.
- `npm run dev`: iniciar o ambiente local do Wrangler.
- `npm run deploy`: publicação manual; não executar na produção sem validação e autorização.

## Preview automatizado

O workflow `nash-ci.yml` executa os testes nos pushes da branch `feat/nash-evolver-foundation` e em PRs cujo destino é `feat/session-auth`. O workflow `nash-preview.yml` publica um Preview isolado chamado `nash-preview-evolver` da branch `feat/nash-evolver-foundation` sob o Worker existente `nash`, sem alterar a versão de produção. Para habilitar o deploy, configure estes GitHub Actions repository secrets:

- `CLOUDFLARE_API_TOKEN`: token Cloudflare com função **Editor** limitada ao Worker existente `nash` (ou a permissão legada equivalente, `Workers Scripts: Edit`, com escopo no recurso). Não é necessário conceder Admin nem criar outro Worker.
- `CLOUDFLARE_ACCOUNT_ID`: identificador da conta Cloudflare.
- `NASH_LOGIN_PASSWORD`: senha privada de acesso ao NASH (mínimo de 12 caracteres).
- `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`: opcionais; habilitam cada provedor externo.
- `GITHUB_READ_TOKEN`: opcional; token fine-grained do GitHub com **Contents: Read-only**, restrito ao repositório privado `LordCrono/Nash`.

Para habilitar os provedores externos, adicione também, opcionalmente, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` e `GEMINI_API_KEY`. Sem essas chaves, as opções correspondentes ficam indisponíveis. Para habilitar a auditoria do EVOLVER, configure `GITHUB_READ_TOKEN` como secret do GitHub Actions; use somente permissão de leitura de conteúdo, sem acesso de escrita. O workflow gera um segredo de sessão criptograficamente aleatório a cada publicação e o envia diretamente ao Preview como secret de runtime; assim, você não precisa criar nem guardar esse segundo segredo. Nunca os coloque no código, em commits, no frontend ou em mensagens de chat. Se as credenciais de publicação não estiverem configuradas, o workflow executa os testes e pula o deploy. Se a senha de login não estiver configurada, o Preview pode ser publicado, mas o login permanecerá indisponível.

A configuração usa `wrangler.jsonc` e `npx wrangler preview`, criando o Preview `nash-preview-evolver` do Worker `nash`. O comando de Preview não publica em produção. Os secrets de autenticação são aplicados somente a esse Preview. Previews são públicos por padrão; a aplicação exige senha para abrir o chat, mas a página e o endpoint de saúde continuam acessíveis. Ainda é necessário validar a permissão efetiva do token, os bindings Workers AI e rate limiter e a URL retornada pelo Cloudflare.

## Segurança e limites

- Não publicar em produção sem autorização explícita.
- Não compartilhar tokens ou senhas no chat.
- A autenticação usa cookie HttpOnly, Secure e SameSite=Strict com validade de 8 horas.
- O limitador de login usa o IP de conexão informado pela Cloudflare como chave, evitando um bloqueio global compartilhado entre todos os visitantes. O limite é aproximado e aplicado por localidade da Cloudflare.
- O namespace de rate limit do Worker principal e o do bloco de Previews são separados para não compartilhar contadores entre ambientes.
- O logout atual apaga o cookie no navegador; ainda não há revogação server-side de sessões roubadas.
- Os testes usam uma implementação simulada de IA; sucesso nos testes não prova que Workers AI está operacional.
- O NASH EVOLVER audita arquivos selecionados do repositório em modo somente leitura quando `GITHUB_READ_TOKEN` está configurado. Ele não altera arquivos, cria commits ou publica versões.
- A memória persistente está implementada nesta branch, mas só deve ser considerada operacional depois de validar o Preview. Ainda não há autonomia em segundo plano.

## Princípios

Começar com recursos mínimos, priorizar soluções gratuitas ou de baixo custo, manter o controle humano sobre ações sensíveis e nunca confundir funcionalidades planejadas com funcionalidades implementadas.


## Controle remoto seguro do Preview

O NASH pode solicitar uma execução do workflow `nash-preview.yml` pelo endpoint autenticado `POST /api/control/preview-deploy`. O endpoint não aceita nomes de workflow, branches, comandos ou parâmetros fornecidos pelo modelo/usuário: ele dispara exclusivamente o workflow de Preview na branch `feat/nash-evolver-foundation`. A publicação de produção, exclusão de Workers e leitura/alteração de secrets não fazem parte dessa interface.

Para habilitar o controle remoto, adicione `GITHUB_ACTIONS_TOKEN` aos GitHub Actions repository secrets, usando um token fine-grained limitado ao repositório `LordCrono/Nash` com permissão **Actions: Read and write**. O workflow injeta esse token somente no Worker Preview; `NASH_CONTROL_ENABLED=true` já está definido exclusivamente em `previews.vars` no `wrangler.jsonc`. Configure também a variável do repositório `NASH_PREVIEW_ENABLED=true` para permitir que o workflow execute o deploy. Não configure esse token na produção. O token nunca deve ser enviado ao chat, ao frontend ou commitado no repositório. O endpoint exige sessão autenticada, same-origin e rate limit. A resposta HTTP 202 significa apenas que o GitHub aceitou o dispatch; o sucesso real deve ser confirmado em GitHub Actions → NASH Preview.