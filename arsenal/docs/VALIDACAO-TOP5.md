# Validação Real Top 5 — Aquisição Total, segunda fase (2026-12-13)

Cinco ferramentas investigadas e executadas de verdade, em ambientes
isolados, só com arquivos sintéticos gerados localmente, custo **R$ 0**
confirmado (sem cartão, billing ou créditos). Ambiente comum: Linux
x86_64, Python 3.12.3, 4 vCPU compartilhadas, ~7,8 GiB RAM, sem GPU.

Regra aplicada: documentação ≠ teste, instalação ≠ integração, teste
local ≠ disponibilidade no iPhone, execução temporária ≠ hospedagem
permanente. Promoção no Registry só com evidência real.

## Resumo

| Ferramenta | Antes | Depois | Prova principal | Status da prova |
|---|---|---|---|---|
| MarkItDown 0.1.10 | AUDITED | **APPROVED** | HTML/DOCX/PDF sintéticos → Markdown, 11/11 marcadores | PASS |
| DuckDB 2.0.1 | AUDITED | **APPROVED** | 29/29 consultas conferidas vs Python puro | PASS |
| librosa 1.0.1 | AUDITED | **APPROVED** (restrições) | 120 BPM medido 117,45; 440 Hz exato | PASS |
| faster-whisper 1.2.1 | AUDITED | **APPROVED** (ressalva) | tiny CPU transcreveu fala sintética, 2,8× tempo real | PASS com pin |
| Demucs 4.1.0 | AUDITED | **AUDITED** (comercial BLOCKED) | stems sintéticos íntegros, soma erro RMS 0,6% | PASS técnico |

Nenhuma vira VALIDATED nesta etapa: pela regra do Registry, VALIDATED
exige adaptador no módulo `arsenal/` + teste no módulo, e a rota
gratuita real (job em Actions privado/Colab/Kaggle) ainda não foi
executada para nenhuma das cinco.

Contagens do catálogo após esta etapa: ACTIVE 3, VALIDATED 3,
IMPLEMENTED 3, **APPROVED 4**, AUDITED 73, DISCOVERED 595, BLOCKED 104
(total 785).

## 1. MarkItDown — PASS local

- **Auditoria:** Microsoft, MIT, uso comercial permitido
  (https://github.com/microsoft/markitdown,
  https://pypi.org/project/markitdown/). Núcleo com beautifulsoup4,
  magika/onnxruntime, markdownify; extras por formato. Extras Azure
  Doc Intel/LLM/transcrição são serviços web faturáveis — fora da
  rota R$ 0. Sem GPU nos conversores embutidos. Risco: I/O com
  privilégios do processo; entrada não confiável exige sanitização
  (caminhos, URIs/SSRF, limites); usar `convert_local()`/
  `convert_stream()`, plugins desligados.
- **Prova:** venv isolado, `pip install 'markitdown[pdf,docx]'`
  (1m40s, venv 275 MB — magika/onnxruntime pesa). Documentos
  sintéticos com título, parágrafo, lista e tabela conhecidos:
  HTML 11/11 em 0,07 s, DOCX 11/11 em 0,02 s, PDF 11/11 em 0,18 s
  (RSS pico ~103 MiB). CLI idêntica à API. Fidelidade: HTML perfeita;
  DOCX com linha de cabeçalho vazia extra; PDF preserva o texto sem
  estrutura Markdown.
- **Onde roda grátis:** job sob demanda em GitHub Actions privado
  devolvendo o `.md` (a testar) ou Colab manual. Workers Free não
  recomendado sem spike (deps nativas, sem suporte oficial). Sem
  servidor permanente.
- **NOT RUN:** PPTX/XLSX/áudio/Azure/OCR/plugins, documentos reais,
  Actions/Colab/Workers/iPhone.

## 2. DuckDB — PASS local

- **Auditoria:** MIT integral, uso comercial livre, sem edição
  enterprise (https://duckdb.org/faq). MotherDuck é empresa separada
  (cloud pago) e desnecessário. Pacote Python sem dependências
  (wheel 24,9 MB), embutido in-process, sem servidor. Um processo
  escritor por arquivo → não substitui Supabase/D1; papel certo é
  analytics/ETL batch. Segurança: extensões com privilégios do
  processo; mitigar com `enable_external_access=false`, autoload/
  autoinstall/community desligados, `lock_configuration`
  (https://duckdb.org/docs/1.5/operations_manual/securing_duckdb/overview).
- **Prova:** `pip install duckdb` 2.0.1 (~9 s). 5.000 faixas
  sintéticas determinísticas + 20 artistas, banco em arquivo
  (798.720 B), 2 threads/512 MB: **29 PASS / 0 FAIL** contra valores
  calculados em Python puro (agregações, GROUP BY, window top-1 e
  média móvel, JOIN, `read_csv`, `COPY`/`read_parquet`, bloqueio de
  acesso externo, reabertura read-only). Consultas 1,8–41,7 ms;
  benchmark 1M linhas: GROUP BY 11,7 ms. Achado honesto:
  `executemany` sem transação trava (>90 s); com transação ~2,5 s.
- **Onde roda grátis:** GitHub Actions disparado do iPhone (rota
  principal), Colab exploratório, DuckDB-Wasm na PWA como futuro a
  testar no Safari. Cloudflare Workers Free inviável (binário nativo
  não roda; CPU 10 ms/req, 128 MB).
- **NOT RUN:** WASM/iPhone, Actions, Colab/Kaggle, integração Nash.

## 3. librosa — PASS local com restrições

- **Auditoria:** ISC, uso comercial permitido (https://librosa.org,
  https://github.com/librosa/librosa). Versão estável 1.0.1 exige
  **Python ≥3.12**. Dependências nativas pesadas (numba/llvmlite,
  scipy, scikit-learn, soundfile, soxr): venv 501 MB, 27 pacotes,
  instalação ~137 s sem cache. CPU-only; custo real é o JIT do numba
  na primeira chamada. Riscos: supply chain (fixar versões), parsing
  de áudio hostil via libsndfile, `pooch` baixar datasets (não usar).
- **Prova:** loop sintético de 32 kicks = 120 BPM, 16,0 s, 22050 Hz +
  senoide 440 Hz. Medido: duração 16,0 s exata; BPM **117,45**
  (erro −2,55, tolerância ±5 — quantização do estimador); 29 beats
  detectados de 32 gerados; frequência 440,0 Hz (FFT) e 440,36 Hz
  (YIN); chroma/MFCC/centroide/RMS extraídos. Análise fria 22,0 s
  (JIT), quente 0,043 s — job efêmero paga o frio sempre.
- **Onde roda grátis:** job assíncrono offline (Actions com cache e
  entrada privada devolvendo JSON, latência de minutos; Colab/Kaggle
  manual). Workers inviável sem prova (deps nativas sem rota
  Pyodide). Sem servidor permanente; nunca prometer análise
  instantânea no PWA. BPM é estimativa: música real pode variar mais
  e errar oitava/half-double-time.
- **NOT RUN:** Actions/Colab/Kaggle reais, iPhone, áudio real,
  arquivos longos.

## 4. faster-whisper — PASS com ressalva (pin obrigatório)

- **Auditoria:** código MIT (https://github.com/SYSTRAN/faster-whisper),
  modelos Systran e pesos Whisper MIT, uso comercial permitido.
  Dependências: CTranslate2, tokenizers, onnxruntime (VAD), PyAV
  (FFmpeg embutido). Modelos: tiny 78,2 MB medidos, base ~145 MB,
  small ~488 MB. GPU exige CUDA 12 + cuDNN 9. Sem servidor
  permanente gratuito confiável; Workers inviável.
- **Prova:** venv isolado, `faster-whisper` 1.2.1 (1m40s, venv
  ~400 MB). **FAIL sem pin:** `av 19.1.0` quebra `transcribe()`
  (`TypeError: metadata_errors`); corrigido com **`av==16.0.1`** —
  pin obrigatório registrado. Fala TTS sintética local de 5,87 s
  transcrita com tiny/CPU/int8 em **2,09 s (~2,8× tempo real)**,
  RSS 252 MB; texto correto exceto pontuação e `jumps→jump`.
  Download do modelo (78,2 MB) é download, nenhum áudio enviado.
- **Onde roda grátis:** Actions privado `workflow_dispatch` (lote
  repetível) ou Colab/Kaggle no Safari (ocasional) — nas duas o áudio
  vai para GitHub/Google. Inglês sintético limpo não prova PT-BR nem
  vocal com beat.
- **NOT RUN:** PT-BR, base/small, GPU, iPhone.

## 5. Demucs — PASS técnico, comercial BLOCKED

- **Auditoria:** repo original arquivado em 2025-01-01; fork do autor
  (`adefossez/demucs`) mantido só com correções. PyPI 4.1.0, Python
  ≥3.10, depende de PyTorch (índice CPU oficial; PyPI puro puxa build
  CUDA) e numpy não declarado para Linux. **Ponto crítico:** código
  MIT, mas **pesos sem licença clara** — README oficial admite que o
  MusDB contém dados só para pesquisa; 6-stem provável CC-BY-NC.
  **Uso comercial dos stems = BLOCKED** até decisão/licença do dono.
- **Prova:** ambiente medido (4 CPU compartilhadas, RAM disponível
  oscilando 208 MiB–1,3 GiB, sem GPU). Instalação CPU PASS
  (torch 2.15.0+cpu + demucs 4.1.0, venv 1,1 GB). Mistura sintética
  conhecida de 12,0 s (baixo + melodia + cliques) separada 2× com
  stems bit-idênticos; em cache: **57,5 s de parede (4,8× a duração),
  RSS pico ~1,0 GB**. Integridade: 4 stems 12,0 s/2 canais/44,1 kHz,
  soma vs mistura erro RMS 0,6%, bass corr. 0,9999, other corr.
  0,9805, vocals silêncio correto, **drums não capturou os cliques
  sintéticos** (fora da distribuição de treino).
- **Onde roda grátis:** Colab/Kaggle GPU gratuita privada é a rota;
  Actions só para material público (repo público expõe áudio/stems);
  Workers inviável confirmado (~1 GB medidos vs 128 MB). Sem
  servidor permanente.
- **NOT RUN:** música/voz/bateria reais, configuração padrão, GPU
  Colab/Kaggle, iPhone. Próximo passo: um teste em música real via
  Colab GPU com julgamento do dono + decisão sobre a licença.

## Conclusões da etapa

- As cinco executam de verdade, de graça, em job efêmero. Nenhuma
  roda em Cloudflare Workers Free, nenhuma tem servidor permanente
  gratuito, nenhuma está disponível no iPhone por si só.
- Rota gratuita comum: GitHub Actions privado ou Colab/Kaggle sob
  demanda, disparados do iPhone, devolvendo arquivo/JSON.
- Promoção: 4× AUDITED → APPROVED; Demucs mantido AUDITED pelo
  bloqueio comercial. VALIDATED exige adaptador no arsenal + teste
  no módulo + job real na rota gratuita.
- Custo total da etapa: R$ 0. Artefatos de prova (scripts, saídas,
  relatórios por ferramenta) preservados fora do repo; aqui ficam
  metadados, comandos, versões e resultados — sem binários grandes.
