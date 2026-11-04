# NASH — Registro de Sessões

Este documento mantém o histórico cronológico do desenvolvimento do NASH. Registra apenas atividades efetivamente realizadas.

## Sessão 001 — Fundação do projeto

**Data:** 03/11/2026

**Atividades**
- Criação do repositório privado NASH no GitHub.
- Criação dos primeiros documentos do projeto.
- Definição da estratégia de desenvolvimento com recursos mínimos.
- Planejamento da arquitetura modular e da autonomia controlada.
- Criação inicial da interface web.

**Estado registrado:** documentação inicial e interface experimental criadas. A integração com IA ainda não estava implementada.

## Sessão 002 — Auditoria técnica e correções iniciais

**Data:** 04/11/2026

**Atividades**
- Confirmado acesso de leitura e escrita ao repositório privado pelo conector GitHub.
- Inspecionados os arquivos da branch `main`.
- Identificada divergência entre o caminho `app.js` no HTML e o nome real `App.js`.
- Criada a branch `fix/initial-audit` para isolar as correções.
- Atualizada a referência do script no HTML para `./App.js`.
- Melhorados README, roadmap e documentação de continuidade.
- Registrada a necessidade de validar a publicação no Cloudflare antes de qualquer novo deploy.

**Limites desta sessão**
- As alterações foram preparadas em uma branch separada; ainda precisam de testes e revisão antes de serem incorporadas à `main`.
- A integração com IA, memória persistente e módulos autônomos não foi implementada.
- Nenhum deploy manual foi executado.

## Sessão 003 — Fundação experimental do backend de IA

**Data:** 04/11/2026

**Atividades**
- Criada a branch `feat/ai-backend-foundation` a partir da branch de auditoria.
- Preparado `src/index.js` com rota `POST /api/chat`, validação de dados e autenticação por segredo.
- Preparado `wrangler.jsonc` com assets estáticos, roteamento de API e binding Workers AI.
- Criado `.assetsignore` para impedir publicação de documentação, configuração e código do servidor como assets públicos.
- Criado `BACKEND_MVP.md` com arquitetura, requisitos de segurança e critérios de teste.
- Adicionados `package.json` e `tests/worker.test.js`, sem dependências externas de runtime.
- Executados 11 testes automatizados locais com Node.js 22: **11 passaram, 0 falharam**.

**Decisões**
- Usar inicialmente Cloudflare Workers AI para evitar uma chave de API de outro provedor na primeira prova de conceito.
- Manter o modelo substituível e as credenciais fora do frontend e do repositório.
- Não conectar a interface nem publicar antes de validar a autenticação e as configurações do ambiente.

**Revisão de compatibilidade Cloudflare**
- Identificado que o modelo inicial `@cf/meta/llama-3.1-8b-instruct` foi descontinuado pela Cloudflare em 30/05/2026.
- Atualizado o backend e os testes para `@cf/meta/llama-3.2-3b-instruct`, modelo ativo para diálogo multilíngue.
- Adicionada a dependência Wrangler `^4.135.0`, necessária para Worker Previews.
- O check `Workers Builds: nash` do commit `1404df073adfd777afd4abbcf0f63e65c4479fd4` concluiu com sucesso. A Preview URL e a disponibilidade da aplicação ainda não foram verificadas.
- A suíte atualizada ainda precisa ser executada após a revisão do modelo.

## Sessão 004 — Revisão de segurança e prontidão para Preview

**Data:** 04/11/2026

**Atividades**
- Confirmado no GitHub o check Cloudflare `Workers Builds: nash` como `completed / success` para o commit anterior.
- Reinspecionados Worker, Wrangler, interface, assets ignorados e documentação.
- Substituída a leitura integral do corpo HTTP por leitura em fluxo com limite máximo de 20.000 bytes.
- Adicionada rejeição antecipada de Content-Length acima do limite e validação de UTF-8.
- Adicionado teste para corpo declarado acima do limite.
- Atualizada a documentação para separar build bem-sucedido de teste real de runtime/inferência.
- Registrado `@cf/zai-org/glm-4.7-flash` como candidato futuro para avaliação de chamadas de ferramentas e programação, sem trocar o modelo inicial de baixo custo.

**Limites**
- Os testes ampliados ainda precisam ser executados localmente.
- A Preview URL não foi localizada/validada nesta sessão.
- O segredo e o binding precisam ser conferidos no ambiente Preview.
- Não houve inferência real nem deploy manual de produção.
- A interface ainda não está conectada ao backend.

---

## Modelo para novas sessões

### Sessão [número]

**Data:**

**Objetivos**

**Atividades realizadas**

**Decisões importantes**

**Problemas identificados**

**Soluções encontradas**

**Testes e resultados**

**Situação ao final da sessão**

**Próximos passos**

**Regra:** ideias e funcionalidades planejadas não devem ser registradas como implementadas.


## Sessão 005 — Atualização de segurança, CI e reconciliação documental

**Data:** 04/11/2026

**Atividades**
- Confirmada a execução do workflow mais recente como `completed / success`.
- Confirmado que a etapa de testes automatizados passou.
- Verificado que as etapas de deploy e configuração de secrets terminaram sem erro porque foram puladas pela ausência das credenciais necessárias; não houve publicação comprovada.
- Conferido o workflow: são necessários três GitHub Actions secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `NASH_LOGIN_PASSWORD`). O segredo de sessão é gerado pelo workflow durante a publicação.
- Reinspecionados o Worker, a interface, a configuração Wrangler e os documentos de continuidade.
- Atualizados o roadmap e o guia de próximos passos para refletir o estado real da branch `feat/session-auth`, sem marcar deploy ou inferência real como concluídos.

**Limites**
- O Preview ainda depende da configuração manual dos três secrets pelo proprietário da conta.
- O funcionamento visual da CSP, os bindings do Preview e uma inferência real ainda precisam ser testados no navegador.
- Nenhuma alteração foi feita em `main` e nenhum deploy de produção foi executado.
