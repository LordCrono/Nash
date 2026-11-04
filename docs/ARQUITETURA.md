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
              ├── /api/evolution/inspect
              ├── /api/evolution/propose
              ├── /api/memory
              ├── /api/control/preview-deploy
              └── /api/chat
                    ├── Durable Object SQLite (memória do proprietário)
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
- Preview: bloco `previews` no mesmo arquivo; configurações e secrets separados da produção. O Durable Object recebe namespace e storage próprios por Preview.
- GitHub Actions executa testes e publica somente Preview quando as credenciais estão configuradas.

## Camada multi-provedor (primeira implementação)

A rota `/api/chat` aceita `provider` com os valores `cloudflare`, `openai`, `claude` ou `gemini`. A interface permite selecionar o motor. As chaves externas são lidas exclusivamente de secrets do Worker (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`); nunca são enviadas ao navegador. Os modelos podem ser ajustados por `NASH_OPENAI_MODEL`, `NASH_CLAUDE_MODEL` e `NASH_GEMINI_MODEL`. A chamada é feita diretamente às APIs oficiais via HTTPS. A seleção é manual nesta etapa: ainda não existe votação, execução paralela, roteamento automático ou síntese entre modelos.

## NASH EVOLVER — auditoria do próprio código

A rota autenticada `POST /api/evolution/inspect` lê uma lista fixa de arquivos do repositório privado usando um token GitHub com permissão Contents: Read-only. A referência analisada pode ser definida por `NASH_EVOLVER_REF`; o padrão é `feat/nash-evolver-foundation`. O conteúdo é limitado e padrões conhecidos de tokens/chaves e chaves privadas PEM são redigidos antes de enviar o snapshot ao Workers AI. O módulo não escreve no GitHub, não executa código e não publica alterações.

## Memória persistente

A rota autenticada `/api/memory` lê, salva e apaga um único documento de memória do proprietário (instalação single-owner; não há isolamento multiusuário nesta versão). O armazenamento é um Durable Object com SQLite, identificado por um nome fixo de conta; as operações de escrita usam controle otimista de versão para impedir sobrescritas silenciosas. O texto salvo é limitado a 8.000 caracteres, nunca é publicado em assets e é anexado ao prompt como contexto não confiável. A interface permite carregar, editar, salvar e apagar. A conversa continua sem memória se o binding não estiver configurado ou se a leitura falhar.

A configuração declara o Durable Object em `exports` e adiciona o binding em `previews.durable_objects`; a Cloudflare cria um namespace e armazenamento isolados para cada Preview. A memória só será efetivamente persistente depois que a nova versão do Preview for publicada e validada.

## Sessões e limitação atual

O cookie tem validade máxima de 8 horas e é validado por assinatura HMAC. O logout apaga o cookie no navegador, mas ainda não existe lista server-side de revogação de sessões. Uma cópia roubada do cookie poderia continuar válida até expirar; esse risco deve ser considerado antes de uso com dados sensíveis.

O Rate Limiting da Cloudflare é aproximado e distribuído por localidade. Não deve ser tratado como bloqueio global estrito.

## Próximas decisões arquiteturais

1. Validar o Preview real, a memória SQLite e a inferência em cada provedor habilitado.
2. Implementar orquestração multi-modelo com execução paralela opcional, orçamento por tarefa e síntese de respostas.
3. Decidir estratégia de revogação de sessão antes de abrir acesso amplo.
4. Definir autorização granular antes de adicionar ferramentas.
5. Implementar auditoria, cancelamento e limites antes de qualquer agente em segundo plano.


## Control plane — solicitação limitada de Preview

A rota autenticada `POST /api/control/preview-deploy` chama a API oficial do GitHub para iniciar somente `nash-preview.yml` na branch fixa `feat/nash-evolver-foundation`. O endpoint não recebe parâmetros de workflow, ref, shell ou deploy. O token `GITHUB_ACTIONS_TOKEN` existe somente como secret no Worker Preview e deve ter escopo restrito ao repositório com Actions: Read and write. A execução e seus logs no GitHub Actions funcionam como trilha operacional da solicitação. HTTP 202 confirma apenas o aceite do dispatch, não a conclusão do deploy.

A rota permanece desativada por padrão e só responde quando a variável de ambiente `NASH_CONTROL_ENABLED=true` estiver definida no Worker Preview. Não defina essa variável em produção.