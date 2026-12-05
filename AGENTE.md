# NASH AGENT 0.2 — O Nash EXECUTA melhorias

> Mudança de direção (05/12/2026, pedido do usuário): a ideia não é
> criar propostas, e sim **executar as melhorias juntos**. O agente
> 0.1 só propunha; o 0.2 executa de verdade, pelo navegador, usando a
> API REST do GitHub — e o Muse revisa cada PR antes de fundir.

## O que é o agente executor

O NASH AGENT é o módulo de planejamento e execução do Nash
(ARQUITETURA.md: NASH AGENT). Ele roda dentro do próprio site do
Nash, no navegador do usuário, sem servidor e sem custo. Ele não é
um serviço separado: é um arquivo (`nash-agent.js`) carregado junto
com o roteador híbrido.

O agente **não é o Muse** e não substitui o Muse. Ele é o "Nash
dentro do Nash": quem percebe os problemas do dia a dia (Gemini
dando 404, Mistral dando 402, cadastro travado) e **executa** o
trabalho de corrigir — branch, commit e PR — e o Muse é quem revisa
e funde as mudanças no repositório.

## Como funciona o ciclo de execução

Toda vez que o usuário define uma meta (ou toca em "Rodar ciclo do
agente" no painel Configurar → Evolução), o agente roda 5 passos:

1. **Detectar** — levanta o estado sem tocar na rede e sem ler
   nenhuma chave: quais provedores têm chave salva (só sim/não),
   quantas melhorias estão pendentes e executáveis, se há token do
   GitHub salvo (só sim/não) e quantas entradas tem o log.
2. **Planejar** — monta 2 a 4 passos curtos em pt-BR para a meta.
   Exemplos: meta sobre o Gemini → testar o Gemini e verificar o
   modelo descoberto; meta sobre o Mistral → testar e registrar o
   erro exato; meta sobre melhoria → testar os provedores e
   executar a próxima melhoria. O ciclo termina **executando** a
   próxima melhoria com edições, não só listando.
3. **Implementar e testar** — o executor lê os arquivos atuais da
   main pelo GitHub, aplica as edições em memória e verifica cada
   uma: o trecho a trocar precisa existir exatamente uma vez. Se
   não existir ou for ambíguo, a execução para antes de tocar no
   GitHub e a falha vira registro no log.
4. **Abrir PR** — cria a branch `nash/evolucao-<slug>-<data>`,
   commita os arquivos alterados nela e abre o PR para a main,
   com título, motivo e a lista de arquivos. O link da PR fica no
   log de execução e no cartão da melhoria.
5. **Revisar com o Muse e lembrar** — o PR fica aberto para revisão
   humana. O agente **nunca funde o próprio PR**: quem funde é o
   usuário ou o Muse. O ciclo inteiro fica no log de evolução, no
   `localStorage` deste navegador (chave `nash:agent-log`, no
   máximo 200 entradas).

Se não há nenhuma IA real disponível (só fallback local), o passo
de raciocínio é marcado como "sem IA real" — o agente nunca inventa
que uma IA respondeu.

## O token do GitHub (como criar e o que ele pode)

Para executar, o agente precisa de um **token de acesso pessoal
fine-grained** do GitHub, criado pelo usuário:

1. GitHub → Settings → Developer settings → Personal access tokens
   → Fine-grained tokens → Generate new token.
2. **Repositório: só LordCrono/Nash** (não marque nenhum outro).
3. **Permissões: Contents (Read and write) e Pull requests
   (Read and write)** — nada mais.
4. **Validade: até 90 dias** (o GitHub sugere no máximo 1 ano;
   90 dias é o bastante para o agente trabalhar e obriga a revisar
   o acesso com frequência).
5. Cole o token no campo "Token do GitHub" do painel Configurar e
   toque em Salvar.

Regras do token:

- Ele fica **só neste navegador** (`localStorage`, chave
  `nash:key:github`), como as outras chaves do Nash. Nunca é
  exibido (o campo é de senha e fica vazio ao abrir o painel),
  nunca vai para nenhum arquivo, nunca aparece em log nem em
  mensagem de erro — qualquer erro que venha da API tem o token
  apagado antes de ser registrado.
- O token **não** dá acesso a mais nada: só ao repositório Nash,
  só para ler arquivos, criar branches, commitar e abrir PRs.
- Sem o token, o botão "Executar melhoria" fica desativado e o
  ciclo registra "sem token do GitHub" — o agente continua
  mostrando as melhorias e testando provedores.
- O botão "Apagar token" remove o token deste navegador a qualquer
  momento. O token também pode ser revogado no GitHub (Settings →
  Developer settings → Personal access tokens).

## Regras de guarda (GUARD)

Valem para todo mundo (VISION.md e DECISOES.md) e o executor as
aplica antes de qualquer chamada ao GitHub:

- **Nunca direto na main.** Toda mudança vai por branch
  (`nash/evolucao-*`) + PR. O agente nunca funde o próprio PR.
- **Nunca apaga.** O executor não apaga arquivos nem branches —
  só cria ou atualiza arquivos, por commit na branch nova.
- **Só código e documentação.** Caminhos permitidos: arquivos do
  app (`*.js`, `*.html`, `*.css`, `*.md`, `*.json`, `*.yml` fora
  de workflows). Fora do escopo: arquivos ocultos (começam com
  `.`), `.github/workflows/` (a automação não é mexida pelo
  agente), arquivos de segredo (`.pem`, `.key`, `.env`, nomes com
  `secret`, `token` ou `chave`) e qualquer caminho com `..`.
- **Nunca toca em chaves, configurações, pagamentos ou produção.**
  O executor só lê "existe chave?" (sim/não) e escreve no
  `localStorage` deste navegador.
- **Sem gasto.** O executor só usa a API gratuita do GitHub e os
  provedores gratuitos já configurados. Nunca pede cartão.
- **Tudo registrado.** Ciclos, melhorias e execuções ficam no log
  de evolução (`nash:agent-log`) e no log de execução
  (`nash:agent-executions`) — nada some quando a conversa acaba.
- **Produção e decisões sensíveis exigem aprovação humana**
  (VISION.md §5, DECISOES.md §7): a PR é o ponto de aprovação.

## API do agente (no navegador)

`window.NashAgent` expõe:

| Função | O que faz |
| --- | --- |
| `setGithubToken(token)` | Salva o token do GitHub (só localStorage). |
| `clearGithubToken()` | Apaga o token deste navegador. |
| `getGithubStatus()` | `{ hasToken, owner, repo }` — nunca o valor. |
| `executeImprovement(imp)` | Executa uma melhoria: lê a main, aplica as edições, cria branch, commita e abre a PR. Devolve `{ ok, branch, prUrl, prNumber }` ou `{ ok: false, error }`. |
| `listPullRequests()` | PRs abertas do agente (`nash/evolucao-*`). |
| `getExecutions()` | Log de execução (branch + link da PR). |
| `createImprovement(text, edits)` | Cria uma melhoria (com edições ou sem). |
| `listImprovements()` | Melhorias guardadas (cópia). |
| `markImprovement(id, status)` | Marca `pendente`, `pr-aberta`, `fundida` ou `recusada`. |
| `exportImprovement(id)` | Markdown da melhoria (para baixar). |
| `seedImprovements()` | Cria as 3 melhorias iniciais (ou migra as propostas do 0.1). |
| `topExecutable()` | Próxima melhoria pendente com edições. |
| `applyEditToText(text, edit)` / `applyEditsToText(text, edits)` | Aplica edições em memória (usado pelo executor e pelos testes). |
| `setGoal(text)` | Define a meta e roda um ciclo (devolve Promise com o relatório). |
| `getGoal()` | Meta atual guardada. |
| `runCycle(goal)` | Roda um ciclo para a meta (sem mudar a meta guardada). |
| `perceive()` / `plan(state, goal)` | Estado atual e passos do ciclo. |
| `getLog()` | Log de evolução (cópia). |
| `proposeEvolution` / `listProposals` / `markProposal` / `exportProposal` | Apelidos do 0.1 (compatibilidade): criar e listar melhorias sem edições. |

## As 3 melhorias iniciais (05/12/2026)

Na primeira abertura, o agente semeia 3 melhorias reais do estado
atual do Nash (ou migra as propostas do 0.1, se existirem):

1. **Gemini: descoberta automática de modelo — FUNDIDA (PR #236).**
   O modelo fixo `gemini-2.5-flash` dava HTTP 404 com chaves novas
   do AI Studio; a correção (descobrir o modelo via
   `GET /v1beta/models`) já foi executada e fundida. Serve como
   prova de que o fluxo funciona.
2. **Mistral 402: avisar "sem créditos" e deixar o Mistral por
   último — PENDENTE, executável.** As edições são 6 trocas exatas
   em `nash-router.js`: erro 402 vira tipo `no_credits`; o
   diagnóstico passa a mostrar "HTTP 402 — sem créditos: verifique
   o plano gratuito em console.mistral.ai"; depois de um 402, o
   Mistral vai para o fim da ordem da nuvem por 24h. É a primeira
   melhoria para executar com o token.
3. **Groq e OpenRouter: ajuda de desbloqueio no app e na
   documentação — PENDENTE, executável.** Acrescenta em `HYBRID.md`
   o passo a passo de desbloqueio pelo iPhone e mostra a dica nos
   campos de Groq e OpenRouter do painel Configurar.

## Como o Nash evolui junto com o Muse

```
Usuário define meta no app (ou toca em "Executar melhoria")
      ↓
Nash Agent detecta → planeja → executa (branch + commit + PR)
      ↓
PR aberta no GitHub — link no painel Evolução e no log
      ↓
Muse revisa a PR (e o usuário também) → fundir na main
      ↓
GitHub Pages publica → Nash Agent testa de novo e registra
```

## O workflow do GitHub (nash-evolve.yml)

O arquivo `.github/workflows/nash-evolve.yml` continua existindo e
não é tocado pelo executor (a guarda proíbe mudanças em workflows).
Ele não lê as melhorias do app — elas vivem no `localStorage` do
navegador e o GitHub Actions não tem acesso a elas. A ponte entre o
app e o workflow continua sendo a PR: o agente abre, o humano
revisa, o Pages publica.

## Arquivos desta versão

| Arquivo | O que mudou |
| --- | --- |
| `nash-router.js` | Sem mudança nesta versão (descoberta de modelo do Gemini do 0.1 mantida). A correção do Mistral 402 é a melhoria nº 2, executada pelo agente — não vem embutida aqui. |
| `nash-agent.js` | Executor 0.2: token do GitHub, `executeImprovement` (branch + commit + PR), guarda de caminhos, log de execução, `listPullRequests`, ciclo terminando em execução, melhorias com edições reais. |
| `App.js` | Seção Evolução virou "Melhorias": botão "Executar melhoria" (só com token), link da PR, log de execuções, campo de token no Configurar. |
| `index.html` | Fieldset "GitHub — executar melhorias" (campo de token + como criar + Apagar token); fieldset Evolução atualizado (Melhorias + Execuções). |
| `style.css` | Estilos dos cartões de melhoria, do log de execuções e do botão desativado. |
| `sw.js` | `SHELL_VERSION` 2 → 4, para o navegador buscar o shell novo. |
| `AGENTE.md` | Este documento. |

## O que ainda precisa de humano

- **Criar o token** — só o usuário, no GitHub (o agente nunca
  pede nem recebe senha de conta; o token é colado no painel).
- **Revisar e fundir cada PR** — o agente abre, o humano funde.
- **Pagamentos** — nunca: se um provedor pedir cartão ou créditos
  pagos, o agente registra e pula; o usuário decide.
- **Mistral 402** — a correção de código é a melhoria nº 2; os
  créditos em si só se resolvem no console.mistral.ai.

## Próximos passos depois do 0.2

1. **Publicar e testar no ar** — subir por PR, esperar o Pages
   publicar, criar o token, abrir o Nash numa aba nova e executar
   a melhoria do Mistral 402; conferir a PR aberta no GitHub.
2. **Fundir a PR do Mistral** — revisar e fundir; rodar "Testar
   conexão" e confirmar a mensagem "sem créditos".
3. **Groq / OpenRouter** — executar a melhoria nº 3 e seguir o
   passo a passo pelo iPhone.
4. **Memória do agente (NASH MEMORY)** — o log de evolução e de
   execução hoje vivem só no navegador; o próximo passo é
   exportar/importar como arquivo, para não perder a história ao
   trocar de navegador.
5. **GUARD completo** — quando o agente começar a executar mudanças
   em mais arquivos, ampliar a camada de permissões e auditoria
   prevista na arquitetura (o que o agente pode executar, o que é
   proibido, e um botão de parada de emergência).
