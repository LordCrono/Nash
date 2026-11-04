# NASH — Próximos Passos e Continuidade

## Estado confirmado do projeto

- Repositório privado: `LordCrono/Nash`.
- Branch de trabalho: `feat/session-auth`.
- A branch `main` permanece preservada; não foi usada para estas alterações.
- Worker Cloudflare existente: `nash`.
- Backend: autenticação por sessão e rota de conversa com Workers AI implementadas na branch de trabalho.
- Interface: login, chat e logout conectados à API.
- Testes: suíte automatizada executada com sucesso no GitHub Actions em 04/11/2026.
- Publicação: ainda não confirmada. O workflow termina com sucesso mesmo quando as credenciais não estão configuradas, pois nesse caso pula explicitamente as etapas de deploy e secrets.
- Memória persistente, ferramentas externas e autonomia em segundo plano: ainda não implementadas.

## O que já foi preparado

- Autenticação por cookie HttpOnly, Secure e SameSite=Strict, com validade de 8 horas.
- Validação de origem, método, formato, tamanho e histórico de mensagens.
- Rate limit para tentativas de login.
- Cabeçalhos de segurança e Content Security Policy.
- Documentação de arquitetura, plano de evolução e teste de Preview.
- Workflow de GitHub Actions para testes e Preview isolado, sem publicar em produção.
- Segredo de sessão gerado criptograficamente durante cada publicação do Preview.

## Próxima ação humana necessária

Configurar os três GitHub Actions repository secrets em:

https://github.com/LordCrono/Nash/settings/secrets/actions

| Nome exato | Valor |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token de conta Cloudflare com permissão Editor limitada ao Worker existente `nash` |
| `CLOUDFLARE_ACCOUNT_ID` | ID da conta Cloudflare já registrado no guia privado de deployment |
| `NASH_LOGIN_PASSWORD` | Senha exclusiva, com pelo menos 12 caracteres |

Não envie o token ou a senha pelo chat. Não use Global API Key nem conceda Admin. O guia detalhado está em `DEPLOYMENT.md`.

Depois de salvar os três secrets, execute o workflow **NASH preview** manualmente na branch `feat/session-auth` ou faça um novo push. A URL real deve ser obtida no resumo da execução; não reutilize URLs antigas como se fossem a nova publicação.

## Próxima sequência técnica após o Preview

1. Confirmar que o deploy realmente ocorreu e localizar a URL gerada.
2. Abrir a página e verificar carregamento de CSS/JS e ausência de bloqueios pela CSP.
3. Conferir `/api/health` sem expor informações sensíveis.
4. Testar login, persistência da sessão após recarregar, conversa, erro de IA e logout.
5. Confirmar bindings Workers AI e rate limiter no Preview.
6. Fazer uma conversa real em português e avaliar qualidade, latência e limites.
7. Só então planejar memória persistente. Não adicionar banco de dados antes de validar a necessidade e o custo.

## Protocolo de retomada

1. Ler este arquivo e `docs/PLANO_DE_EVOLUCAO.md`.
2. Conferir a branch e o último commit no GitHub.
3. Conferir o último workflow e distinguir teste, deploy pulado e deploy real.
4. Não presumir que build ou teste simulado prova funcionamento no Cloudflare.
5. Preservar `main`; não publicar em produção sem aprovação.
6. Registrar alterações, resultados e limitações em `REGISTRO_SESSOES.md`.

Última revisão: 04/11/2026.
