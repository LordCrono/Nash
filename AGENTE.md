# NASH AGENT 0.1 — O Nash vira um agente

> O Nash deixa de ser só um chat que responde e passa a ser um AGENTE:
> ele percebe o próprio estado, planeja, testa, propõe melhorias e
> lembra — trabalhando na própria evolução junto com o Muse.

## O que é o agente

O NASH AGENT é o módulo de planejamento e execução do Nash
(ARQUITETURA.md: NASH AGENT). Ele roda dentro do próprio site do Nash,
no navegador do usuário, sem servidor e sem custo. Ele não é um
serviço separado: é um arquivo (`nash-agent.js`) carregado junto com
o roteador híbrido.

O agente **não é o Muse** e não substitui o Muse. Ele é o "Nash
dentro do Nash": quem percebe os problemas do dia a dia (Gemini
dando 404, Mistral dando 402, cadastro travado) e organiza o
trabalho de corrigir — e o Muse é quem revisa, implementa e publica
as mudanças no repositório.

## Como funciona o ciclo

Toda vez que o usuário define uma meta (ou toca em "Rodar ciclo do
agente" no painel Configurar → Evolução), o agente roda 5 passos:

1. **Perceber** — levanta o estado sem tocar na rede e sem ler
   nenhuma chave: quais provedores têm chave salva (só sim/não),
   quantas propostas estão abertas, quantas entradas tem o log.
2. **Planejar** — monta 2 a 4 passos curtos em pt-BR para a meta.
   Exemplos: meta sobre o Gemini → testar o Gemini e verificar o
   modelo descoberto; meta sobre o Mistral → testar e registrar o
   erro exato; meta sobre cadastro → criar proposta de desbloqueio.
3. **Agir** — executa cada passo: testa provedor com o roteador
   (`NashRouter.testProvider`), raciocina com a melhor IA disponível
   (`NashRouter.chat`) ou cria uma proposta. Cada passo é guardado:
   se falhar, vira registro, não trava o ciclo.
4. **Verificar** — confere se o resultado bate com a meta. Valeu se
   ao menos um passo de fundo (teste, raciocínio ou proposta) deu
   certo. Perceber e registrar não contam.
5. **Lembrar** — grava o ciclo inteiro no log de evolução, no
   `localStorage` deste navegador (chave `nash:agent-log`, no
   máximo 200 entradas).

Se não há nenhuma IA real disponível (só fallback local), o passo
de raciocínio é marcado como "sem IA real" — o agente nunca inventa
que uma IA respondeu.

## API do agente (no navegador)

`window.NashAgent` expõe:

| Função | O que faz |
| --- | --- |
| `setGoal(text)` | Define a meta e roda um ciclo (devolve Promise com o relatório). |
| `getGoal()` | Meta atual guardada. |
| `runCycle(goal)` | Roda um ciclo para a meta (sem mudar a meta guardada). |
| `perceive()` | Estado atual (sem rede, sem chaves). |
| `plan(state, goal)` | Passos do ciclo para a meta. |
| `getLog()` | Log de evolução (cópia). |
| `proposeEvolution(text)` | Cria uma proposta (título = primeira linha). |
| `listProposals()` | Propostas guardadas (cópia). |
| `markProposal(id, status)` | Marca `aplicada` ou `recusada` (ou volta para `proposta`). |
| `exportProposal(id)` | Markdown da proposta (para baixar). |
| `seedProposals()` | Cria as 3 propostas iniciais, só se não houver nenhuma. |

Na primeira abertura, o agente já semeia 3 propostas reais do
estado atual do Nash (05/12/2026):

1. **Gemini: descoberta automática de modelo** — o modelo fixo
   `gemini-2.5-flash` dava HTTP 404 com chaves novas do AI Studio;
   a correção é descobrir o modelo via `GET /v1beta/models`.
2. **Mistral 402: verificar créditos gratuitos e modelo alternativo**
   — HTTP 402 é "pagamento necessário": conferir se o modo gratuito
   está ativo e testar outro modelo.
3. **Groq e OpenRouter: desbloquear o cadastro pelo iPhone** — Groq
   recusa o cadastro (`signup_blocked`) e o OpenRouter trava no
   Turnstile do Cloudflare no navegador da nuvem.

## Como o Nash evolui junto com o Muse

```
Usuário define meta no app
      ↓
Nash Agent percebe → planeja → testa → propõe (no navegador)
      ↓
Pessoa exporta a proposta em Markdown (botão no painel Evolução)
      ↓
Muse revisa a proposta, implementa no workspace e abre PR
      ↓
PR é revisada e fundida na main → GitHub Pages publica
      ↓
Nash Agent testa de novo e registra o resultado no log
```

Regras que valem para todo mundo (VISION.md e DECISOES.md):

- **Propor não é aplicar.** Nada que o agente propõe muda
  produção sozinho. Toda mudança no repositório passa por PR e
  aprovação humana.
- **O agente nunca toca em chaves, configurações, pagamentos ou
  arquivos.** Ele só lê "existe chave?" (sim/não) e escreve no
  `localStorage` deste navegador.
- **Sem gasto.** O agente só usa provedores gratuitos já
  configurados e nunca pede cartão.
- **Tudo registrado.** Ciclos e propostas ficam no log de evolução
  e nas propostas exportadas — nada some quando a conversa acaba.

## O workflow do GitHub (nash-evolve.yml)

O arquivo `.github/workflows/nash-evolve.yml` já existe no repo e
continua existindo — mas ele **não** lê as propostas do app: elas
vivem no `localStorage` do navegador e o GitHub Actions não tem
acesso a elas. A ponte entre o app e o workflow é humana (exportar
Markdown → revisar → PR), como no diagrama acima.

Atualização mínima desta versão (AGENT 0.1):

- Gatilho semanal (`schedule`, segunda 09:00 UTC) para o novo job
  `static-checks`, que roda `node --check` nos arquivos JS do app
  e verifica que nenhuma chave real entrou no código. Esse job
  funciona hoje, sem segredos e sem IA.
- O job `evolve` continua como estava (manual ou por push em
  `.nash/evolution-mission.txt`), mas atenção: ele precisa de
  infraestrutura que **não existe** neste repositório
  (`wrangler.jsonc`, pasta `public/`, `package.json` com
  `npm test`) e dos segredos `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID` e `GEMINI_API_KEY` criados pelo usuário
  em Settings > Secrets. Sem eles, o job `evolve` falha — e sem
  segredo de LLM nenhum workflow chama IA nenhuma; só rodam as
  verificações estáticas.

## Arquivos desta versão

| Arquivo | O que mudou |
| --- | --- |
| `nash-router.js` | Descoberta de modelo do Gemini (`GET /v1beta/models`, escolhe flash estável, cache 7 dias); `testProvider`/`testAll` mostram o modelo realmente usado; `chat()` devolve o modelo real. |
| `nash-agent.js` | Novo: ciclo perceber → planejar → agir → verificar → lembrar; propostas e log em `localStorage`; API `window.NashAgent`. |
| `App.js` | Seção Evolução no painel: meta, "Rodar ciclo", log e propostas (exportar Markdown, marcar aplicada/recusada). |
| `index.html` | Carrega `nash-agent.js` após o roteador e antes do `App.js`; fieldset Evolução no painel. |
| `style.css` | Estilos do log e dos cartões de proposta. |
| `.github/workflows/nash-evolve.yml` | Gatilho semanal + job `static-checks`; comentários ligando o workflow ao agente do app. |
| `AGENTE.md` | Este documento. |

## Próximos passos depois do 0.1

1. **Publicar e testar no ar** — subir por PR, esperar o Pages
   publicar, abrir o Nash numa aba nova, rodar o ciclo com a meta
   "fazer o Gemini responder de verdade" e conferir o log.
2. **Mistral 402** — seguir a proposta 2: confirmar créditos no
   console.mistral.ai e testar o modelo alternativo.
3. **Groq / OpenRouter** — seguir a proposta 3 pelo iPhone.
4. **Memória do agente (NASH MEMORY)** — o log de evolução hoje
   vive só no navegador; o próximo passo é exportar/importar o log
   e as propostas como arquivo, para não perder a história ao
   trocar de navegador.
5. **GUARD** — quando o agente começar a propor mudanças em mais
   arquivos, adicionar a camada de permissões e auditoria prevista
   na arquitetura (o que o agente pode propor, o que é proibido).
