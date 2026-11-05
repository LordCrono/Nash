# NASH

NASH é um assistente pessoal em desenvolvimento, executado como PWA e Cloudflare Worker. Esta branch é o ambiente de desenvolvimento; produção permanece separada.

## Estado verificado

- Branch de desenvolvimento: `feat/nash-multi-model-council`.
- GitHub Actions: acompanhe a execução mais recente de CI e Preview para ver o estado verificado da branch.
- Preview: abra a [execução mais recente do workflow NASH Preview](https://github.com/LordCrono/Nash/actions/workflows/nash-preview.yml) e use a URL exibida no resumo. O endereço muda a cada deploy isolado.
- O Preview smoke test agora verifica health, autenticação, sessão, PWA, memória entre sessões, execução de tarefa textual e geração real de uma imagem pelo FLUX.1 schnell.
- Isso não valida todas as integrações externas nem equivale a publicação em produção.

## O que existe no código

- PWA responsivo com login, chat e controles de voz do navegador (STT/TTS dependentes do navegador).
- Cloudflare Workers AI como motor padrão; adaptadores opcionais para OpenAI, Anthropic, Gemini e DeepSeek, condicionados a secrets e modelos válidos.
- Pesquisa pública Google via ferramenta Gemini Search, quando Gemini está configurado e a opção é habilitada.
- Estúdio de imagens integrado ao FLUX.1 schnell via Workers AI, com prévia e download no navegador.
- Memória do proprietário e Diário de Aprendizagem em Durable Object SQLite, com controle otimista de versão.
- Evolver para inspecionar o repositório e propor mudanças limitadas por allowlist.
- Método FORÇA DELTA v1.0.0: engenharia direta, reversa e inversa; revisões com papéis distintos; fila persistente em Durable Object; criação de branch e PR em rascunho por ciclo autenticado, sem merge nem publicação.
- Conselho externo pago do ciclo FORÇA DELTA fica desativado por padrão; requer `NASH_FORCE_DELTA_EXTERNAL_COUNCIL=true`. O padrão usa Workers AI para evitar chamadas externas inesperadas.
- Conselho multi-modelo no fluxo de propostas do Evolver: um provedor gera a proposta, outros provedores configurados revisam e o provedor principal pode sintetizar. Isso não é consenso automático no chat.
- Diagnóstico e recuperação supervisionada de falhas.
- Fila persistente de tarefas textuais, executor Workers AI, tentativas limitadas, lease e cancelamento.
- Endpoint autenticado de capacidades para mostrar presença de bindings e credenciais sem revelar seus valores.

## O que ainda não está concluído

- Geração de vídeos: ainda não implementada. ComfyUI não está conectado; a geração de imagens atual usa FLUX diretamente no Workers AI.
- Arquivamento permanente de imagens: ainda não implementado; a imagem gerada fica na sessão do navegador até ser baixada pelo usuário.
- Google Colab: runtime ainda não integrado.
- Google OAuth para dados privados: não implementado.
- Conversa de voz em tempo real/full-duplex: não implementada.
- Histórico integral de conversas: não implementado.
- Retomada de checkpoints de trabalho parcial: não comprovada; o executor atual retenta a tarefa textual inteira após falhas transitórias.
- Execução contínua em segundo plano: ainda não implementada. O ciclo FORÇA DELTA é acionado pela interface ou endpoint autenticado; não é um agente 24/7.
- Criação autônoma de PR pelo NASH: o ciclo FORÇA DELTA pode gerar branch e PR em rascunho, mas precisa de `GITHUB_READ_TOKEN`, `GITHUB_EVOLUTION_TOKEN`, Workers AI e validação de CI/Preview. O ciclo ponta a ponta ainda não foi validado.
- Integrações OpenAI, Anthropic, Gemini e DeepSeek: só podem ser consideradas conectadas após configurar secrets válidos e testar chamadas reais.

## Estrutura

- `public/`: PWA, interface e service worker.
- `src/index.js`: Cloudflare Worker, autenticação, chat, capacidades, fila e rotas.
- `src/memory.js`: Durable Object SQLite para memória, diário e registro de tarefas.
- `src/evolver.js`: inspeção, propostas e revisão multi-modelo.
- `src/github-oidc.js`: validação de identidade OIDC do GitHub Actions.
- `src/recovery.js`: classificação de falhas e missão de recuperação.
- `src/mcp.js` e `src/mcp-auth.js`: servidor MCP e autenticação OAuth.
- `wrangler.jsonc`: bindings e configuração do Worker.
- `tests/`: testes automatizados.

## Desenvolvimento

Requer Node.js 20 ou superior.

```sh
npm install
npm test
npm run dev
```

O workflow `NASH CI` executa a suíte automatizada. O workflow `NASH Preview` publica um ambiente isolado quando habilitado e executa smoke tests. Use sempre a URL produzida pelo run mais recente; URLs de Preview podem mudar.

## Segurança e operação

- Não colocar tokens, senhas ou chaves no código, em commits ou no chat.
- Configurar credenciais somente em GitHub Actions Secrets / Cloudflare Worker Secrets.
- O ambiente de Preview é isolado da produção.
- Não há deploy automático em produção, execução de comandos arbitrários ou autonomia ilimitada.
- Propostas do Evolver são limitadas por allowlist e devem passar por testes e revisão humana.
- A fila executa tarefas textuais com Workers AI; não é um executor geral de navegador, sistema operacional ou ferramentas externas.
- A geração de imagens consome a cota de Workers AI. A interface não promete uso ilimitado; consulte os limites e preços da Cloudflare antes de ampliar o uso.
- Testes com mocks validam contratos de código, não substituem chamadas reais a serviços externos.

## Documentos

- [Documento Fundador — Nível 1](docs/DOCUMENTO_FUNDADOR_NIVEL_1.md)
- [Continuidade — Nível 2](docs/PROMPT_CONTINUIDADE_NIVEL_2.md)
- [Arquitetura atual](docs/ARQUITETURA.md)
- [Plano de evolução](docs/PLANO_DE_EVOLUCAO.md)
- [Guia de validação do Preview](docs/GUIA_DE_TESTE_PREVIEW.md)
- [Research Lab](docs/RESEARCH_LAB.md)
- [Método FORÇA DELTA](docs/FORCA_DELTA.md)
