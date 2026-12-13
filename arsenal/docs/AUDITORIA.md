# Auditoria do repositório LordCrono/Nash — missão ARSENAL INFINITO

Data da auditoria: 2026-12-13 (America/Sao_Paulo). Somente leitura, via API do
GitHub (conector MCP). Nenhum merge, deploy ou escrita no repo foi feito.

> Método e limites: um clone somente-leitura foi tentado e **falhou na checagem
> de risco de execução**; o clone foi abandonado e nada dele foi usado. Toda a
> evidência abaixo vem da API (listagens de árvore, leitura de arquivos, PRs e
> check runs). A busca de código da API (`search_code`) retornou **0 resultados
> para todos os termos** testados (arsenal, registry, catalog, adapter,
> orchestrator, discovery, supabase, neon, ffmpeg, comfyui, wrangler), mesmo
> existindo arquivos com esses nomes — ou seja, ela não é confiável aqui; os
> termos foram procurados nas árvores e nos arquivos lidos diretamente.
> Estados "testado" citam evidência registrada nos próprios PRs/checks, não
> execução local desta auditoria.

## 1. Estrutura atual — duas árvores divergentes, não uma

O fato central: **`main` e a linhagem do Worker são árvores quase disjuntas.**
Não é "PWA + backend no mesmo repo"; são dois produtos em branches que nunca
foram fundidas.

### 1.1 `main` @ `b2ff878fee38` (merge do PR #249, 2026-12-12) — só PWA estático

- PWA 2.0.1 na raiz: `index.html`, `App.js` (42 KB), `style.css`, `sw.js`,
  `manifest.json`, `updates.json`, `VERSION`, ícones/splashes.
- Lógica no navegador, arquivos grandes e sem módulos:
  - `nash-router.js` (~49 KB) — roteador de provedores de IA no cliente.
  - `nash-agent.js` (~49 KB) — agente que usa a API do GitHub do navegador
    (branch + PR + merge, token em `localStorage`).
  - `nash-mission.js` (~38 KB) — missões com checkpoint em `localStorage`.
  - `nash-updates.js`, `nash-config.example.js`.
- Docs na raiz (`AGENTE.md`, `ARQUITETURA.md`, `HYBRID.md`, `FASE1.md`, etc.)
  e `.nash/evolution-mission.txt`.
- **Não há** `src/`, `public/`, `wrangler.jsonc`, `package.json`, testes nem
  `supabase/`/`music/` na `main`.
- `.github/workflows/` na main tem só 2 workflows herdados da outra linhagem:
  `nash-preview.yml` (dispara em push de branches antigas do Worker e faz
  deploy de preview Cloudflare) e `nash-evolve.yml` (push na main só quando
  `.nash/evolution-mission.txt` muda + cron semanal de static-checks; o
  próprio arquivo admite que o job `evolve` precisa de `wrangler.jsonc`,
  `public/` e `package.json`, que **não existem na main**).

### 1.2 `feat/supabase-free-first` @ `a1931e314fec` — PR #252 (draft, aberto)

- Base: `main` (`b2ff878f`). 26 arquivos, +3548 linhas, **só adiciona
  `supabase/`**; nenhum arquivo existente é tocado.
- `supabase/src/`: `config.js`, `provider-abstraction.js`,
  `free-resource-manager.js`, `backend-client.js`, `adapters.js`,
  `heartbeat-runner.js`. `supabase/migrations/0001–0004` (schema, RLS,
  buckets, integridade cross-owner), `supabase/tests/` (7 arquivos +
  `tests/sql/`), `supabase/docs/` (AUDITORIA, ARQUITETURA,
  INTEGRACAO-BACKEND, VALIDACAO-REAL), `CHECKPOINT.md`, `.env.example`,
  `package.json` próprio (`node --test tests/*.test.js`, Node ≥ 20).
- Estado declarado no PR: 17/17 testes locais verdes sem conta; **nenhuma
  conta criada, nenhum secret, sem merge/deploy**; conexão real, RLS ao vivo,
  upload/Range no iPhone e Realtime **não testados**. Check run no head:
  `Workers Builds: nash` = **failure** (a árvore da main não tem
  `wrangler.jsonc` — o build do Worker não tem o que buildar).

### 1.3 Linhagem do Worker/CORE — head atual `fix/flaky-date-test-daily-cap` @ `16591b9bd128`

- É a linhagem "consolidação": uma **pilha de ~167 PRs abertos** (quase todos
  draft, empilhados branch-sobre-branch desde o PR #1). O topo útil hoje é
  `16591b9b`, que é o **merge do PR #250** (`feat/singularity-core-durable-
  scheduler-v1`, CORE) dentro de `fix/flaky-date-test-daily-cap` (PR #247,
  aberto, mergeable clean; base é outra branch da pilha, **não** a main).
  Ou seja: o CORE foi mergeado **na linhagem**, não na main.
- Logo acima na pilha: PR #248 `feat/music-validated-versioning` @
  `0371cef423cd` (aberto), que adiciona `music/` sobre essa linhagem.
- `integration/nash90s-singularity-consolidation-v1` @ `9121b885c917`
  (2026-12-04) é uma consolidação **antiga e superada**: tem `src/` parecida,
  mas sem `src/core/`, `src/autonomy/`, `src/multiverse/`,
  `src/universal-gateway/`, `command-channel.js` etc. Não usar como base.
- Árvore do Worker (head `16591b9b`):
  - `wrangler.jsonc` — Worker `nash`, `main: ./src/index.js`, assets em
    `./public` (binding `ASSETS`, `run_worker_first` em `/api/*`, `/mcp`,
    `/.well-known/*`), binding `AI` (Workers AI), Durable Object
    `NASH_MEMORY`/`NashMemory` com **storage sqlite**, rate limiter de login.
    **Sem** binding D1, R2, KV ou Queues no arquivo (ver §2).
  - `src/index.js` (~214 KB, 3354 linhas) — roteador HTTP monolítico com
    dezenas de rotas `/api/*` (health, arsenal, catalog, tools,
    tools/execute, control/command, capabilities, assets, compute,
    huggingface, kaggle, comfyui, images, chats, backup, schedules, jobs,
    login/session, memory, evolution, google, voice…).
  - `src/memory.js` (~139 KB) — classe `NashMemory` (Durable Object): fila de
    jobs com leases/alarms, schedules, autonomia, chats, backup, memória
    CORE, work ledger, Nashverse.
  - `src/core/` (21 arquivos, do PR #250 e anteriores) — contratos e
    provedores: `index.js` (container), `tool-registry.js`, `router.js`,
    `mission-envelope.js`, `autonomy.js`, `agents.js`, `agent-adapter.js`,
    `model-provider.js`, `memory-provider.js`, `storage-provider.js`,
    `task-scheduler.js`, `execution-runtime.js`, `permission-manager.js`,
    `observability.js`, `resource-manager.js`, `contracts.js`,
    `continuity.js`, `multiverse.js`, `evolution.js`, `independence.js`,
    `singularity.js`.
  - Módulos soltos em `src/`: `arsenal.js`, `tool-registry.js`,
    `tool-runtime.js` (~45 KB), `capability-catalog.js` (~40 KB),
    `agent-orchestrator.js`, `inference.js`, `compute.js`, `comfyui.js`,
    `kaggle-runner.js`, `huggingface-zerogpu.js`, `mcp.js`, `mcp-auth.js`,
    `neon-auth.js`, `assets.js`, `audio.js`, `google-tools.js`, `network.js`,
    `evolver.js` (~37 KB), `github-oidc.js`, `command-channel.js`,
    `command-router.js`, `checkpoints.js`, `durable-work-ledger.js`,
    `durable-task-policy.js`, `background-agent.js`, `mission-sequencer.js`,
    `force-delta.js`, `singularity.js`, `sandbox.js`, `recovery.js`,
    `personality.js`, `control-plane.js`, `core.js`, `music-creative.js`
    (só um prompt), subpastas `beats/`, `app-builder/`, `nashverse/`,
    `autonomy/`, `multiverse/`, `universal-gateway/`.
  - `public/` — UI do Worker (outro PWA, diferente do da main):
    `public/App.js` (~198 KB), `public/index.html`, `public/nash-duo.js`,
    `public/neon-auth.js`, `public/sw.js`, `public/beats/`,
    `public/workflows/`, runner Kaggle em Python, etc.
  - `config/generation-models.json` (~30 KB) — catálogo de modelos de
    geração (imagem/vídeo) com estados honestos (`connected_in_nash`,
    `backend_in_progress`, `catalog_only`, `investigate`).
  - `colab/`, `notebooks/` (ComfyUI Colab/Kaggle), `scripts/` (gateways
    ComfyUI em Python/shell/PowerShell), `huggingface/zero-gpu/`,
    `research/`, `docs/` (~30 documentos), `video-spike/`.
  - Testes: `tests/` com ~80 arquivos (incl. `tests/core/` com 21,
    `tests/worker.test.js` ~194 KB, `tests/memory-durable-restart.test.js`)
    + `test/personality.test.js`. `package.json`: `npm test` = `node --test`,
    wrangler como devDependency. Evidência registrada: PR #247 relata
    1122/1122 e PR #250 relata 1156/1156 localmente; check runs do PR #247 no
    head `16591b9b`: Unit tests, Node.js unit tests, Deploy isolated Preview
    e Workers Builds, **todos success**.
  - CI: 7 workflows (`nash-ci.yml`, `nash-tests.yml`, `nash-preview.yml`,
    `nash-evolve.yml`, `nash-neon-auth-preview.yml`,
    `nash-agent-tool-loop.yml`, `nash-runner-diagnostic.yml`), com listas
    explícitas de branches-gatilho (branch nova fora da lista **não roda CI**).
  - `music/` **não existe** neste head; só no PR #248 (acima dele na pilha).

### 1.4 `music/` (PR #248, branch-only)

45 arquivos: `music/rapid-mix-engine/engine/*.py` (10 módulos Python:
`rapid_mix.py` orquestrador CLI, `analyzer_v2.py`, `producer.py`,
`presets.py`, `vocal_design.py`, `qc.py`, `learn.py`, `bundle.py`,
`raw_vocal.py`, `nl_director.py`), relatórios DissHavoc/Mosh/Fase B,
`CHECKSUMS.txt`; áudio fora do repo (`music/.gitignore`). Check runs do PR
#248: Workers Builds success, mas **Unit tests e Node.js unit tests
failure** no head `0371cef4`.

## 2. Ferramentas/integrações: onde estão e estado real

Legenda: **integrado** = ligado no runtime da linhagem; **branch-only** =
existe só em branch/PR não mergeado na main; **stub/parcial** = código sem
binding/config ou explicitamente incompleto. Quase tudo do Worker é, por
definição, branch-only em relação à main.

| Integração | Onde | Estado real |
|---|---|---|
| Cloudflare Worker + Assets | `wrangler.jsonc`, `src/index.js`, `public/` (linhagem) | Integrado na linhagem; preview deployado via CI/Workers Builds (checks success no PR #247). Não existe na main. |
| Workers AI | binding `AI`; `src/index.js` (chat, FLUX `flux-1-schnell`), `src/compute.js` | Integrado (binding declarado). |
| Durable Objects (sqlite) | `NASH_MEMORY`/`NashMemory`, `src/memory.js` | Integrado; fonte operacional de fila/memória/chats. Restart testado em `tests/memory-durable-restart.test.js` (evidência do repo). |
| D1 | — | **Ausente**: nenhum binding/código D1 encontrado no head da linhagem. |
| R2 | `src/assets.js`, `src/core/storage-provider.js` (`createR2StorageProvider`), rotas `/api/assets`, tool `library.*` | Código completo, mas **sem binding `NASH_R2` no `wrangler.jsonc`** → rotas respondem 503 "bucket ainda não conectado". Stub operacional. |
| KV | `src/core/memory-provider.js` (`createKvMemoryProvider`) | Só adaptador/contrato; sem binding KV. |
| Queues | — | Ausente; fila é própria, dentro do DO (`src/memory.js` + alarms). |
| Dynamic Workers (sandbox) | `src/sandbox.js`, tool `code.sandbox` | Depende de binding `LOADER`, ausente no wrangler → bloqueado. |
| Rate limiting | `LOGIN_RATE_LIMITER` no wrangler | Integrado (login). |
| Supabase | `supabase/` (PR #252, sobre a main) | Branch-only, draft; implementado + testes locais, **sem conta/conexão real**; Realtime = `pending` explícito em `adapters.js`. |
| Neon Auth | `src/neon-auth.js`, `public/neon-auth.js` (linhagem) | Integrado na linhagem (proxy + verificação JWT/JWKS), com **identidade do dono hardcoded** no código (e-mail/UUID de usuário e URL do projeto Neon como constantes). Neon como banco Postgres: não há cliente SQL Neon no código lido — só Auth. |
| Auth própria do Worker | `src/index.js` (sessão assinada `nash_session`, TTL 8h, `NASH_SESSION_SECRET` ≥ 32), login/recovery | Integrada, fail-closed; coexiste com Neon Auth (duas vias). |
| GitHub Pages | PWA da main (`updates.json`, docs do PR #249 citam `lordcrono.github.io/Nash/`) | É o canal do PWA 2.0.1; nenhum workflow de Pages no repo (publicação fora dos workflows versionados). |
| GitHub Actions | 7 workflows na linhagem; 2 na main | Integrado; listas de branches-gatilho manuais. `nash-preview.yml` faz deploy de preview Cloudflare em push das branches listadas. |
| Workers Builds (Cloudflare) | check run `Workers Builds: nash` | Ativo fora do repo: success nas branches do Worker, **failure no PR #252** (árvore main sem wrangler). Merge da linhagem na main dispararia build/deploy de produção — risco já conhecido. |
| FFmpeg/áudio (música) | `music/rapid-mix-engine/engine/rapid_mix.py` (subprocess `ffmpeg`, loudnorm/ebur128; numpy/scipy/soundfile/librosa) | Branch-only (PR #248), roda fora do Worker (CLI Python local/Colab); depende de módulos externos não versionados (`nash_studio`, `mix_master` importados). |
| Áudio no Worker | `src/audio.js` (OpenAI Whisper/TTS/Realtime), `src/beats/` (síntese WAV em JS puro, sem FFmpeg) | Integrado como tools; exige `OPENAI_API_KEY` (e R2 p/ transcrição). |
| ComfyUI/imagem | `src/comfyui.js` (submit/history/output/upload, workflows txt2img e LCM img2img), `src/kaggle-runner.js`, `src/comfyui-runner-session.js`, notebooks Colab/Kaggle, `scripts/*gateway*.py`, `public/workflows/` | Integrado como cliente de endpoint externo autorizado (`COMFYUI_BASE_URL` + token); execução real depende de runner Kaggle/Colab manual. Colab explicitamente "sem executor remoto conectado" em `src/compute.js`. |
| Hugging Face ZeroGPU | `src/huggingface-zerogpu.js`, `huggingface/zero-gpu/` | Cliente integrado; depende de Space configurado. |
| MCP | `src/mcp.js` (servidor MCP streamable HTTP, protocolo 2025-06-18, tools de memória), `src/mcp-auth.js` (OAuth), rota `/mcp` | Integrado na linhagem. Há ainda PRs de Colab MCP na pilha (ex.: #118) não no head. |
| Modelos/APIs externas (Worker) | `src/inference.js` `PROVIDER_CONFIG`: OpenAI, Claude, Gemini, DeepSeek, Groq, OpenRouter (chaves via env) | Integrado; disponibilidade = presença da chave. |
| Modelos/APIs externas (PWA main) | `nash-router.js`: Gemini, Groq, OpenRouter, Mistral, Cloudflare AI, NVIDIA, Cohere, SambaNova + locais (Ollama, LM Studio, Jan, llama.cpp, GPT4All, WebLLM) + túneis Colab/Kaggle | Integrado no cliente; chaves em `localStorage` (`nash:key:<provedor>`), chamadas diretas do navegador. |
| Google (Gmail/Drive) | `src/google-tools.js` (OAuth readonly, refresh token cifrado no DO) | Integrado como tools; exige credenciais OAuth. |
| Rede autorizada | `src/network.js` (allowlist de hosts, anti-SSRF), var `NASH_NETWORK_ALLOWED_HOSTS` | Integrado. |
| Memória | DO (`src/memory.js`), `src/core/memory-provider.js` (DO/KV/in-memory), espelho Supabase (`createMemoryMirror`, PR #252), `localStorage` no PWA main | DO é a fonte operacional; Supabase é espelho branch-only; PWA main é isolado (não sincroniza com o DO). |
| Filas/checkpoints | DO jobs+alarms+leases (`src/memory.js`), `src/core/task-scheduler.js`, `src/checkpoints.js` (compactação/redação), `src/durable-work-ledger.js`, `mission.run`/`mission.resume` em `src/tool-runtime.js`, envelope em `src/core/mission-envelope.js` | Integrado na linhagem, com testes. Checkpoints são de resultado de tool/missão, não de workflow externo arbitrário. |
| Evolução/GitHub | `src/evolver.js`, `src/github-oidc.js` (OIDC Actions→Worker), `nash-agent.js` na main (GitHub API do navegador) | Dois mecanismos distintos (Worker e PWA), ambos com guardas; nenhum merge automático sem checks. |
| Catálogo de modelos de geração | `config/generation-models.json` + `docs/GENERATION_MODEL_CATALOG.md` | Catálogo declarativo; maioria `catalog_only`/`investigate` por desenho. |

## 3. Duplicações e sobreposições — o que NÃO recriar

A camada Registry/Adapter/Orchestrator **já existe, mais de uma vez**, na
linhagem do Worker. Criar outra do zero é a duplicação a evitar:

1. **`src/arsenal.js`** — `buildNashArsenal(env, computePlan)`: inventário de
   **33 capacidades** numeradas (01–33) com estado derivado de env/bindings;
   exposto em `GET /api/arsenal` e no painel (`public/App.js`, "Habilidades").
   Teste: `tests/arsenal.test.js`. Origem: PR #44 `feat/nash-33-capability-arsenal`.
2. **`src/tool-registry.js`** — `buildToolRegistry(env)`: catálogo executável
   de ~34 tools (`chat.reply`, `mission.run`, `library.*`, `google.*`,
   `comfyui.*`, `audio.*`, `video.*`, `network.fetch`, `code.sandbox`…) com
   `availability` (`available`/`configured_unverified`/`blocked`), endpoint,
   executor, input/output e `dispatch: connected|not_connected`. Exposto em
   `GET /api/tools`; execução em `POST /api/tools/execute` via
   `src/tool-runtime.js` (`dispatchTool`, validação, checkpoints, resume).
3. **`src/core/tool-registry.js`** — **segundo** Tool Registry (contrato
   `nash-tool-registry` v1): `createStaticToolRegistry` semeado de
   `buildToolRegistry`, com `register/get/list/isAvailable/isDispatchable/
   counts`. O cabeçalho diz explicitamente que adapta o catálogo existente
   "instead of duplicating it". É um slot do container CORE.
4. **`src/capability-catalog.js`** — catálogo oficial v4 de **89 capacidades-
   alvo** (+ Singularity como função-mãe), com evidências por capacidade,
   `getNashCapabilityCatalog()`, `buildNashCapabilityPrompt()`; exposto em
   `GET /api/catalog` e `/api/capabilities`, consumido pelo painel e pelo
   prompt. Origem: PRs #47/#96/#115/#147 da pilha.
5. **`config/generation-models.json`** — terceiro catálogo (modelos de
   geração), declarativo.
6. **Orchestrators já existentes** (quatro, com papéis distintos):
   `src/agent-orchestrator.js` (`runAgentToolLoop`, allowlists por persona,
   máx. 3 passos — loop de tool-calling no chat); `src/tool-runtime.js`
   (`mission.run` multi-etapas com checkpoint/resume);
   `src/core/autonomy.js` (`createCoreMissionRunner`: envelope, dependências,
   paralelismo limitado, retry classificado, evidência obrigatória);
   `src/mission-sequencer.js` + `src/core/router.js` (roteador free-first
   modelo/tool/agente/executor, com consentimento p/ pago) +
   `src/command-channel.js` (missões externas com allowlist/confirmação).
   Na main, `nash-mission.js` é um quinto orquestrador, no cliente.
7. **Adapters/providers já existentes**: container CORE
   (`src/core/index.js`, 10 slots substituíveis validados por contrato:
   agentAdapter, modelProvider, toolRegistry, memoryProvider,
   storageProvider, executionRuntime, taskScheduler, permissionManager,
   observability, resourceManager) com implementações em `src/core/*-provider.js`,
   `agent-adapter.js`, `resource-manager.js` (sobre `src/compute.js`);
   `src/multiverse/adapter.js` (inventário de ambiente Linux/Windows/Android);
   e, no PR #252, `supabase/src/provider-abstraction.js` (contrato
   `nash-data-provider`: insert/select/update/remove/heartbeat;
   implementações memory e Supabase; Neon/SQLite/Cloudflare citados por
   papel, **sem implementação**), `supabase/src/adapters.js`
   (Auth/Storage/MemoryMirror/Realtime-pending) e
   `supabase/src/backend-client.js` (cliente PostgREST secret-only com
   allowlist de tabelas).
8. **Resource managers**: `src/core/resource-manager.js` (compute/executores,
   sobre `probeComputePlan`) e `supabase/src/free-resource-manager.js`
   (cotas Free do Supabase, alerta 70%, corte 90%). Papéis diferentes; um
   terceiro "gerenciador de recursos" genérico colidiria com ambos.
9. **Discovery**: não há módulo de discovery de ferramentas. O único
   discovery real é `discoverGeminiModel` em `nash-router.js` (main; lista
   modelos da chave, cache 7 dias) e os probes de saúde de
   `src/compute.js` (`probeComputePlan`, health check ComfyUI) e os
   `availability` derivados de env nos registries. Discovery novo deve
   **alimentar** esses estados, não criar um inventário paralelo.
10. **Painel**: `public/App.js` já mostra capacidades/arsenal/memória a partir
    de `/api/capabilities` e `/api/arsenal`. Painel novo = evolução dessas
    telas/rotas, não outra UI.
11. **Nomes já ocupados**: `arsenal`, `tool-registry` (×2), `capability-
    catalog`, `registry` (também `src/nashverse/registry.js` e
    `music/rapid-mix-engine/learning/registry.jsonl`), `adapter`
    (multiverse, agent, supabase), `orchestrator` (agent-orchestrator).
    Qualquer arquivo novo com esses nomes em outra pasta vira a terceira
    cópia.

## 4. Incompatibilidades e riscos para a camada modular

1. **Base indefinida é o risco nº 1.** ARSENAL sobre a `main` não enxerga
   Worker/DO/registries (não existem lá); sobre a linhagem, não enxerga o PWA
   2.0.1 nem o `supabase/` do PR #252. Sem decidir a base (e o destino da
   pilha de 167 PRs), qualquer módulo novo nasce órfão ou duplicado.
2. **PWA estático sem backend (main)**: chaves de API e token do GitHub em
   `localStorage`, chamadas diretas a provedores, missões/memória só locais.
   Registry/Orchestrator no cliente não pode guardar segredo nem ser fonte de
   verdade; no máximo consome uma API autenticada do Worker.
3. **Dois PWAs e duas auths**: `index.html/App.js` da main vs
   `public/index.html/public/App.js` da linhagem; auth própria do Worker +
   Neon Auth com identidade hardcoded. Unificar painel sem unificar auth
   quebra sessão.
4. **CI/deploy que dispara sozinho**: `nash-preview.yml` faz deploy de
   preview em push das branches listadas; Workers Builds builda branches e
   falhou no PR #252; merge da linhagem na main tende a disparar deploy de
   produção do Worker (a árvore passaria a ter `wrangler.jsonc`). Branch nova
   fora das listas de gatilho não roda CI — falso verde por ausência.
5. **Segredos**: modelo correto já existe (env/secrets do Worker, secret key
   do Supabase só backend, publishable no cliente). Risco é regredir:
   importar `supabase/src/backend-client.js` ou `provider-abstraction.js`
   (server-side) em código de cliente, ou expor `configured_unverified` como
   "disponível" no painel.
6. **Bindings ausentes ≠ código ausente**: R2/KV/LOADER/D1 não estão no
   `wrangler.jsonc`; tools dependentes ficam `blocked`/503. Registry novo
   precisa preservar a semântica honesta atual
   (`available` ≠ `configured_unverified` ≠ `blocked`).
7. **Monólitos**: `src/index.js` (214 KB), `src/memory.js` (139 KB),
   `public/App.js` (198 KB), `tests/worker.test.js` (194 KB). Adicionar
   rotas/módulos exige tocar o monólito; sem fatiar, conflito de merge com a
   pilha é provável.
8. **Testes**: linhagem tem suíte grande (evidência 1156/1156 no PR #250),
   mas a **main não tem teste nenhum** e o PR #252 só testa `supabase/`
   isolado; PR #248 está com testes falhando no head. Módulo novo na main
   nasce sem rede de segurança.
9. **Estados inflados nos catálogos**: 33 (arsenal) vs 89 (capability
   catalog) vs ~34 tools executáveis vs modelos `catalog_only`. Sem uma
   fonte única de verdade por entidade (o PR #252 já define isso para dados),
   o painel mostra números que não batem.
10. **FFmpeg/música fora do runtime**: Rapid Mix é Python CLI com dependências
    externas não versionadas; não roda em Worker. Como "tool" do arsenal, só
    via executor externo (Colab/Kaggle/local) com checkpoint — nunca como
    chamada síncrona do Worker.

## 5. Plano por módulos (reaproveitando o existente)

Pré-condição (decisão do dono, fora deste plano): escolher a base. A
recomendação técnica é construir **na linhagem do Worker** (onde registry,
orchestrator, DO e painel já vivem), em branch nova a partir do head
`16591b9b`, e tratar `main`/PWA e PR #252 como consumidores/fornecedores —
não como base. Nada abaixo colide com o PR #252: `supabase/` fica intocado;
a integração é por contrato, quando ele mergear.

| Módulo | Reaproveita | Novo (mínimo) | Onde vive |
|---|---|---|---|
| Registry | `src/tool-registry.js` (catálogo) + `src/core/tool-registry.js` (contrato) + `src/arsenal.js` (33) + `src/capability-catalog.js` (89) | Unificar a **leitura**: um facade que cruza tool↔capacidade↔arsenal por id e expõe estado único; nenhum catálogo novo | `src/core/arsenal-registry.js` (facade) + rota existente `/api/tools` estendida; testes em `tests/core/` |
| Discovery | `probeComputePlan` (`src/compute.js`), health ComfyUI/Kaggle/HF, `discoverGeminiModel` (main, como referência), `availability` por env | Probes periódicos que **atualizam** `availability`/`configured_unverified`→`available` com evidência e timestamp no DO; descoberta de modelos por provedor no Worker (espelho do Gemini) | `src/core/discovery.js` + persistência via `memoryProvider`; sem inventário próprio |
| Adapter | Container CORE (10 slots), `*-provider.js`, `agent-adapter.js`, `multiverse/adapter.js`; PR #252: `provider-abstraction.js`/`adapters.js`/`backend-client.js` | Registrar Supabase como provider dos slots `memoryProvider`/`storageProvider` **quando o PR #252 mergear**, atrás do contrato existente; adaptadores novos só para executor externo (FFmpeg/Rapid Mix via fila) | `src/core/adapters/` (novos) sem tocar `supabase/`; contrato em `src/core/contracts.js` |
| Orchestrator | `core/autonomy.js` (missões), `tool-runtime.js` (`mission.run`/resume), `agent-orchestrator.js` (chat), `core/router.js` (free-first), `command-channel.js` (externo) | Só a **cola**: toda execução passa pelo registry facade (tool existe? disponível? permissão? custo?) antes do dispatch; nenhum orquestrador novo | `src/core/index.js` (wiring) + guard em `src/tool-runtime.js` |
| Memória | DO `NashMemory` (autoridade), `core/memory-provider.js`, checkpoints/ledger existentes; espelho Supabase do PR #252 | Registro de evidências de discovery/execução no ledger existente; memória do PWA main continua local até haver sync autenticado | `src/memory.js`/`src/core/memory-provider.js` (sem novo store) |
| Painel | `public/App.js` + `/api/arsenal`, `/api/capabilities`, `/api/tools`, `/api/compute/plan` | Tela única "Arsenal" consumindo o facade (estado honesto, sem número inflado); PWA da main, se for o cliente final, consome a mesma API autenticada em vez de catálogo local | `public/` (linhagem); nada novo na raiz da main |
| Recursos/cotas | `core/resource-manager.js` (compute) + `supabase/free-resource-manager.js` (cotas, pós-merge) | Router consulta ambos antes de despachar (custo/quota), sem terceiro manager | `src/core/router.js` |

Ordem sugerida: (1) facade do registry + testes; (2) guard do orchestrator
sobre o facade; (3) discovery com evidência no DO; (4) painel sobre o
facade; (5) adaptador Supabase pós-merge do #252; (6) executor externo de
música/FFmpeg como tool enfileirada. Cada passo em PR pequeno sobre a
linhagem, com a branch incluída nas listas de gatilho de CI — ou, melhor,
corrigindo os gatilhos para cobrir a branch de integração.

## 6. Referências verificadas

- `main` @ `b2ff878fee38` (PR #249 mergeado; PWA 2.0.1).
- `feat/supabase-free-first` @ `a1931e314fec` (PR #252, draft aberto, base
  `main`; check `Workers Builds: nash` failure).
- `fix/flaky-date-test-daily-cap` @ `16591b9bd128` (merge do PR #250; PR #247
  aberto sobre ela; checks de teste/preview/build success).
- `feat/music-validated-versioning` @ `0371cef423cd` (PR #248 aberto; testes
  failure no head).
- `integration/nash90s-singularity-consolidation-v1` @ `9121b885c917`
  (2026-12-04, superada).
- 167 PRs abertos na data da auditoria, majoritariamente draft e empilhados.
