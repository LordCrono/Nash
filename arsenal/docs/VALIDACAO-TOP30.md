# Validação técnica profunda — Top 30 (2026-12-13)

Seleção reproduzível por `registry/prioritization.js` (evidência 25 + custo zero 25 + compatibilidade 20 + segurança/licença 15 + valor Nash/Studio 15), apenas AUDITED/APPROVED elegíveis (gates: sem trial-only, sem pesos só não-comerciais, sem não-ferramentas). Validação documental em fonte oficial registrada no catálogo; **nenhuma destas 30 foi integrada/validada ao vivo nesta etapa** — integração exige adaptador + teste, e wiring no runtime aguarda o Resgate Total.

## 1. Pydantic AI — score 86 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Framework Python type-safe da equipe Pydantic: agentes com saída estruturada validada, ferramentas tipadas, MCP e multiagente/grafos.
- **Licença:** MIT
- **Limites gratuitos:** sem limite de licença; Logfire (observabilidade) é produto separado e opcional
- **Custo real / cartão:** R$ 0 no framework; modelo/computação à parte via rotas gratuitas · cartão: False (framework open source, sem conta nem cartão)
- **Self-hosting/recursos:** pip install pydantic-ai; processo Python leve; Actions/Colab sob demanda, sem host permanente
- **Compatibilidade:** biblioteca Python leve (CPU/RAM modestos, sem GPU); rodaria sob demanda em GitHub Actions/Colab/Kaggle, sem processo permanente gratuito
- **Dependências:** Python 3.10–3.14, provedor de LLM
- **Riscos:** ferramentas do agente com acesso amplo; chaves de LLM; validação de saída reduz mas não elimina injeção
- **Alternativas:** smolagents, Instructor, AG2
- **Fontes:** docs https://pydantic.dev/docs/ai/overview/ · pricing https://github.com/pydantic/pydantic-ai · verificado em 2026-12-13

## 2. smolagents — score 86 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Biblioteca Python mínima da Hugging Face para agentes que escrevem ações como código Python (CodeAgent) e chamam ferramentas.
- **Licença:** Apache-2.0
- **Limites gratuitos:** sem limite de licença; limites são do provedor de modelo e da computação usada
- **Custo real / cartão:** R$ 0 na biblioteca; modelo via provedor gratuito e computação Actions/Colab · cartão: False (biblioteca open source, sem conta nem cartão)
- **Self-hosting/recursos:** pip install smolagents; processo Python leve (CPU/RAM modestos sem modelo local); Actions/Colab sob demanda
- **Compatibilidade:** biblioteca Python leve (CPU/RAM modestos, sem GPU); rodaria sob demanda em GitHub Actions/Colab/Kaggle, sem processo permanente gratuito
- **Dependências:** Python, provedor de LLM ou modelo local
- **Riscos:** agente executa código: nunca rodar sem sandbox/isolamento; injeção de prompt pode virar execução arbitrária
- **Alternativas:** Pydantic AI, AG2, CrewAI
- **Fontes:** docs https://huggingface.co/docs/smolagents · pricing https://github.com/huggingface/smolagents · verificado em 2026-12-13

## 3. Crawl4AI — score 84 · AUDITED · pesquisa/navegação web

- **Finalidade:** Crawler open-source que gera Markdown limpo p/ LLM/RAG
- **Licença:** Apache-2.0 com cláusula de atribuição
- **Limites gratuitos:** OSS ilimitado onde rodar; cloud 1.000 créditos/mês free sem cartão segundo README; v0.9.6 (2026-11-20)
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** Python/Docker + Chromium; docs indicam ~4GB RAM p/ servidor
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** atribuição obrigatória; SSRF se servidor exposto; RAM alta
- **Alternativas:** Firecrawl, Crawlee, Scrapy
- **Fontes:** docs https://docs.crawl4ai.com/ · pricing https://raw.githubusercontent.com/unclecode/crawl4ai/main/README.md · verificado em 2026-12-13

## 4. DuckDB — score 83 · AUDITED · bancos SQL/NoSQL

- **Finalidade:** Banco analítico embutido (OLAP) em processo, lê Parquet/CSV/JSON.
- **Licença:** MIT (sem edição enterprise, FAQ oficial)
- **Limites gratuitos:** Limites do processo/host (RAM/disco do Colab/Actions/navegador); sem servidor nem multiusuário concorrente de escrita
- **Custo real / cartão:** R$ 0 · cartão: False (Sem conta nem cartão)
- **Self-hosting/recursos:** Em processo: CPU/RAM do host efêmero; arquivo .duckdb precisa persistir fora (storage gratuito) entre sessões
- **Compatibilidade:** Analytics/exportações e consultas sobre Parquet/CSV do Nash em jobs efêmeros gratuitos; não é banco transacional do app
- **Dependências:** runtime Python/JS/WASM
- **Riscos:** Arquivo local sem controle de acesso próprio; proteger onde o arquivo de dados fica
- **Alternativas:** ClickHouse, Pandas, Polars, SQLite
- **Fontes:** docs https://duckdb.org/faq · pricing https://duckdb.org/faq · verificado em 2026-12-13

## 5. librosa — score 83 · AUDITED · produção musical/processamento de áudio

- **Finalidade:** MIR Python: BPM/beat, chroma/tonalidade, MFCC, pitch pYIN, HPSS.
- **Licença:** ISC
- **Limites gratuitos:** BPM médio pode errar half/double-time trap; sem downbeat nativo
- **Custo real / cartão:** R$ 0 · cartão: False (Sem cartão)
- **Self-hosting/recursos:** Sim CPU Colab/Actions/navegador via Pyodide (não verificado)
- **Compatibilidade:** Preservar original intacto; trabalhar em cópia, transformação reversível e comparável (A/B), sem alterar timbres/samples/arranjo/identidade sonora sem aprovação.
- **Dependências:** Python, NumPy/SciPy, soundfile/FFmpeg
- **Riscos:** Análise não altera áudio; validar BPM/tonalidade com ouvido/segunda ferramenta
- **Alternativas:** Essentia, aubio, Madmom
- **Fontes:** docs https://librosa.org/doc/latest/index.html · pricing https://github.com/librosa/librosa · verificado em 2026-12-13

## 6. vLLM — score 83 · AUDITED · inferência local

- **Finalidade:** Motor de serving LLM de alto throughput (PagedAttention) com servidor compatível OpenAI
- **Licença:** Apache-2.0
- **Limites gratuitos:** VRAM: pesos+KV cache; 7-8B BF16 ~14-17GB, 4-bit ~5-6GB; GPU NVIDIA compute capability >=7.5 (T4 serve p/ modelos pequenos/quantizados); Linux
- **Custo real / cartão:** R$ 0 em Colab/Kaggle; GPU contínua paga · cartão: False (sem cartão (open source))
- **Self-hosting/recursos:** Sim: Linux+GPU (CUDA/ROCm/XPU/CPU); RAM >=16GB recomendado, disco p/ pesos (ex. 8B BF16 ~16GB)
- **Compatibilidade:** Colab/Kaggle sob demanda; não roda em Workers Free nem iPhone
- **Dependências:** não registradas
- **Riscos:** Servidor exposto sem --api-key fica aberto; pesos de terceiros exigem revisão
- **Alternativas:** llama.cpp, SGLang, TGI
- **Fontes:** docs https://docs.vllm.ai/ · pricing https://docs.vllm.ai/ · verificado em 2026-12-13
- **Validação independente:** Validação independente: sem mínimo oficial de RAM; GPU NVIDIA CC>=7.5; rota gratuita é GPU efêmera Colab/Kaggle sem garantia de quota.

## 7. browser-use — score 82 · AUDITED · automação de navegadores

- **Finalidade:** Agente open-source que opera browser real via CDP com LLM
- **Licença:** MIT
- **Limites gratuitos:** Biblioteca gratuita; cloud cobra por browser-hora (README cita US$0,06/browser-hora) e LLM à parte; sem free cloud confirmado
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** Python 3.11+ e Chrome; pin de versão exata recomendado pelo projeto
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** execução de código gerado; prompt injection em páginas; APIs mudam rápido
- **Alternativas:** Stagehand, Skyvern, Playwright (já catalogado)
- **Fontes:** docs https://github.com/browser-use/browser-use · pricing https://github.com/browser-use/browser-use · verificado em 2026-12-13

## 8. Haystack — score 82 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Framework Python da deepset para pipelines modulares de RAG, busca semântica e agentes com componentes tipados.
- **Licença:** Apache-2.0 (framework); plataforma Enterprise proprietária
- **Limites gratuitos:** Studio $0: 1 workspace, 1 usuário, 100 pipeline-hours, 50 arquivos (máx. 10MB cada), 2 pipelines de desenvolvimento; framework OSS sem limite
- **Custo real / cartão:** R$ 0 no framework/Studio dentro dos limites; LLM e computação própria à parte · cartão: None (não verificado se Studio exige cartão; framework não exige conta/cartão)
- **Self-hosting/recursos:** pip install haystack-ai; processo Python leve a moderado conforme componentes/embeddings (CPU; GPU só se modelo local); Actions/Colab sob demanda
- **Compatibilidade:** biblioteca Python leve (CPU/RAM modestos, sem GPU); rodaria sob demanda em GitHub Actions/Colab/Kaggle, sem processo permanente gratuito Studio hospedado gratuito para protótipo.
- **Dependências:** Python >=3.11, provedor de LLM, vector store opcional
- **Riscos:** injeção via documentos recuperados (RAG); chaves de LLM; dados enviados ao Studio hospedado
- **Alternativas:** LlamaIndex, LangChain
- **Fontes:** docs https://docs.haystack.deepset.ai/ · pricing https://www.deepset.ai/pricing · verificado em 2026-12-13
- **Validação independente:** Validação independente: Studio 100 pipeline-hours, 50 arquivos, cloud deployment limitado a 100 créditos de uptime; cartão NÃO confirmado oficialmente.

## 9. Wan 2.2 — score 82 · AUDITED · geração de vídeos

- **Finalidade:** Modelo aberto Alibaba TI2V-5B e A14B MoE, 720p
- **Licença:** Apache-2.0 código e pesos
- **Limites gratuitos:** TI2V-5B: script oficial >=24GB VRAM, ComfyUI offload cabe em 8GB; A14B >=80GB inviável T4
- **Custo real / cartão:** R$ 0 na rota gratuita indicada · cartão: False (self-host em Colab/Kaggle free sem cartão; não ativar billing)
- **Self-hosting/recursos:** self-host Colab/Kaggle via ComfyUI
- **Compatibilidade:** TI2V-5B: script oficial >=24GB VRAM, ComfyUI offload cabe em 8GB; A14B >=80GB inviável T4 | dono só iPhone: execução via Colab/Kaggle/navegador, sem PC local
- **Dependências:** não registradas
- **Riscos:** código/pesos de terceiros: auditar antes de executar; não enviar fotos privadas a serviços hospedados sem decisão do dono; checar licença de pesos separada do código
- **Alternativas:** LTX-Video, FramePack, CogVideoX
- **Fontes:** docs https://github.com/Wan-Video/Wan2.2 · pricing https://github.com/Wan-Video/Wan2.2 · verificado em 2026-12-13

## 10. FramePack — score 81 · AUDITED · geração de vídeos

- **Finalidade:** Image-to-video longo (13B Hunyuan) com VRAM mínima baixa
- **Licença:** Apache-2.0 código; pesos/encoders Hunyuan com licença Tencent
- **Limites gratuitos:** mínimo oficial 6GB VRAM; download >30GB; viável T4
- **Custo real / cartão:** R$ 0 na rota gratuita indicada · cartão: False (self-host em Colab/Kaggle free sem cartão; não ativar billing)
- **Self-hosting/recursos:** self-host Colab/Kaggle
- **Compatibilidade:** mínimo oficial 6GB VRAM; download >30GB; viável T4 | dono só iPhone: execução via Colab/Kaggle/navegador, sem PC local
- **Dependências:** não registradas
- **Riscos:** código/pesos de terceiros: auditar antes de executar; não enviar fotos privadas a serviços hospedados sem decisão do dono; checar licença de pesos separada do código
- **Alternativas:** Wan 2.2, AnimateDiff
- **Fontes:** docs https://github.com/lllyasviel/FramePack · pricing https://github.com/lllyasviel/FramePack · verificado em 2026-12-13

## 11. OpenTelemetry — score 81 · AUDITED · monitoramento/observabilidade

- **Finalidade:** Padrão CNCF de telemetria: APIs/SDKs, Collector e OTLP (traces/metrics/logs)
- **Licença:** Apache-2.0
- **Limites gratuitos:** Sem limites de licença/uso; custo é do backend de armazenamento e do host do Collector, se houver
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** SDKs embutidos (leve) ou Collector binário/container (portas 4317/4318)
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** telemetria pode vazar dados sensíveis em atributos; volume/custo do backend; Collector 0.x muda config
- **Alternativas:** Grafana Cloud (já catalogado), Sentry (já catalogado), SigNoz
- **Fontes:** docs https://opentelemetry.io/docs/ · pricing https://github.com/open-telemetry/opentelemetry-collector · verificado em 2026-12-13

## 12. ACE-Step — score 80 · AUDITED · produção musical/processamento de áudio

- **Finalidade:** Modelo fundacional texto/letra→música até ~4min.
- **Licença:** Apache-2.0 código e pesos v1 3.5B (model card apache-2.0)
- **Limites gratuitos:** Qualidade PT-BR/trap a validar; geração não substitui beat original do dono
- **Custo real / cartão:** R$ 0 em Colab/Kaggle free (cota) · cartão: False (Sem cartão self-hosted)
- **Self-hosting/recursos:** Sim Colab/Kaggle T4: máx ~8GB VRAM com cpu_offload/torch_compile/overlapped_decode; pesos ~8.3GB
- **Compatibilidade:** Preservar original intacto; trabalhar em cópia, transformação reversível e comparável (A/B), sem alterar timbres/samples/arranjo/identidade sonora sem aprovação.
- **Dependências:** Python, PyTorch, GPU
- **Riscos:** Originalidade/direitos de estilo; usar como ideia/sample próprio com registro de prompt/seed
- **Alternativas:** Stable Audio Open, MusicGen (NC), DiffRhythm
- **Fontes:** docs https://github.com/ACE-Music/ACE-Step · pricing https://github.com/ACE-Music/ACE-Step · verificado em 2026-12-13

## 13. Demucs (HTDemucs v4) — score 80 · AUDITED · separação de stems

- **Finalidade:** Separação musical drums/bass/vocals/other (e 6 stems experimental).
- **Licença:** Código MIT; ATENÇÃO pesos: licença não clara/CC-BY-NC provável (MusDB + dados Meta) — verificar antes de lançamento comercial
- **Limites gratuitos:** Sem limite de uso self-hosted; repo original sem manutenção ativa, fork adefossez/demucs
- **Custo real / cartão:** R$ 0 self-hosted · cartão: False (Sem cartão self-hosted)
- **Self-hosting/recursos:** Sim: Colab/Kaggle T4 ou CPU lenta; GPU recomendada, VRAM modesta (não oficial exata)
- **Compatibilidade:** Preservar original intacto; trabalhar em cópia, transformação reversível e comparável (A/B), sem alterar timbres/samples/arranjo/identidade sonora sem aprovação.
- **Dependências:** Python, PyTorch, FFmpeg
- **Riscos:** Pesos com licença incerta; artefatos/bleeding; nunca substituir original
- **Alternativas:** Mel-Band RoFormer, Spleeter, UVR
- **Fontes:** docs https://github.com/facebookresearch/demucs · pricing https://github.com/adefossez/demucs · verificado em 2026-12-13

## 14. MarkItDown — score 80 · AUDITED · processamento de documentos

- **Finalidade:** Converte PDF/Office/HTML/áudio/imagem p/ Markdown (Microsoft, MIT)
- **Licença:** MIT
- **Limites gratuitos:** Sem limites; Python 3.10-3.14; extras Azure/OCR-LLM pagos opcionais
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** Python 3.10-3.14, leve
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** I/O com privilégios do processo: sanitizar entradas (SSRF/path traversal); sem OCR embutido p/ scan
- **Alternativas:** Docling, PyMuPDF, Unstructured
- **Fontes:** docs https://github.com/microsoft/markitdown · pricing https://github.com/microsoft/markitdown · verificado em 2026-12-13

## 15. Mem0 — score 80 · AUDITED · memória de curto/longo prazo

- **Finalidade:** Camada de memória para agentes IA (extração/retrieval), OSS Apache-2.0 e plataforma hospedada.
- **Licença:** OSS Apache-2.0; plataforma é serviço comercial
- **Limites gratuitos:** Free: primeiros 30 dias 10.000 adds + 1.000 retrievals/mês com modelos da Mem0; com chave LLM própria 50.000 adds + 10.000 retrievals/mês; usuários finais ilimitados; acima disso uso cobrado/Custom
- **Custo real / cartão:** R$ 0 dentro do Free se a chave LLM for de tier gratuito; risco de cobrança se ultrapassar limites com billing ativo · cartão: False (Free sem cartão conforme pricing oficial; NÃO ativar cobrança por uso acima do limite)
- **Self-hosting/recursos:** OSS: biblioteca/servidor + vetor + LLM; em Colab/Actions é efêmero e exige persistência externa
- **Compatibilidade:** Memória curto/longo prazo do Nash via API a partir de Workers; validar privacidade antes de qualquer dado real
- **Dependências:** LLM para extração, embeddings, banco vetorial (no OSS)
- **Riscos:** Memórias pessoais saem para a plataforma e para o provedor LLM; revisar retenção/treinamento e escopo por usuário antes de enviar dados reais
- **Alternativas:** Zep, Letta, Cognee
- **Fontes:** docs https://docs.mem0.ai/platform/pricing · pricing https://mem0.ai/pricing · verificado em 2026-12-13

## 16. CrewAI — score 79 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Framework Python multiagente por papéis (Crews) e workflows orientados a eventos (Flows), com plataforma hospedada AMP/Studio.
- **Licença:** MIT (framework); AMP/Enterprise proprietário
- **Limites gratuitos:** AMP Basic gratuito: 50 execuções de workflow/mês (teto rígido, sem excedente), 2 automações; framework OSS sem limite de licença
- **Custo real / cartão:** R$ 0 no framework/Basic dentro do teto; custo real é a API de LLM (usar provedor gratuito) e computação própria fora do Basic · cartão: None (não verificado se o Basic exige cartão; framework OSS não exige conta nem cartão)
- **Self-hosting/recursos:** framework: processo Python leve (CPU/RAM modestos, sem GPU) em Actions/Colab sob demanda; sem host gratuito permanente para processo contínuo
- **Compatibilidade:** Framework Python roda sob demanda em GitHub Actions/Colab; AMP Basic hospedado é a rota sem servidor, mas teto baixo. Não roda em Workers (Python).
- **Dependências:** Python 3.10–3.13, provedor de LLM
- **Riscos:** execução de ferramentas/código por agentes; vazamento de chaves de LLM; loops multiagente multiplicam consumo de tokens
- **Alternativas:** AG2, smolagents, Pydantic AI
- **Fontes:** docs https://docs.crewai.com/ · pricing https://crewai.com/pricing · verificado em 2026-12-13
- **Validação independente:** Validação independente: AMP Basic 50 execuções/mês teto rígido; cartão NÃO confirmado em fonte oficial — não afirmar sem cartão sem testar signup.

## 17. Firecrawl — score 79 · AUDITED · pesquisa/navegação web

- **Finalidade:** API de scrape/crawl/map/search que devolve Markdown/JSON p/ IA
- **Licença:** AGPL-3.0 (self-host); API proprietária
- **Limites gratuitos:** Free: 1.000 créditos/mês renováveis, 2 concorrentes, sem cartão; 1 crédito/página básica
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** API hospedada ou self-host Docker (exige servidor)
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** URLs enviadas a terceiro; créditos expiram; JSON custa mais créditos
- **Alternativas:** Crawl4AI, Jina AI Reader/Search, Tavily (já catalogado)
- **Fontes:** docs https://docs.firecrawl.dev/introduction · pricing https://www.firecrawl.dev/pricing · verificado em 2026-12-13

## 18. FLUX.1 — score 79 · AUDITED · geração de imagens

- **Finalidade:** 12B Black Forest Labs schnell/dev
- **Licença:** schnell Apache-2.0; dev Non-Commercial; pesos gated HF
- **Limites gratuitos:** fp8 ~12-16GB viável T4; bf16 ~24GB+ não
- **Custo real / cartão:** R$ 0 na rota gratuita indicada · cartão: False (self-host em Colab/Kaggle free sem cartão; não ativar billing)
- **Self-hosting/recursos:** self-host Colab/Kaggle
- **Compatibilidade:** fp8 ~12-16GB viável T4; bf16 ~24GB+ não | dono só iPhone: execução via Colab/Kaggle/navegador, sem PC local
- **Dependências:** não registradas
- **Riscos:** código/pesos de terceiros: auditar antes de executar; não enviar fotos privadas a serviços hospedados sem decisão do dono; checar licença de pesos separada do código
- **Alternativas:** SDXL, Sana, PixArt-Sigma
- **Fontes:** docs https://github.com/black-forest-labs/flux · pricing https://github.com/black-forest-labs/flux · verificado em 2026-12-13

## 19. LlamaIndex — score 79 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Framework Python para agentes e RAG sobre dados próprios; plataforma comercial LlamaParse para parsing/extração de documentos.
- **Licença:** MIT (framework); LlamaParse proprietário
- **Limites gratuitos:** Framework OSS sem limite; LlamaParse pay-as-you-go $0/mês com 10.000 créditos grátis/mês, depois US$ 1,50/1.000 créditos (1–25 créditos/página conforme tier)
- **Custo real / cartão:** R$ 0 no framework; LlamaParse só dentro dos 10k créditos/mês · cartão: None (não verificado se ativar pay-as-you-go exige cartão; risco de cobrança por excedente — não ativar billing, usar só framework e/ou créditos grátis com teto)
- **Self-hosting/recursos:** pip install llama-index; processo Python leve a moderado (CPU; embeddings locais aumentam RAM); Actions/Colab sob demanda
- **Compatibilidade:** biblioteca Python leve (CPU/RAM modestos, sem GPU); rodaria sob demanda em GitHub Actions/Colab/Kaggle, sem processo permanente gratuito
- **Dependências:** Python, provedor de LLM, vector store opcional
- **Riscos:** cobrança por excedente de créditos se billing ativo; documentos sensíveis enviados ao parsing hospedado; injeção via conteúdo recuperado
- **Alternativas:** Haystack, LangChain
- **Fontes:** docs https://developers.llamaindex.ai/ · pricing https://developers.llamaindex.ai/llamaparse/general/billing/ · verificado em 2026-12-13
- **Validação independente:** Validação independente: LlamaParse pausa em zero (402) sem cartão/auto-reload; excedente só se billing/auto-reload ativado. Cartão p/ créditos grátis não confirmado.

## 20. Ollama — score 79 · AUDITED · modelos de linguagem

- **Finalidade:** LLMs open-weight locais com API OpenAI-compatível
- **Licença:** MIT (modelos: licenças próprias)
- **Limites gratuitos:** Software grátis/ilimitado no próprio hardware; Cloud pago à parte
- **Custo real / cartão:** R$ 0 · cartão: False (None)
- **Self-hosting/recursos:** sim — local
- **Compatibilidade:** Média: viável em Colab/Kaggle efêmero
- **Dependências:** Hardware ou Colab/Kaggle
- **Riscos:** Porta 11434 sem auth; licença por modelo
- **Alternativas:** Groq, Gemini API, llama.cpp
- **Fontes:** docs https://github.com/ollama/ollama · pricing https://ollama.com/pricing · verificado em 2026-12-13

## 21. Mel-Band RoFormer / BS-RoFormer — score 78 · AUDITED · separação de stems

- **Finalidade:** Arquitetura SOTA ByteDance p/ isolamento vocal e stems.
- **Licença:** Código lucidrains MIT; pesos variam por checkpoint (Kim MIT relicenciado segundo fontes; outros CC-BY-NC-SA) — conferir checkpoint exato
- **Limites gratuitos:** Qualidade/licença dependem do checkpoint
- **Custo real / cartão:** R$ 0 self-hosted · cartão: False (Sem cartão)
- **Self-hosting/recursos:** Sim Colab/Kaggle T4; modelo vocal ~915MB, VRAM alguns GB
- **Compatibilidade:** Preservar original intacto; trabalhar em cópia, transformação reversível e comparável (A/B), sem alterar timbres/samples/arranjo/identidade sonora sem aprovação.
- **Dependências:** Python, PyTorch
- **Riscos:** Checkpoint sem licença = não usar comercialmente; proveniência de treino opaca
- **Alternativas:** Demucs, UVR, audio-separator
- **Fontes:** docs https://github.com/lucidrains/BS-RoFormer · pricing https://github.com/lucidrains/BS-RoFormer · verificado em 2026-12-13

## 22. Qwen2.5-VL — score 78 · AUDITED · edição/processamento de imagens

- **Finalidade:** VLM Alibaba imagem/vídeo/documento 3B-72B
- **Licença:** Apache-2.0 (3B/7B/32B; 72B licença Qwen)
- **Limites gratuitos:** 7B BF16 mínimo teórico 13.17GB, prático ~1.2x: quantizado INT8/INT4 viável T4; 3B confortável
- **Custo real / cartão:** R$ 0 na rota gratuita indicada · cartão: False (self-host em Colab/Kaggle free sem cartão; não ativar billing)
- **Self-hosting/recursos:** self-host
- **Compatibilidade:** 7B BF16 mínimo teórico 13.17GB, prático ~1.2x: quantizado INT8/INT4 viável T4; 3B confortável | dono só iPhone: execução via Colab/Kaggle/navegador, sem PC local
- **Dependências:** não registradas
- **Riscos:** código/pesos de terceiros: auditar antes de executar; não enviar fotos privadas a serviços hospedados sem decisão do dono; checar licença de pesos separada do código
- **Alternativas:** Florence-2, Moondream, SmolVLM
- **Fontes:** docs https://github.com/QwenLM/Qwen2.5-VL · pricing https://github.com/QwenLM/Qwen2.5-VL · verificado em 2026-12-13

## 23. SAM 2 — score 78 · AUDITED · edição/processamento de imagens

- **Finalidade:** Segmentação promptável imagem/vídeo Meta
- **Licença:** Apache-2.0 código e pesos
- **Limites gratuitos:** 38.9M-224.4M params; tiny/small leves T4; vídeo consome mais
- **Custo real / cartão:** R$ 0 na rota gratuita indicada · cartão: False (self-host em Colab/Kaggle free sem cartão; não ativar billing)
- **Self-hosting/recursos:** self-host
- **Compatibilidade:** 38.9M-224.4M params; tiny/small leves T4; vídeo consome mais | dono só iPhone: execução via Colab/Kaggle/navegador, sem PC local
- **Dependências:** não registradas
- **Riscos:** código/pesos de terceiros: auditar antes de executar; não enviar fotos privadas a serviços hospedados sem decisão do dono; checar licença de pesos separada do código
- **Alternativas:** Grounding DINO, BiRefNet, rembg
- **Fontes:** docs https://github.com/facebookresearch/sam2 · pricing https://github.com/facebookresearch/sam2 · verificado em 2026-12-13

## 24. Cloudflare Agents SDK — score 77 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** SDK TypeScript oficial da Cloudflare para agentes stateful sobre Workers + Durable Objects, com estado SQL, WebSockets, agendamento e MCP.
- **Licença:** MIT (SDK, via busca; confirmar no repo cloudflare/agents)
- **Limites gratuitos:** Workers Free: 100.000 requisições/dia e 10ms CPU/invocação; Durable Objects Free: 100.000 requisições/dia, 13.000 GB-s/dia, 5M leituras de linhas SQLite/dia, 100.000 escritas/dia, 5GB SQL total; excedente falha (sem cobrança no Free)
- **Custo real / cartão:** R$ 0 dentro dos limites diários do Free; Workers Paid (US$ 5/mês) fora do escopo R$ 0 · cartão: None (não verificado nesta etapa se a conta exige cartão; plano Free não cobra excedente, operações além do limite falham)
- **Self-hosting/recursos:** não se aplica: runtime é a Cloudflare; SDK é biblioteca npm (agents). Sem servidor próprio
- **Compatibilidade:** Rota mais compatível com o Nash: roda no Workers Free já catalogado, gerenciável do iPhone; limites diários do Free são o teto.
- **Dependências:** Cloudflare Workers, Durable Objects (SQLite), TypeScript
- **Riscos:** agente com ferramentas pode agir na conta se bindings forem amplos; estado persistente guarda dados sensíveis; limites de CPU exigem desenho assíncrono
- **Alternativas:** Trigger.dev, Inngest, PartyKit
- **Fontes:** docs https://developers.cloudflare.com/agents/ · pricing https://developers.cloudflare.com/workers/platform/pricing/ · verificado em 2026-12-13

## 25. LanceDB — score 77 · AUDITED · memória de curto/longo prazo

- **Finalidade:** Vetorial embutido formato Lance
- **Licença:** Apache-2.0
- **Limites gratuitos:** Software grátis sem servidor
- **Custo real / cartão:** R$ 0 · cartão: False (None)
- **Self-hosting/recursos:** sim — embutido
- **Compatibilidade:** Média: Colab/Actions/arquivo R2; não Worker
- **Dependências:** Python/JS, Disco/objeto
- **Riscos:** Backup do índice
- **Alternativas:** Qdrant, Chroma
- **Fontes:** docs https://lancedb.github.io/lancedb/ · pricing https://github.com/lancedb/lancedb/blob/main/LICENSE · verificado em 2026-12-13

## 26. LangGraph — score 77 · AUDITED · agentes autônomos/multiagentes

- **Finalidade:** Agentes stateful em grafo c/ checkpoints
- **Licença:** MIT biblioteca
- **Limites gratuitos:** Biblioteca grátis; plataforma hospedada paga à parte
- **Custo real / cartão:** R$ 0 biblioteca · cartão: False (None)
- **Self-hosting/recursos:** sim — biblioteca
- **Compatibilidade:** Média: Colab/Actions/executor
- **Dependências:** Python/JS, LLM
- **Riscos:** Checkpoints c/ estado sensível; custo do LLM
- **Alternativas:** AutoGen, código próprio
- **Fontes:** docs https://langchain-ai.github.io/langgraph/ · pricing https://github.com/langchain-ai/langgraph/blob/main/LICENSE · verificado em 2026-12-13

## 27. Semgrep — score 77 · AUDITED · segurança/auditoria

- **Finalidade:** SAST/SCA: engine OSS LGPL + plataforma com Free Edition
- **Licença:** Engine LGPL-2.1; plataforma proprietária
- **Limites gratuitos:** Free Edition: 10 contribuidores, 10 repos privados, 60 créditos IA, Code+Supply Chain; Secrets pago
- **Custo real / cartão:** R$ 0 na rota free descrita · cartão: False (verificado 2026-12-13; ver limits/status_reason)
- **Self-hosting/recursos:** CLI OSS em GitHub Actions; plataforma hospedada
- **Compatibilidade:** Compatível com free-first (Workers/Actions/Colab/Kaggle/navegador) apenas na rota descrita em cost.free_route; sem host 24/7 próprio, serviços contínuos dependem de tier hospedado free.
- **Dependências:** não registradas
- **Riscos:** código/metadata à plataforma se usar cloud; Secrets é pago; penhasco no 11º contribuidor
- **Alternativas:** CodeQL, OSV-Scanner, Trivy (já catalogado)
- **Fontes:** docs https://semgrep.dev/docs/ · pricing https://semgrep.com/pricing · verificado em 2026-12-13

## 28. Basic Pitch (Spotify) — score 76 · AUDITED · transcrição automática

- **Finalidade:** Áudio→MIDI polifônico leve com pitch bend.
- **Licença:** Apache-2.0 (código e modelo no repo)
- **Limites gratuitos:** Mono (downmix), resample 22050Hz; bateria não é foco
- **Custo real / cartão:** R$ 0 · cartão: False (Sem cartão)
- **Self-hosting/recursos:** Sim CPU/navegador; modelo leve <20MB aprox.
- **Compatibilidade:** Preservar original intacto; trabalhar em cópia, transformação reversível e comparável (A/B), sem alterar timbres/samples/arranjo/identidade sonora sem aprovação.
- **Dependências:** Python ou JS, librosa (Python)
- **Riscos:** Transcrição é interpretação, não substituir performance original
- **Alternativas:** pretty_midi, CREPE, pYIN
- **Fontes:** docs https://github.com/spotify/basic-pitch · pricing https://github.com/spotify/basic-pitch · verificado em 2026-12-13

## 29. Dify — score 76 · AUDITED · orquestração de workflows

- **Finalidade:** Plataforma visual para apps LLM: workflows, agentes, RAG e gestão de modelos, publicada como web app/API.
- **Licença:** Dify Open Source License (Apache-2.0 modificada: sem multi-tenant sem autorização e sem remover logo/copyright do frontend); não é Apache puro
- **Limites gratuitos:** Sandbox $0: 200 créditos de mensagem únicos (não renovam), 1 workspace, 1 membro, 5 apps, 50 documentos, 50MB, 5.000 requisições de API/mês; a partir de 2026-12-17: 500 app runs/mês e novos workspaces com 1.000 trigger events no total
- **Custo real / cartão:** R$ 0 no Sandbox dentro dos limites (créditos únicos esgotam) ou self-hosted com servidor próprio; LLM à parte · cartão: None (não verificado se Sandbox exige cartão; Community Edition não exige conta/cartão, exige servidor)
- **Self-hosting/recursos:** Community Edition via Docker Compose: mínimo 2 CPU e 4 GiB RAM; nenhum host gratuito permanente realista — Colab/Kaggle só para teste efêmero
- **Compatibilidade:** Cloud Sandbox hospedado roda do iPhone sem servidor; Community Edition exige Docker 2 CPU/4GiB — sem host gratuito permanente, só teste temporário.
- **Dependências:** Docker Compose (self-hosted), PostgreSQL e vector store embutidos no compose, provedor de LLM
- **Riscos:** chaves de LLM na plataforma; exposição de apps/API publicados; licença modificada limita revenda/multi-tenant
- **Alternativas:** Langflow, Flowise, n8n (já catalogado)
- **Fontes:** docs https://docs.dify.ai/ · pricing https://dify.ai/pricing/dify-cloud · verificado em 2026-12-13
- **Validação independente:** Validação independente: AUDITED apenas como protótipo. Sandbox encolhe em 2026-12-17 (500 app runs/mês); self-host exige 2 CPU/4GiB sem host gratuito permanente — BLOCKED como núcleo.

## 30. faster-whisper — score 76 · AUDITED · transcrição automática

- **Finalidade:** Whisper em CTranslate2 rápido
- **Licença:** MIT
- **Limites gratuitos:** Software grátis; pesos MIT
- **Custo real / cartão:** R$ 0 · cartão: False (None)
- **Self-hosting/recursos:** sim
- **Compatibilidade:** Alta: STT padrão Colab/Actions
- **Dependências:** Python 3.9+
- **Riscos:** Fixar origem do modelo
- **Alternativas:** Whisper, whisper.cpp
- **Fontes:** docs https://github.com/SYSTRAN/faster-whisper · pricing https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE · verificado em 2026-12-13
