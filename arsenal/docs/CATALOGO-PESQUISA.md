# Catálogo de pesquisa — NASH Tool Registry

Documento histórico da primeira etapa (43 ferramentas). O catálogo atual
tem 785 candidatos — ver `docs/RELATORIO-AQUISICAO.md` e
`registry/catalog.json`. Verificado em **2026-12-13** em fontes oficiais
(pricing/docs/licença do próprio projeto). R$ 0, sem cartão.

## BLOCKED (sem rota gratuita viável p/ o Nash ou exige cartão)

- **n8n** — Cloud pago e self-host exige servidor que o dono não tem.
- **PocketBase** — Sem hospedagem gratuita viável.
- **Brave Search API** — Exige cartão de crédito.
- **SearXNG** — Sem hospedagem gratuita viável.
- **Keycloak** — Sem hospedagem gratuita viável.
- **MinIO** — Arquivado/sem manutenção e sem host gratuito.
- **Activepieces** — Sem host gratuito viável; cloud free não verificado.
- **Vercel** — Hobby proíbe uso comercial.

## Achados principais

- **Cartão confirmado NÃO exigido:** Neon, Upstash, Qdrant, Langfuse, Groq, OpenRouter (:free), Tavily, Grafana Cloud, Turso, Colab, Kaggle (telefone).
- **Exige cartão:** Brave Search API (BLOCKED). PAYG Upstash/Groq e inferência Hugging Face também exigem pagamento — nunca ativar.
- **Cartão não verificado** (confirmar antes de cadastrar): Supabase, Cloudflare (atenção R2), Appwrite, GitHub, Sentry, Vercel, Netlify, Gemini, n8n, Activepieces.
- **Pausas por inatividade:** Supabase/Appwrite/Qdrant ~1 semana; Qdrant apaga após 4 semanas; Turso arquiva em 10 dias. Backup fora do free tier é obrigatório.
- **Hugging Face Inference API não é mais grátis** p/ conta Free; Hub, Spaces estáticos e ZeroGPU 5 min/dia seguem grátis.
- **Gemini free usa conteúdo p/ melhorar produtos** (revisão humana fora EEA/CH/UK), limites numéricos não publicados — só conteúdo não sensível.
- **Self-host sem host = BLOCKED** (dono só iPhone): n8n, PocketBase, Keycloak, SearXNG, Activepieces, MinIO (também arquivado).
- **Licenças com pegadinha:** n8n fair-code (não OSI); Piper MIT→GPL-3.0+ e vozes variam; LiteLLM/Langfuse/Activepieces têm enterprise; Gitleaks Action ≠ binário; FFmpeg depende do build; MCP em transição MIT→Apache-2.0/CC-BY.
- **Supply-chain:** incidentes 2026 em LiteLLM e Trivy — pin de versão + checksum.

## Tabela completa

| Ferramenta | Categoria | Status | Limites free (resumo) | Cartão | Fonte oficial |
|---|---|---|---|---|---|
| Supabase | bancos/auth/storage | AUDITED | Free $0: 2 projetos ativos, 500 MB DB/projeto, 50k MAU, 1 GB storage, 5 GB egress +5 GB cached, 500k invocações edge, 2M msgs realtime, upload máx 50 MB, pausa após 1 semana de ina | não verificado | https://supabase.com/pricing |
| Cloudflare (Workers/Pages/D1/R2/DO) | hospedagem/dev tools | AUDITED | Workers Free: 100k req/dia, 10 ms CPU/invocação; Pages: 500 builds/mês, 20k arquivos/site, 25 MiB/arquivo; D1: 5M linhas lidas/dia, 100k escritas/dia, 5 GB total, 500 MB/DB; R2: 10 | não verificado | https://developers.cloudflare.com/workers/platform/pricing/ |
| Appwrite | bancos/auth/storage | AUDITED | Cloud Free $0: 2 projetos, 75k MAU, 2 GB storage, 5 GB banda, 500k leituras/250k escritas DB/mês, 750k execuções, 1 DB e 1 bucket/projeto, arquivo máx 50 MB, sem backups, pausa apó | não verificado | https://appwrite.io/pricing |
| Neon | bancos | AUDITED | Free $0 sem cartão e sem prazo: 100 projetos, 100 CU-h/mês/projeto, até 2 CU, 1 GB storage/projeto (20 GB total), 5 GB egress/projeto, 10 branches, scale-to-zero após 5 min | não | https://neon.com/pricing |
| Upstash | bancos/automação | AUDITED | Free $0: Redis 250 MB, 500k comandos/mês, 10 GB banda, 1 DB; QStash 1.000 msgs/dia, msg máx 1 MB; Vector 1 GB, 10k queries/dia; Workflow 1.000 steps/dia | não | https://upstash.com/pricing/redis |
| Qdrant | memória vetorial | AUDITED | Cloud Free permanente sem cartão: single-node 0,5 vCPU, 1 GB RAM, 4 GB disco (~1M vetores 768-dim); suspende após 1 semana inativo, apaga após 4 semanas | não | https://qdrant.tech/pricing/ |
| Langfuse | monitoramento | AUDITED | Hobby grátis sem cartão: 50k units/mês, 2 usuários, 30 dias de dados; self-host OSS sem limite | não | https://langfuse.com/pricing |
| n8n | automação | BLOCKED | Community self-hosted licença US$0; Cloud sem free permanente: Starter US$20/mês anual | não verificado | https://n8n.io/pricing |
| Ollama | modelos de IA | AUDITED | Software grátis/ilimitado no próprio hardware; Cloud pago à parte | não | https://ollama.com/pricing |
| LiteLLM | APIs gratuitas/dev tools | AUDITED | OSS US$0 self-hosted, produção liberada; Enterprise anual pago | não | https://www.litellm.ai/pricing |
| Hugging Face | modelos de IA/hospedagem | AUDITED | Free $0: repos, Spaces estáticos, ZeroGPU 5 min/dia e até 2 Spaces ZeroGPU, Hub API 1.000 req/5 min; Inference Providers SEM crédito grátis p/ Free (comprar créditos ou PRO US$9/mê | não verificado | https://huggingface.co/pricing |
| GitHub (Actions/Pages) | dev tools/hospedagem | AUDITED | Free: repos ilimitados; Actions repo público runners padrão grátis/ilimitado; privado US$12/mês compute (=2.000 min Linux), 500 MB artifacts, cache 10 GB; Pages só repo público no  | não verificado | https://github.com/pricing |
| ComfyUI | imagem/vídeo | AUDITED | Software grátis; custo é GPU gratuita efêmera | não | https://github.com/Comfy-Org/ComfyUI/blob/master/LICENSE |
| FFmpeg | áudio/imagem/vídeo | AUDITED | Software grátis sem limites | não | https://ffmpeg.org/legal.html |
| Whisper (OpenAI open source) | voz/STT | AUDITED | Software e pesos grátis | não | https://github.com/openai/whisper/blob/main/LICENSE |
| Piper (TTS) | voz/TTS | AUDITED | Software grátis; vozes variam (algumas não-comerciais) | não | https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING |
| Playwright | browser automation | AUDITED | Software grátis | não | https://github.com/microsoft/playwright/blob/main/LICENSE |
| MCP (Model Context Protocol) | colaboração entre agentes/dev tools | AUDITED | Protocolo/SDKs grátis | não | https://github.com/modelcontextprotocol/modelcontextprotocol |
| LangGraph | agentes | AUDITED | Biblioteca grátis; plataforma hospedada paga à parte | não | https://github.com/langchain-ai/langgraph/blob/main/LICENSE |
| AutoGen | agentes/colaboração entre agentes | DISCOVERED | Software grátis | não | https://github.com/microsoft/autogen |
| PocketBase | bancos/auth/storage | BLOCKED | Software grátis sem quotas; sem cloud oficial | não | https://pocketbase.io/faq/ |
| Turso | bancos | AUDITED | Free sem cartão: 100 DBs, 5 GB, 500M leituras/mês, 10M escritas/mês, 3 GB sync; arquiva após 10 dias inativo; estourar métrica bloqueia tudo | não | https://turso.tech/pricing |
| Groq | APIs gratuitas/modelos de IA | AUDITED | Free permanente sem cartão: modelos principais 30 RPM, 1.000 req/dia, 8k TPM, 200k tokens/dia/modelo; whisper-large-v3 20 RPM, 2.000 req/dia | não | https://console.groq.com/docs/rate-limits |
| Google Gemini API | APIs gratuitas/modelos de IA | AUDITED | Free: grátis em Flash/Flash-Lite/Gemma selecionados; limites numéricos não publicados (só no AI Studio); conteúdo free usado p/ melhorar produtos c/ revisão humana fora EEA/CH/UK | não verificado | https://ai.google.dev/gemini-api/docs/pricing |
| OpenRouter | APIs gratuitas | AUDITED | Modelos :free: 20 RPM, 50 req/dia sem compra; 1.000/dia só após comprar ≥US$10 | não | https://openrouter.ai/docs/api-reference/limits |
| Tavily | busca web | AUDITED | Free 1.000 créditos/mês sem cartão (básica=1, avançada=2) | não | https://www.tavily.com/pricing |
| Brave Search API | busca web | BLOCKED | US$5 crédito/mês (~1.000 buscas) MAS exige cartão; proíbe cache/armazenar resultados | sim | https://api-dashboard.search.brave.com/app/plans |
| SearXNG | busca web | BLOCKED | Software grátis; exige servidor próprio | não | https://github.com/searxng/searxng/blob/master/LICENSE |
| Sentry | monitoramento | AUDITED | Developer grátis: 1 usuário, 5k erros/mês, 5M spans, 50 replays, 5 GB logs, 30 dias | não verificado | https://sentry.io/pricing/ |
| Grafana Cloud | monitoramento | AUDITED | Free sem cartão: 10k séries, 50 GB/mês logs/traces/profiles cada, 3 usuários, retenção 14 dias | não | https://grafana.com/pricing/ |
| Kokoro-82M | voz/TTS | DISCOVERED | Software/pesos grátis | não | https://huggingface.co/hexgrad/Kokoro-82M |
| faster-whisper | voz/STT | AUDITED | Software grátis; pesos MIT | não | https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE |
| Google Colab | hospedagem/modelos de IA | AUDITED | Free: GPU muito limitada (T4 sujeito a quota), sessão máx 12 h, limites/idle não publicados, para sem interação | não | https://colab.research.google.com/signup |
| Kaggle Notebooks | hospedagem/modelos de IA | AUDITED | Free sem cartão (telefone): GPU ~30 h/semana+, sessões 12 h, 20 GB working, TPU ~20 h/semana | não | https://www.kaggle.com/docs/efficient-gpu-usage |
| Keycloak | auth/segurança | BLOCKED | Software grátis; sem cloud free oficial | não | https://github.com/keycloak/keycloak/blob/main/LICENSE.txt |
| MinIO | storage | BLOCKED | Software grátis, mas community arquivada abr/2026 sem manutenção (relatos verificados) | não | https://github.com/minio/minio |
| Activepieces | automação | BLOCKED | Self-host grátis; cloud free limitado (limites não verificados) | não verificado | https://www.activepieces.com/pricing |
| LanceDB | memória vetorial | AUDITED | Software grátis sem servidor | não | https://github.com/lancedb/lancedb/blob/main/LICENSE |
| Chroma | memória vetorial | AUDITED | Software grátis; Cloud pago à parte | não | https://github.com/chroma-core/chroma/blob/main/LICENSE |
| Trivy | segurança/dev tools | AUDITED | Software grátis | não | https://github.com/aquasecurity/trivy/blob/main/LICENSE |
| Gitleaks | segurança/dev tools | AUDITED | Software grátis (binário MIT direto) | não | https://github.com/gitleaks/gitleaks/blob/master/LICENSE |
| Vercel | hospedagem | BLOCKED | Hobby $0: 100 GB, 1M CDN req, 1M invocações, 4 h CPU/mês — só pessoal/não-comercial | não verificado | https://vercel.com/pricing |
| Netlify | hospedagem | AUDITED | Free $0 comercial permitido: 300 créditos/mês teto rígido (banda 20/GB, deploy 15, req 2/10k, compute 10/GB-h); estourou pausa até mês seguinte | não verificado | https://www.netlify.com/pricing/ |

Detalhes completos em `catalogo-pesquisa.json`.
