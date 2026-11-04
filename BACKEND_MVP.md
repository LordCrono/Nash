# NASH — Histórico da fundação do backend

> Este documento registra a etapa inicial e foi atualizado para apontar para a implementação atual. Ele não deve ser usado como instrução operacional antiga.

## Estado atual

A implementação ativa está em `src/index.js` e usa autenticação por sessão com cookie assinado, não o token Bearer provisório descrito nas primeiras notas.

- `POST /api/login`: valida senha e cria sessão.
- `GET /api/session`: verifica a sessão.
- `POST /api/logout`: apaga o cookie no navegador.
- `GET /api/health`: informa estado do Worker e configuração dos bindings.
- `POST /api/chat`: exige sessão e encaminha mensagens ao Workers AI.

Modelo inicial: `@cf/meta/llama-3.2-3b-instruct`.

## Segurança atual

- Segredos `NASH_LOGIN_PASSWORD` e `NASH_SESSION_SECRET` existem somente como secrets de runtime.
- Cookie de sessão: HttpOnly, Secure, SameSite=Strict, validade de 8 horas.
- Validação de origem nas rotas de escrita.
- Rate limiting por IP de conexão.
- Limites de tamanho do corpo, quantidade e comprimento das mensagens.
- Código do Worker e arquivos de configuração excluídos dos assets públicos.

## Limites conhecidos

- Logout apaga o cookie local; não há revogação server-side de sessões roubadas.
- O histórico é mantido apenas na memória do navegador.
- Testes automatizados usam IA simulada e não comprovam inferência real.
- Não há ferramentas externas nem tarefas autônomas.

## Documentação operacional

- [Plano de evolução](docs/PLANO_DE_EVOLUCAO.md)
- [Arquitetura atual](docs/ARQUITETURA.md)
- [Guia de validação do Preview](docs/GUIA_DE_TESTE_PREVIEW.md)

Não usar as instruções de autenticação Bearer antigas desta fundação. Não publicar em produção sem aprovação explícita.
