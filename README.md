# NASH

NASH é uma inteligência pessoal em desenvolvimento, com interface PWA, conversa com modelos de IA, memória persistente e evolução supervisionada.

## Estado desta versão

- Versão da interface e do servidor MCP: **1.0**.
- Branch ativa: `feat/nash-chatgpt-mcp`.
- Pull request #2: proposta em revisão, ainda draft e não mesclada.
- O Worker de produção não é atualizado por esta branch. Testes e validação devem ocorrer no Preview.
- O motor padrão é Cloudflare Workers AI (`@cf/meta/llama-3.2-3b-instruct`). OpenAI, Claude e Gemini são adaptadores opcionais e dependem de chaves próprias, modelos válidos e limites do provedor.
- A memória é um documento privado do proprietário em Durable Object SQLite. A gravação pela interface e pelo MCP usa controle otimista de versão; a comparação e a escrita são executadas em uma transação SQLite.
- O chat recebe a memória como contexto não confiável. Nesta versão, a interface web grava pela seção **Memória do NASH**; o modelo não deve afirmar que salvou algo sem confirmação do servidor.
- O EVOLVER inspeciona uma lista limitada de arquivos e pode gerar propostas restritas. Não aplica alterações automaticamente.

## Documentos de origem e continuidade

- [Documento Fundador — Nível 1 concluído](docs/DOCUMENTO_FUNDADOR_NIVEL_1.md)
- [Prompt de continuidade — início do Nível 2](docs/PROMPT_CONTINUIDADE_NIVEL_2.md)
- [NASH Memory of Origin — histórico fundador](docs/MEMORY_OF_ORIGIN.md)

O Nível 1 é um marco conceitual. A versão técnica exibida pelo código (1.0) não significa que todos os objetivos conceituais do roadmap estejam concluídos.

## Documentação técnica

- [Arquitetura atual](docs/ARQUITETURA.md)
- [NASH Research Lab — protocolo e auditoria inicial](docs/RESEARCH_LAB.md)
- [Corpus inicial de benchmark dos modelos](research/benchmark-cases.json)
- [Plano de evolução](docs/PLANO_DE_EVOLUCAO.md)
- [Guia de validação do Preview](docs/GUIA_DE_TESTE_PREVIEW.md)
- [Configuração OAuth/MCP](docs/mcp-auth-setup.md)
- [Histórico da fundação do backend](BACKEND_MVP.md)

## Componentes principais

- `public/index.html`, `public/style.css`, `public/App.js`: PWA e interface mobile.
- `public/sw.js`: cache versionado somente do app shell; API, MCP e OAuth nunca são armazenados no cache.
- `src/index.js`: Worker, autenticação por sessão, chat, memória e rotas de evolução.
- `src/memory.js`: Durable Object SQLite com compare-and-swap atômico por transação.
- `src/mcp.js` e `src/mcp-auth.js`: endpoint MCP Streamable HTTP e validação de tokens OAuth RS256.
- `src/evolver.js`: auditoria somente leitura e propostas de alterações em arquivos permitidos.
- `src/control-plane.js`: dispatch fixo do workflow de Preview na branch ativa.
- `wrangler.jsonc`: bindings do Worker, Workers AI, Durable Object e Rate Limiting.
- `tests/`: testes automatizados do Worker, memória, MCP e PWA.

## Desenvolvimento e validação

Requer Node.js 20 ou superior.

```sh
npm install
npm test
npm run dev
```

O workflow `NASH CI` executa `npm test`. O Preview deve ser publicado somente pelo fluxo configurado para a branch `feat/nash-chatgpt-mcp`. A URL mais recente deve ser obtida no resumo do deploy/PR; não reutilize links antigos nem confunda URLs de deployment efêmeras com o endereço canônico do recurso OAuth.

## Integração MCP com ChatGPT

O endpoint é `/mcp`. Ferramentas disponíveis:

- `nash_health`: estado das integrações, sem revelar segredos.
- `nash_memory_read`: leitura da memória.
- `nash_evolution_inspect`: auditoria do repositório.
- `nash_memory_save`: gravação da memória, exige `nash:write` e versão esperada.
- `nash_evolution_propose`: proposta de mudança sem aplicar.

O código MCP não significa que o conector já esteja conectado ao ChatGPT. A conexão real depende de um provedor OAuth configurado, variáveis e secrets do Preview, callback/redirect URI e workspace/plano ChatGPT elegível. Consulte [mcp-auth-setup.md](docs/mcp-auth-setup.md). Nunca compartilhe tokens ou Client Secrets no chat.

## Segurança e limites

- Não fazer merge nem deploy de produção sem aprovação explícita.
- Não colocar senhas, tokens ou chaves em código, commits, frontend ou mensagens.
- O login usa cookie HttpOnly, Secure e SameSite=Strict, com validade de 8 horas.
- O logout apaga o cookie no navegador; revogação server-side de sessões ainda não está implementada.
- A instalação atual é single-owner; não habilitar múltiplas contas sem isolamento por usuário.
- O Rate Limiting da Cloudflare é aproximado e distribuído por localidade.
- Testes automatizados usam mocks para IA; não comprovam inferência real nem conexão OAuth.
- Não existe agente contínuo em segundo plano nesta versão. A evolução permanece supervisionada e sem aplicação automática.

## Princípios

Priorizar soluções sustentáveis e de baixo custo, proteger os dados do proprietário, distinguir capacidades implementadas de planos futuros e manter aprovação humana para ações sensíveis.
