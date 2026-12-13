# Checkpoint — ARSENAL INFINITO (primeira etapa, 2026-12-13)

## Achado que muda o desenho

A auditoria (`docs/AUDITORIA.md`) provou que **o Arsenal já existe várias
vezes** na linhagem do Worker (fora da main): `src/arsenal.js` (33
capacidades), `src/tool-registry.js` (~34 tools), `src/core/tool-registry.js`
(segundo registry), `src/capability-catalog.js` (89 capacidades), quatro
orquestradores e painel em `public/App.js`. A main é só o PWA estático
2.0.1. **Discovery de ferramentas é a peça que não existe.**

Portanto esta etapa NÃO cria um quinto inventário concorrente: entrega a
camada que faltava — catálogo externo verificado (43 ferramentas, limites
Free conferidos em fonte oficial em 2026-12-13), pipeline de descoberta/
avaliação com security gate, contrato de adaptador e orchestrator testáveis
— como módulo isolado `arsenal/` sobre a main, pronto para virar facade
sobre os registries existentes quando a decisão de tronco (main vs
linhagem do Worker) for tomada pelo dono.

## Entregue e testado nesta etapa

- Registry com regra ACTIVE = integração + teste enforced; transições por
  escada de evidência; recusa de segredo embutido.
- Catálogo inicial: 43 ferramentas — ACTIVE 3 (FFmpeg, Cloudflare, GitHub),
  IMPLEMENTED 3 (Supabase, ComfyUI, Google Colab), AUDITED 27,
  DISCOVERED 2, BLOCKED 8 (sem rota gratuita/cartão/comercial).
- Discovery Engine: fontes, avaliação 11 critérios, security gate,
  ingestão como DISCOVERED/BLOCKED, promoção a AUDITED condicionada.
- Universal Tool Adapter: REST, MCP, processo local (allowlist), banco,
  Supabase (secret-only, fail-closed, heartbeat com INSERT real).
- Orchestrator: score por evidência/custo/cartão/open source, fallback,
  registro em memória operacional; caminho real local com FFmpeg.
- Memória operacional versionada (`memory/log.json`).
- Painel protótipo responsivo com botões honestamente pendentes.
- Testes: `npm test` — ver resultado no PR (PASS/FAIL reais).

## Não comprovado / pendente (honesto)

- Execução contínua da descoberta e heartbeat anti-pausa: desenho pronto,
  agendamento NÃO ativo. Operação contínua não declarada.
- Wiring no Worker/PWA: pendente da decisão de tronco e de aprovação;
  facade proposta em `src/core/arsenal-registry.js` na linhagem.
- Supabase ao vivo via adaptador: BLOCKED até o dono inserir a secret key.
- Transporte MCP real, adaptadores SDK/webhook completos: pendentes.
- Consumo/limites ao vivo no painel: pendente do Free Resource Manager.
- Merge/deploy: proibidos nesta missão; PR em draft.

## Próximos passos priorizados

1. Dono decide o tronco (main vs linhagem do Worker) — destrava a facade
   de unificação dos registries/orquestradores existentes.
2. Dono insere `SUPABASE_SECRET_KEY` como secret → validar adaptador e
   heartbeat ao vivo; ativar agendamento gratuito (Actions/cron).
3. Discovery agendado alimentando `availability` dos registries existentes.
4. Painel sobre `/api/arsenal` + `/api/capabilities` já existentes.
5. Promover ferramentas AUDITED → APPROVED → IMPLEMENTED uma a uma, com
   teste, começando pelas de maior valor e rota gratuita confirmada
   (ex.: Upstash, Qdrant, Langfuse, Tavily, Groq).

## Etapa Aquisição Total (2026-12-13, simultânea ao Resgate)
- Catálogo: 43 → 785 candidatos, 30/30 categorias. ACTIVE 3,
  VALIDATED 3 (FFprobe/loudnorm/SQLite locais), IMPLEMENTED 3,
  AUDITED 77, DISCOVERED 595 (não auditadas), BLOCKED 104.
- Top 100 priorizado + top 30 validação documental (`docs/VALIDACAO-TOP30.md`,
  `registry/priorities.json`); nenhuma das 30 integrada/validada ao vivo.
- Capability Engine, agentes especializados, composition root isolado,
  painel atualizado. Sem wiring no runtime (Resgate P0 no núcleo).
- Revisão independente: P0 de segurança/honestidade corrigidos com testes
  adversariais. Testes: 38/38 PASS.
- Relatório completo: `docs/RELATORIO-AQUISICAO.md`.

## Etapa Validação Real Top 5 (2026-12-13, Aquisição Total fase 2)
- 5 provas reais locais executadas com arquivos sintéticos, R$ 0, ambientes
  isolados: MarkItDown 0.1.10 PASS (HTML/DOCX/PDF 11/11), DuckDB 2.0.1
  PASS 29/29, librosa 1.0.1 PASS (120 BPM medido 117,45; 440 Hz exato),
  faster-whisper 1.2.1 PASS com pin av==16.0.1 (tiny CPU, 2,8x tempo
  real), Demucs 4.1.0 PASS CPU sintético (soma dos stems erro RMS 0,6%).
- Registry: AUDITED 77 -> 73, APPROVED 0 -> 4 (MarkItDown, DuckDB,
  librosa, faster-whisper). Demucs mantido AUDITED: uso comercial
  BLOCKED pela licença incerta dos pesos, apesar da prova técnica.
- Nenhuma vira VALIDATED ainda: falta adaptador no arsenal + teste no
  módulo e job real na rota gratuita (Actions privado/Colab/Kaggle).
  Nenhuma roda em Cloudflare Workers Free; nenhuma tem servidor
  permanente gratuito; teste local != iPhone.
- Relatório completo: `docs/VALIDACAO-TOP5.md`.
- Próximos passos: adaptadores + jobs reais das 4 APPROVED; teste Demucs
  em música real via Colab GPU com julgamento do dono e decisão de
  licença; teste faster-whisper PT-BR com base/small.

## Etapa Integração Controlada Top 5 (2026-12-13, autorização do dono)
- Adaptadores das 4 aprovadas dentro do módulo (`adapters/<ferramenta>/`:
  adapter.py + cli.py JSON + contract.json + requirements pinados +
  test_adapter.py + run_job.py), registrados no Orchestrator real via
  `adapters/top5.js` atrás do gate `authorized-tools.json`/`gate.js`.
  Demucs sem adaptador: AUDITED/BLOCKED comercial (licença dos pesos).
- Testes Python no módulo (venv pinado, sintéticos): MarkItDown 16/16,
  DuckDB 8/8, librosa 21/21, faster-whisper 13 PASS/1 NOT RUN (PT-BR);
  jobs reais PASS nas 4. Gate 9/9.
- Registry: MarkItDown e DuckDB APPROVED -> VALIDATED (evidence.integration
  + evidence.test novas); librosa e faster-whisper -> IMPLEMENTED
  (VALIDATED aguarda áudio real do dono / PT-BR). Contagens: ACTIVE 3,
  VALIDATED 5, IMPLEMENTED 5, AUDITED 73, DISCOVERED 595, BLOCKED 104.
  Nenhuma ACTIVE: rota operacional além do job efêmero local NOT RUN
  (Actions/Colab/Kaggle); Workers Free/iPhone não rodam.
- Suíte do Arsenal executada (antes NOT RUN): base 3228a93 tinha falha
  pré-existente 37/38 (priorities.json defasado); regenerado do catálogo
  atualizado. Final: 45/45 PASS com venvs apontados (jobs reais DuckDB e
  MarkItDown via Orchestrator), 43 PASS + 2 skip declarados sem venv.
- Sem wiring no runtime/PWA/Worker; sem merge/deploy nesta etapa.
