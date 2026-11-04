# NASH

Projeto de uma inteligência artificial pessoal, modular, acessível e adaptável, com autonomia controlada pelo usuário.

## Estado atual

A interface web experimental está implementada em HTML, CSS e JavaScript. Uma fundação de backend para Cloudflare Workers e Workers AI foi preparada na branch `feat/ai-backend-foundation`, mas **a integração ainda não foi testada nem publicada**. A interface ainda opera em modo local.

Não existe memória persistente nesta versão.

## Arquivos principais

- `index.html`: estrutura da interface.
- `style.css`: identidade visual e layout responsivo.
- `App.js`: comportamento local do formulário de conversa.
- `src/index.js`: backend experimental com rota protegida de conversa.
- `wrangler.jsonc`: configuração do Worker, assets e binding de IA.
- `.assetsignore`: impede publicação de código do servidor e documentação como arquivos estáticos.
- `BACKEND_MVP.md`: arquitetura, segurança, pré-requisitos e critérios de validação.
- `VISION.md`: visão e princípios fundamentais.
- `ARQUITETURA.md.`: arquitetura planejada (o nome atual contém um ponto final extra).
- `DECISOES.md`: decisões técnicas e estratégicas.
- `ROADMAP.md`: fases de desenvolvimento.
- `PROXIMOS_PASSOS.md`: estado atual e retomada do trabalho.
- `REGISTRO_SESSOES.md`: histórico das sessões.

## Publicação

A configuração Wrangler foi preparada para servir os arquivos estáticos da raiz e encaminhar `/api/*` ao Worker. O código do servidor, a configuração e a documentação são excluídos dos assets públicos.

A publicação depende de validar a integração GitHub/Cloudflare, configurar o binding Workers AI e criar o segredo `NASH_ACCESS_TOKEN`. Não executar deploy antes dessas verificações.

## Princípios

Começar com recursos mínimos, priorizar soluções gratuitas ou de baixo custo, manter o controle humano sobre ações sensíveis e nunca confundir funcionalidades planejadas com funcionalidades implementadas.
