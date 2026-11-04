# NASH — Fundação do Backend de IA

## Objetivo

Preparar uma primeira API de conversação no Cloudflare Workers, mantendo a interface estática atual e evitando expor credenciais no navegador.

## Componentes adicionados

- `src/index.js`: Worker com rota `POST /api/chat`, validação de entrada e integração com Workers AI.
- `wrangler.jsonc`: configuração versionada do Worker, dos arquivos estáticos e dos bindings `AI` para produção e Preview.
- `.assetsignore`: impede que o código do servidor, a configuração, testes e documentação sejam publicados como arquivos estáticos.
- `package.json`: comandos locais de desenvolvimento, teste e deploy; Wrangler `^4.135.0` como dependência de desenvolvimento para suportar Worker Previews.
- `tests/worker.test.js`: testes automatizados do comportamento da API.

## Modelo inicial

`@cf/meta/llama-3.2-3b-instruct`

Modelo hospedado pelo Workers AI e otimizado para diálogo multilíngue. A documentação informa contexto de 80.000 tokens e cobrança por uso. É uma escolha inicial enxuta para validar a conversa; não representa a escolha definitiva para os futuros recursos de agente.

**Candidato para avaliação futura:** `@cf/zai-org/glm-4.7-flash`, listado pela Cloudflare como modelo rápido multilíngue com chamadas de ferramentas em múltiplas etapas e recursos de programação. Antes de trocar, comparar qualidade em português, latência, limites e custo real. A arquitetura mantém o identificador do modelo isolado para facilitar essa avaliação.

## Segurança implementada no código

- A rota de conversa exige o segredo `NASH_ACCESS_TOKEN` no cabeçalho Authorization.
- O segredo não deve ser colocado no HTML, JavaScript público ou GitHub.
- Requisições de origem diferente são recusadas quando enviam o cabeçalho Origin. A validação de Origin é uma proteção complementar, não substitui autenticação.
- Método, tipo de conteúdo, tamanho do corpo, quantidade de mensagens e tamanho de cada mensagem são validados.
- O corpo é lido em fluxo com limite de bytes, evitando carregar uma solicitação arbitrariamente grande inteira na memória.
- O histórico aceita apenas mensagens dos papéis `user` e `assistant`.
- Erros internos não são enviados integralmente ao navegador.

## Testes disponíveis

Execute `npm test` para rodar a suíte automatizada com o Node.js. Os testes cobrem autenticação, origem, validação de mensagens, limite do corpo, método HTTP, rota inexistente, resposta simulada do modelo e encaminhamento para assets.

Os testes usam um binding de IA simulado; isso valida a lógica do Worker, mas não substitui uma inferência real no Cloudflare. A suíte deve ser executada novamente após esta revisão.

Comandos:
- `npm test`: executar os testes.
- `npm run dev`: iniciar Wrangler localmente.
- `npm run deploy`: publicar manualmente (não executar até concluir os pré-requisitos abaixo).

## Revisão de compatibilidade — 04/11/2026

- Substituído o modelo `@cf/meta/llama-3.1-8b-instruct`, descontinuado pela Cloudflare em 30/05/2026, por `@cf/meta/llama-3.2-3b-instruct`.
- Adicionada a dependência Wrangler `^4.135.0`, versão mínima exigida pela funcionalidade Worker Previews.
- Configurado o binding `AI` também no bloco `previews`.
- O check Cloudflare Workers Builds do commit `1404df073adfd777afd4abbcf0f63e65c4479fd4` concluiu com sucesso. Isso confirma o build, mas não comprova que a Preview URL foi aberta, que o segredo está configurado ou que ocorreu inferência real.

## Configuração ainda necessária no Cloudflare

Antes de qualquer publicação, será necessário:

1. Localizar a Preview URL da branch `feat/ai-backend-foundation`.
2. Testar `GET /api/health` e a entrega dos arquivos estáticos.
3. Confirmar que o Preview tem o binding Workers AI.
4. Definir o segredo `NASH_ACCESS_TOKEN` na configuração-base de Previews ou no Preview individual. Nunca compartilhar o valor do segredo pelo chat.
5. Definir uma autenticação segura para o navegador antes de conectar o frontend.

**Não publique esta branch em produção antes dessas verificações.**

## Limites conhecidos

- Esta fundação ainda não implementa login visual nem memória persistente.
- O frontend ainda não chama `/api/chat`.
- Não foi executado teste local com Wrangler nem teste real de inferência.
- O segredo Bearer atual é apenas uma proteção provisória de backend. Não é seguro colocar um token permanente no JavaScript público.
- O check de build não equivale a teste de runtime ou disponibilidade da aplicação.

## Critério para considerar a etapa concluída

- Worker executa sem erro no Wrangler.
- Arquivos estáticos continuam sendo servidos.
- Requisição sem token é recusada.
- Requisição válida chega ao modelo e retorna resposta.
- Nenhuma credencial aparece nos arquivos públicos.
- Testes automatizados e testes reais de integração passam.
