# NASH — Próximos Passos e Continuidade

## Estado confirmado do projeto

- Repositório: privado, no GitHub.
- Branch principal: `main`, preservada.
- Branch de correções iniciais: `fix/initial-audit`.
- Branch de backend experimental: `feat/ai-backend-foundation`.
- Interface: `index.html`, `style.css` e `App.js`.
- Conversa com IA: ainda não conectada à interface.
- Backend experimental: preparado em `src/index.js`; requer validação de runtime e inferência real.
- Memória persistente e módulos CORE/MEMORY/AGENT/GUARD: planejados, ainda não implementados.
- Cloudflare: o check `Workers Builds: nash` para o commit `1404df073adfd777afd4abbcf0f63e65c4479fd4` concluiu como `completed / success`. Isso confirma o build da branch, não a disponibilidade da aplicação ou a inferência real.

## Trabalho realizado

- Corrigida a referência do JavaScript no HTML para respeitar o nome real `App.js`.
- Melhorada a documentação inicial e preenchido o roadmap.
- Criada a branch `feat/ai-backend-foundation` a partir da branch de auditoria.
- Preparada uma API Worker com validação de entrada e autenticação por segredo.
- Preparado o binding Workers AI e a configuração de assets estáticos, inclusive o binding para Previews.
- Adicionados comandos de desenvolvimento e testes automatizados.
- Criados testes do Worker; a execução anterior teve 11 aprovados com Node.js 22 e binding de IA simulado. A suíte foi ampliada nesta revisão e precisa ser executada novamente.
- Adicionado limite de leitura em fluxo para o corpo da requisição, além da validação antecipada de Content-Length.
- Nenhum segredo foi adicionado ao repositório.
- Nenhuma alteração foi feita diretamente na branch `main`.
- Nenhum deploy manual de produção foi executado.

## Próximas ações

1. Abrir o detalhe do build e localizar a Preview URL da branch `feat/ai-backend-foundation`.
2. Testar `GET /api/health` na URL de prévia e conferir se os assets carregam.
3. Confirmar no painel se o Preview possui o binding Workers AI e o segredo `NASH_ACCESS_TOKEN`; o segredo nunca deve ser enviado pelo chat nem colocado no frontend.
4. Definir autenticação segura para o usuário final. Não colocar um token Bearer permanente no JavaScript público.
5. Rodar `npm test` e `npm run dev` após esta revisão.
6. Testar uma inferência real somente depois de validar a autenticação e os bindings.
7. Conectar a interface ao backend depois que os testes de segurança e integração passarem.
8. Somente após os testes, avaliar integração da branch e publicação.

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
