# Operacionalização do Arsenal Top 5 — rotas, evidências e status

Data: 2026-12-13. Branch `feat/arsenal-top5-operational` sobre
`feat/arsenal-top5-adapters` (PR #257). Custo comprovado: **R$ 0** —
nenhum cartão, crédito ou API paga; downloads gratuitos sem conta
declarados abaixo. Sem merge, sem deploy, sem tocar
Workers/produção/domínio/secrets.

## Rotas operacionais

### 1. Executor local efêmero (acionado pelo Orchestrator) — COMPROVADO
`arsenal/executor/job-queue.js` + `arsenal/executor/run-job.mjs`:
fila persistente (checkpoint atômico 0600 a cada transição),
idempotência por chave/hash (anti-duplicação), retry limitado com
backoff só em falha transitória (recusa de gate é terminal),
recuperação de job RUNNING após reinicialização, registro de custo
(R$ 0) e recursos (ms/RSS) por tentativa, params JSON limitados a
256 KiB. O gate é consultado pelo Orchestrator/adaptador a cada
execução; DISCOVERED/AUDITED/BLOCKED nunca executam.

Jobs reais locais (2026-12-13): MarkItDown COMPLETED validado
1.571 ms; DuckDB COMPLETED validado 267 ms; Demucs recusado
terminalmente (sem candidata executável, 1 tentativa).

### 2. GitHub Actions (repo público, runner padrão) — BLOCKED por permissão
Workflow pronto em `arsenal/docs/actions/arsenal-top5-operational.yml`,
mas o push para `.github/workflows/` foi recusado pelo GitHub em
2026-12-13: o token OAuth atual (escopos gist/read:org/repo) não tem
escopo `workflow`. Ativação exige ação do dono: conceder escopo
`workflow` ao token ou mover o arquivo para `.github/workflows/` pela
interface do GitHub. Até lá a rota Actions é BLOCKED e nenhuma
ferramenta é promovida a ACTIVE por ela. Desenho do workflow: `contents: read`,
sem secrets/deploy/escrita, timeout 10 min, concurrency sem
cancelamento. Actions habilitado no repo (API:
`enabled:true, allowed_actions:"all"`, token padrão read-only).
Runner padrão em repo público é gratuito e ilimitado (docs oficiais
do GitHub); larger runners são pagos e proibidos aqui.
Gatilho sem merge: push nesta branch tocando `arsenal/**`.
`workflow_dispatch` só existirá após o arquivo chegar à `main`
(regra do GitHub) — declarado, não fingido.
Run de prova: NOT RUN (bloqueio de permissão acima); o primeiro push
após a ativação dispara a prova e o run ID deve ser registrado aqui.

### 3. Google Colab gratuito — NOT RUN (documentado)
`arsenal/docs/colab/arsenal-top5-colab.ipynb` pronto para execução
manual do dono. Sem sessão interativa não há automação legítima;
nenhuma conta criada, nenhuma quota contornada, nenhuma execução
declarada a partir do notebook.

## Ferramentas — evidência e status

| Ferramenta | Antes | Depois | Evidência nova |
|---|---|---|---|
| MarkItDown 0.1.10 | VALIDATED | VALIDATED (ACTIVE bloqueado: rota Actions sem permissão de push) | job local via fila+Orchestrator validado; HTML/DOCX/PDF e inválidos já provados no módulo |
| DuckDB 2.0.1 | VALIDATED | idem | job local via fila+Orchestrator validado (GROUP BY conferido); SQL destrutivo recusado no módulo; não substitui Supabase |
| librosa 1.0.1 | IMPLEMENTED | **VALIDATED** | áudio real do dono somente leitura, hash preservado (abaixo) |
| faster-whisper 1.2.1 | IMPLEMENTED | **VALIDATED** | PT-BR + tiny/base/small medidos (abaixo) |
| Demucs | AUDITED/BLOCKED | AUDITED/BLOCKED | licença dos pesos incerta; gate recusa; sem execução comercial |

ACTIVE exige rota operacional comprovada: só MarkItDown/DuckDB têm
rota Actions desenhada nesta etapa, e a promoção depende do run
real verde — job local sozinho não basta.

### librosa com áudio real (somente leitura, byte a byte preservado)
- `Smoky_-_Santa.wav` (24.394.734 B, 138,291 s): BPM estimado
  129,20, tonalidade estimada A menor (corr. 0,804), parede 10,81 s,
  RSS 518,8 MB.
- `DissHavoc_final.wav` (35.757.766 B, 202,708 s): BPM estimado
  136,00, E menor (corr. 0,709), parede 8,41 s, RSS 649,8 MB.
- sha256 e mtime idênticos antes/depois nos dois; só relatório,
  nenhum timbre/sample/melodia/arranjo alterado. BPM/tonalidade são
  estimativas (oitava possível), sem referência do dono.

### faster-whisper PT-BR e modelos (pin `av==16.0.1` verificado)
Fala PT-BR sintética local (Piper `pt_BR-faber-medium`, download
gratuito sem conta declarado; 10,495 s, 29 palavras conhecidas):
tiny detecta `pt` 0,9954 mas WER 41,4%; **base WER 13,8%, recall
89,7%, 4,39 s, RSS ~319 MB** (melhor custo/qualidade na amostra);
small WER 20,7%, 9,12 s, RSS ~608 MB. Base EN sintético: recall
100%, WER 0%. Amostra única de TTS — não generaliza para voz real;
voz real do dono NOT RUN.

## Testes
Suíte do Arsenal: **53/53 PASS** com venvs pinados (45 anteriores +
8 do executor), repetida em clone limpo antes da entrega.
Cenários cobertos: fila/idempotência/retry/recuperação/custo,
gate/Demucs recusado, jobs reais MarkItDown/DuckDB, regressões.
Falha de rede: rota local não usa rede; Actions depende do GitHub
(falha vira run vermelho rastreável, sem custo).

## Limitações e bloqueios honestos
- Colab NOT RUN; Actions BLOCKED por escopo `workflow` ausente no token; `workflow_dispatch` também exigiria o arquivo na main.
- librosa/faster-whisper VALIDATED, não ACTIVE (sem rota operacional
  comprovada para elas nesta etapa).
- Demucs BLOCKED comercial até esclarecer licença dos pesos.
- Nenhuma ferramenta roda em Cloudflare Workers Free ou iPhone.
- Executor local é um processo/host; fila distribuída não prometida.
