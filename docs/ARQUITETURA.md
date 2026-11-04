# NASH — Arquitetura atual

## Visão geral

```text
Navegador
  ├── index.html / style.css / App.js
  └── HTTPS same-origin
        └── Cloudflare Worker (src/index.js)
              ├── /api/health
              ├── /api/login
              ├── /api/session
              ├── /api/logout
              └── /api/chat
                    └── Workers AI
                         └── @cf/meta/llama-3.2-3b-instruct
```

## Fronteiras de confiança

- O navegador nunca recebe a senha do servidor nem o segredo HMAC.
- O login compara a senha recebida com `NASH_LOGIN_PASSWORD` no Worker.
- A sessão é assinada pelo servidor e entregue em cookie HttpOnly, Secure e SameSite=Strict.
- As rotas de escrita verificam a origem; o chat e as rotas de sessão exigem autenticação conforme sua finalidade.
- O conteúdo do usuário é validado e limitado antes de chamar Workers AI.
- Os arquivos do Worker, configuração e testes são excluídos dos assets públicos por `.assetsignore`.

## Ambientes

- Produção: configuração de topo em `wrangler.jsonc`; não publicar sem aprovação.
- Preview: bloco `previews` no mesmo arquivo; configurações e secrets separados da produção.
- GitHub Actions executa testes e publica somente Preview quando as credenciais estão configuradas.

## Persistência atual

O histórico de chat vive somente na memória JavaScript da aba. Não há banco de dados, memória server-side nem sincronização entre dispositivos.

## Sessões e limitação atual

O cookie tem validade máxima de 8 horas e é validado por assinatura HMAC. O logout apaga o cookie no navegador, mas ainda não existe lista server-side de revogação de sessões. Uma cópia roubada do cookie poderia continuar válida até expirar; esse risco deve ser considerado antes de uso com dados sensíveis.

O Rate Limiting da Cloudflare é aproximado e distribuído por localidade. Não deve ser tratado como bloqueio global estrito.

## Próximas decisões arquiteturais

1. Validar o Preview real e a inferência.
2. Decidir estratégia de revogação de sessão antes de abrir acesso amplo.
3. Escolher armazenamento persistente com base em orçamento e requisitos de privacidade.
4. Definir autorização granular antes de adicionar ferramentas.
5. Implementar auditoria, cancelamento e limites antes de qualquer agente em segundo plano.
