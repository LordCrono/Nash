# NASH — Próximos Passos e Continuidade

## Estado confirmado do projeto

- Repositório: privado, no GitHub.
- Branch principal: `main`.
- Branch de correções iniciais: `fix/initial-audit`.
- Branch de backend experimental: `feat/ai-backend-foundation`.
- Interface: `index.html`, `style.css` e `App.js`.
- Conversa com IA: ainda não conectada à interface.
- Backend experimental: preparado em `src/index.js`; possui testes unitários locais, mas ainda não foi validado no Cloudflare.
- Memória persistente e módulos CORE/MEMORY/AGENT/GUARD: planejados, ainda não implementados.
- Cloudflare: existe um Worker chamado NASH. O GitHub registrou `Workers Builds: nash` como `completed / success` para o commit `51ef188647ebbcf7629593c3efdb3654f72387cd`; isso confirma o check de build, mas a URL da prévia e a disponibilidade da aplicação ainda não foram verificadas.

## Trabalho realizado

- Corrigida a referência do JavaScript no HTML para respeitar o nome real `App.js`.
- Melhorada a documentação inicial e preenchido o roadmap.
- Criada a branch `feat/ai-backend-foundation` a partir da branch de auditoria.
- Preparada uma API Worker com validação de entrada e autenticação por segredo.
- Preparado o binding Workers AI e a configuração de assets estáticos.
- Adicionados comandos de desenvolvimento e testes automatizados.
- Criados 11 testes do Worker; todos passaram localmente com Node.js 22 e binding de IA simulado.
- Adicionado `BACKEND_MVP.md` com arquitetura, requisitos de segurança e critérios de validação.
- Nenhum segredo foi adicionado ao repositório.
- Nenhuma alteração foi feita diretamente na branch `main`.
- Nenhum deploy manual foi executado. Como os gatilhos automáticos do Cloudflare ainda não foram inspecionados, eventual preview automático permanece não confirmado.

## Próximas ações

1. Abrir o detalhe do último build e localizar a Preview URL da branch `feat/ai-backend-foundation`.
2. Testar `GET /api/health` na URL de prévia e conferir se os assets carregam.
3. Confirmar no painel se o Preview possui o binding Workers AI e o segredo `NASH_ACCESS_TOKEN`; o segredo nunca deve ser enviado pelo chat nem colocado no frontend.
4. Testar uma inferência real com uma forma de autenticação segura para o usuário final.
5. Conectar a interface ao backend somente depois de resolver a autenticação; não colocar um token permanente em JavaScript público.
6. Rodar novamente `npm test` após a atualização do modelo e validar Wrangler/Preview.
7. Somente após os testes, avaliar integração da branch e publicação.

## Protocolo de retomada

1. Ler este arquivo, `VISION.md`, `DECISOES.md`, `ROADMAP.md` e `BACKEND_MVP.md`.
2. Conferir a branch e os arquivos atuais no GitHub.
3. Identificar o último teste realmente concluído.
4. Não presumir que uma publicação ou integração funciona sem validação.
5. Registrar alterações, resultados e próximos passos.

## Regras permanentes

- Preservar o repositório privado.
- Não publicar credenciais ou dados sensíveis.
- Não apagar arquivos sem necessidade e sem registro.
- Priorizar ferramentas gratuitas ou de baixo custo.
- Pedir aprovação humana para ações sensíveis, irreversíveis ou em produção.
- Manter a documentação coerente com o código real.

Última revisão: 04/11/2026.
