# NASH — Fundação do Backend de IA

## Objetivo

Preparar uma primeira API de conversação no Cloudflare Workers, mantendo a interface estática atual e evitando expor credenciais no navegador.

## Componentes adicionados

- `src/index.js`: Worker com rota `POST /api/chat`, validação de entrada e integração com Workers AI.
- `wrangler.jsonc`: configuração versionada do Worker, dos arquivos estáticos e do binding `AI`.
- `.assetsignore`: impede que o código do servidor, a configuração, testes e documentação sejam publicados como arquivos estáticos.
- `package.json`: comandos locais de desenvolvimento, teste e deploy; Wrangler `^4.135.0` como dependência de desenvolvimento para suportar Worker Previews.
- `tests/worker.test.js`: testes automatizados do comportamento da API.

## Modelo inicial

`@cf/meta/llama-3.2-3b-instruct`

Modelo ativo no catálogo da Cloudflare no momento desta revisão, hospedado pelo Workers AI e otimizado para diálogo multilíngue. A documentação informa contexto de 80.000 tokens e cobrança por uso. O modelo poderá ser substituído sem alterar a interface.

## Segurança implementada no código

- A rota de conversa exige o segredo `NASH_ACCESS_TOKEN` no cabeçalho Authorization.
- O segredo não deve ser colocado no HTML, JavaScript público ou GitHub.
- Requisições de origem diferente são recusadas.
- Método, tipo de conteúdo, tamanho do corpo, quantidade de mensagens e tamanho de cada mensagem são validados.
- O histórico aceita apenas mensagens dos papéis `user` e `assistant`.
- Erros internos não são enviados integralmente ao navegador.

## Testes disponíveis

Execute `npm test` para rodar a suíte automatizada com o Node.js. Os 11 testes atuais cobrem autenticação, origem, validação de mensagens, método HTTP, rota inexistente, resposta simulada do modelo e encaminhamento para assets.

**Resultado da verificação local desta revisão:** 11 testes passaram, 0 falharam. O teste usa um binding de IA simulado; isso valida a lógica do Worker, mas não substitui uma inferência real no Cloudflare.

Comandos:
- `npm test`: executar testes.
- `npm run dev`: iniciar Wrangler localmente.
- `npm run deploy`: publicar manualmente (não executar até concluir os pré-requisitos abaixo).

## Revisão de compatibilidade — 04/11/2026

- Substituído o modelo `@cf/meta/llama-3.1-8b-instruct`, descontinuado pela Cloudflare em 30/05/2026, por `@cf/meta/llama-3.2-3b-instruct`, listado como ativo.
- Adicionada a dependência de desenvolvimento Wrangler `^4.135.0`, versão mínima exigida pela funcionalidade Worker Previews.
- A suíte de testes foi atualizada para validar o novo identificador. Ela ainda precisa ser executada novamente após esta revisão.

## Configuração ainda necessária no Cloudflare

Antes de qualquer publicação, será necessário:

1. Confirmar se o projeto `nash` está conectado ao repositório e à branch desejada.
2. Confirmar que o processo de deploy lê `wrangler.jsonc` na raiz.
3. Criar o segredo `NASH_ACCESS_TOKEN` nas configurações do Worker. O valor deve ser longo, aleatório e privado.
4. Confirmar que o binding Workers AI está habilitado para o Worker.
5. Verificar os limites e o consumo disponíveis na conta.

**Não publique esta branch antes dessas verificações.** O backend não estará pronto para uso enquanto o segredo e o binding não estiverem configurados.

## Limites conhecidos

- Esta fundação ainda não implementa login visual nem memória persistente.
- O frontend ainda não chama `/api/chat`.
- Não foi executado teste local com Wrangler nem teste real de inferência.
- Nenhum deploy manual foi executado por esta sessão. Como a integração Cloudflare/GitHub ainda não foi inspecionada, não é possível confirmar se o push da branch gerou uma compilação ou publicação automática de preview.
- O endpoint protegido reduz o risco de uso público acidental, mas ainda será necessário definir uma experiência segura de autenticação para o usuário final antes de abrir a aplicação.

## Critério para considerar a etapa concluída

- Worker executa sem erro no Wrangler.
- Arquivos estáticos continuam sendo servidos.
- Requisição sem token é recusada.
- Requisição válida chega ao modelo e retorna resposta.
- Nenhuma credencial aparece nos arquivos públicos.
- Testes automatizados e testes reais de integração passam.
