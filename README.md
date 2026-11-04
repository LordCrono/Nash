# NASH

Projeto de uma inteligência artificial pessoal, modular, acessível e adaptável, com autonomia controlada pelo usuário.

## Estado atual

A interface web experimental está implementada em HTML, CSS e JavaScript. Uma fundação de backend para Cloudflare Workers e Workers AI foi preparada na branch `feat/ai-backend-foundation`. O check de build Cloudflare do commit mais recente concluiu com sucesso, mas a Preview URL, a execução real do Worker e a inferência ainda precisam ser verificadas. A interface ainda opera em modo local.

O modelo inicial é `@cf/meta/llama-3.2-3b-instruct`. Os testes automatizados usam IA simulada e não comprovam inferência real. Não existe memória persistente nesta versão.

## Arquivos principais

- `index.html`: estrutura da interface.
- `style.css`: identidade visual e layout responsivo.
- `App.js`: comportamento local do formulário de conversa.
- `src/index.js`: backend experimental com rota protegida de conversa.
- `wrangler.jsonc`: configuração do Worker, assets e bindings de IA para produção e Preview.
- `.assetsignore`: impede publicação de código do servidor, testes e documentação como assets públicos.
- `package.json`: comandos de desenvolvimento e teste, com Wrangler `^4.135.0` para Worker Previews.
- `tests/worker.test.js`: testes automatizados.
- `BACKEND_MVP.md`: arquitetura, segurança, pré-requisitos e critérios de validação.
- `VISION.md`: visão e princípios fundamentais.
- `DECISOES.md`: decisões técnicas e estratégicas.
- `ROADMAP.md`: fases de desenvolvimento.
- `PROXIMOS_PASSOS.md`: estado atual e retomada do trabalho.
- `REGISTRO_SESSOES.md`: histórico das sessões.

## Desenvolvimento

- `npm test`: executar os testes automatizados.
- `npm run dev`: iniciar o ambiente local do Wrangler.
- `npm run deploy`: comando de publicação manual; não executar antes de validar os pré-requisitos no Cloudflare.

## Publicação

A configuração Wrangler foi preparada para servir os arquivos estáticos da raiz e encaminhar `/api/*` ao Worker. O código do servidor, a configuração, os testes e a documentação são excluídos dos assets públicos.

O build da branch experimental foi concluído com sucesso no Cloudflare. Ainda é necessário localizar e testar a Preview URL, validar o binding Workers AI e configurar a autenticação segura. Não colocar um token permanente no frontend nem executar deploy manual antes dessas verificações.

## Princípios

Começar com recursos mínimos, priorizar soluções gratuitas ou de baixo custo, manter o controle humano sobre ações sensíveis e nunca confundir funcionalidades planejadas com funcionalidades implementadas.
