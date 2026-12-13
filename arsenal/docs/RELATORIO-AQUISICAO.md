# Relatório — Operação Aquisição Total (2026-12-13, etapa simultânea ao Resgate)

## Verdade em uma linha
Catálogo expandido de 43 para **785 candidatos** nas 30 categorias, com
top 100 priorizado e top 30 validado documentalmente — mas **aquisição real
continua pequena**: ACTIVE 3, VALIDATED 3,
IMPLEMENTED 3. Descoberta ≠ aquisição; nada foi integrado
ao runtime/PWA nesta etapa (coordenação com a Operação Resgate, P0 no núcleo).

## Contagens reais por status
| Status | Qtd | Significado |
|---|---:|---|
| ACTIVE | 3 | FFmpeg, Cloudflare, GitHub (integração + teste) |
| VALIDATED | 3 | FFprobe, FFmpeg Loudnorm (medição), SQLite — adaptadores locais testados, sem wiring |
| IMPLEMENTED | 3 | Supabase, ComfyUI, Google Colab (código/fluxo, validação ao vivo pendente) |
| APPROVED | 0 | — |
| AUDITED | 77 | verificadas em fonte oficial (limites/licença/cartão em 2026-12-13) |
| DISCOVERED | 595 | candidatas com fonte; limites/licença NÃO verificados; nunca alegam rota gratuita |
| BLOCKED | 104 | sem rota gratuita viável / cartão / comercial / sem host gratuito |

Metas: 500 candidatos **atingida** (785); top 100 selecionado; top 30
validação documental feita (`docs/VALIDACAO-TOP30.md`) — **nenhuma das 30
foi integrada ou validada ao vivo** nesta etapa.

## Gratuitas vs dependência paga
- `free_route=true` verificado: 86 ferramentas.
- Exigem cartão (verificado): 35.
- BLOCKED (sem rota gratuita viável): 104.
- Open source ≠ host gratuito: ex. Open WebUI foi rebaixado a BLOCKED
  (sem host permanente gratuito para dono só-iPhone); Meilisearch sem cloud
  gratuita permanente; Temporal Cloud exige cartão.

## Priorização (top 100 / fila 650)
Critério reproduzível em `registry/prioritization.js` → `priorities.json`:
evidência 25 + custo zero real 25 + compatibilidade 20 + segurança/licença
15 + valor Nash/Studio 15. Gates excluem trial-only, pesos não-comerciais e
não-ferramentas (formatos/métodos). Teto de 8 por categoria no top 100.

## Top 30 para validação profunda (documental)
| # | Ferramenta | Score | Categoria |
|---:|---|---:|---|
| 1 | Pydantic AI | 86 | agentes autônomos/multiagentes |
| 2 | smolagents | 86 | agentes autônomos/multiagentes |
| 3 | Crawl4AI | 84 | pesquisa/navegação web |
| 4 | DuckDB | 83 | bancos SQL/NoSQL |
| 5 | librosa | 83 | produção musical/processamento de áudio |
| 6 | vLLM | 83 | inferência local |
| 7 | browser-use | 82 | automação de navegadores |
| 8 | Haystack | 82 | agentes autônomos/multiagentes |
| 9 | Wan 2.2 | 82 | geração de vídeos |
| 10 | FramePack | 81 | geração de vídeos |
| 11 | OpenTelemetry | 81 | monitoramento/observabilidade |
| 12 | ACE-Step | 80 | produção musical/processamento de áudio |
| 13 | Demucs (HTDemucs v4) | 80 | separação de stems |
| 14 | MarkItDown | 80 | processamento de documentos |
| 15 | Mem0 | 80 | memória de curto/longo prazo |
| 16 | CrewAI | 79 | agentes autônomos/multiagentes |
| 17 | Firecrawl | 79 | pesquisa/navegação web |
| 18 | FLUX.1 | 79 | geração de imagens |
| 19 | LlamaIndex | 79 | agentes autônomos/multiagentes |
| 20 | Ollama | 79 | modelos de linguagem |
| 21 | Mel-Band RoFormer / BS-RoFormer | 78 | separação de stems |
| 22 | Qwen2.5-VL | 78 | edição/processamento de imagens |
| 23 | SAM 2 | 78 | edição/processamento de imagens |
| 24 | Cloudflare Agents SDK | 77 | agentes autônomos/multiagentes |
| 25 | LanceDB | 77 | memória de curto/longo prazo |
| 26 | LangGraph | 77 | agentes autônomos/multiagentes |
| 27 | Semgrep | 77 | segurança/auditoria |
| 28 | Basic Pitch (Spotify) | 76 | transcrição automática |
| 29 | Dify | 76 | orquestração de workflows |
| 30 | faster-whisper | 76 | transcrição automática |

## Entregas de código nesta etapa
- Universal Capability Engine (`capability/`): possui/incompleta/adquirível
  por capacidade e lacunas exatas nas 30 categorias, com cobertura.
- Agentes especializados (`agents/`): 10 papéis, categorias oficiais,
  escopo mínimo, verificação cruzada obrigatória, contexto autorizado.
  Esqueleto verificável — não é ecossistema autônomo em produção.
- Adaptadores locais reais (`adapter/local-tools.js`): FFprobe, loudnorm
  (só medição, original preservado), SQLite parametrizado — VALIDATED.
- Composition root isolado (`index.js`), sem wiring no runtime.
- Painel atualizado: 785 ferramentas, filtros status/categoria/grátis/OSS,
  stats, top 30, botões sem backend marcados pendentes.
- Correções de revisão independente (P0): promoção exige evidência nova;
  Orchestrator só executa VALIDATED/ACTIVE gratuitos sem cartão; REST
  anti-SSRF; processo local só por template; SQLite só verbos permitidos;
  Discovery com tipos estritos e demove quem virou pago; Registry sem
  referência mutável; Supabase select só publishable (RLS).

## Testes
`npm test`: **38/38 PASS** (~1,5s) — inclui testes adversariais de segurança
(`tests/security.test.js`) e missão completa agente de áudio com catálogo
real. FAIL: nenhum. NOT RUN: validação ao vivo das top 30, Supabase ao vivo
(sem secret key), painel em iPhone real, wiring no app (bloqueado pelo
Resgate/decisão de tronco).

## Categorias (30/30 cobertas)
| Categoria | Candidatos |
|---|---:|
| produção musical/processamento de áudio | 77 |
| modelos de linguagem | 68 |
| edição/processamento de imagens | 49 |
| geração de vídeos | 47 |
| geração de imagens | 46 |
| bancos SQL/NoSQL | 41 |
| agentes autônomos/multiagentes | 34 |
| inferência local | 34 |
| infraestrutura/hospedagem | 32 |
| reconhecimento/síntese de voz | 27 |
| monitoramento/observabilidade | 24 |
| automação de tarefas | 24 |
| APIs/integrações universais | 24 |
| autenticação e autorização | 23 |
| RAG e busca semântica | 23 |
| Git/gestão de projetos | 21 |
| segurança/auditoria | 20 |
| transcrição automática | 18 |
| interfaces multimodais | 18 |
| armazenamento de arquivos | 17 |
| análise de dados | 16 |
| orquestração de workflows | 15 |
| memória de curto/longo prazo | 14 |
| programação autônoma | 14 |
| processamento de documentos | 14 |
| separação de stems | 11 |
| comunicação entre agentes | 10 |
| mixagem/masterização assistidas | 10 |
| pesquisa/navegação web | 9 |
| automação de navegadores | 5 |

## Bloqueios exatos
1. Wiring no produto: espera núcleo do app funcionar (Resgate) + decisão de
   tronco (main vs linhagem do Worker) + aprovação de merge/deploy.
2. Supabase ao vivo: dono inserir secret key como secret (PR #252).
3. DISCOVERED (595): maioria sem auditoria; promover exige fonte
   oficial por ferramenta — trabalho contínuo, não feito em massa.
4. Host gratuito permanente é o gargalo real para self-hosted (iPhone-only).

## Próxima missão sugerida
Validar ao vivo, uma a uma e sem custo, as primeiras do top 30 que rodam em
Colab/Actions/Workers Free (ex.: MarkItDown, DuckDB, librosa, faster-whisper,
Demucs) com adaptador + teste, promovendo AUDITED → IMPLEMENTED → VALIDATED
só com evidência; em paralelo, auditar DISCOVERED por categoria prioritária
(áudio/Studio primeiro).
