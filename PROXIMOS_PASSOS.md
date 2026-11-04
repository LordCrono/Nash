# NASH — Próximos Passos e Continuidade

## Estado confirmado do projeto

- Repositório: privado, no GitHub.
- Branch principal: `main`.
- Branch de correções iniciais: `fix/initial-audit`.
- Branch de backend experimental: `feat/ai-backend-foundation`.
- Interface: `index.html`, `style.css` e `App.js`.
- Conversa com IA: ainda não conectada à interface.
- Backend experimental: preparado em `src/index.js`, ainda sem teste ou publicação.
- Memória persistente e módulos CORE/MEMORY/AGENT/GUARD: planejados, ainda não implementados.
- Cloudflare: existe um Worker chamado NASH; sua configuração e integração com GitHub precisam ser verificadas antes de qualquer deploy.

## Trabalho realizado

- Corrigida a referência do JavaScript no HTML para respeitar o nome real `App.js`.
- Melhorada a documentação inicial e preenchido o roadmap.
- Criada a branch `feat/ai-backend-foundation` a partir da branch de auditoria.
- Preparada uma API Worker com validação de entrada e autenticação por segredo.
- Preparado o binding Workers AI e a configuração de assets estáticos.
- Adicionado `BACKEND_MVP.md` com pré-requisitos e critérios de validação.
- Nenhum segredo foi adicionado ao repositório.
- Nenhuma alteração foi feita diretamente na branch `main`.
- Nenhum deploy foi executado.

## Próximas ações

1. Revisar os arquivos e validar a configuração Wrangler.
2. Confirmar no Cloudflare como o projeto está conectado ao GitHub e quais comandos de build/deploy estão configurados.
3. Configurar o binding Workers AI e o segredo `NASH_ACCESS_TOKEN` no ambiente Cloudflare, sem compartilhar o valor do segredo.
4. Testar o Worker e a inferência antes de conectar a interface.
5. Implementar a experiência de autenticação no frontend.
6. Somente após testes, avaliar integração da branch e publicação.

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
