# AUDITORIA RÁPIDA — NASH90s · MUSICAL INTELLIGENCE & RAPID MIX ENGINE Ω (frente 1)

**Data da auditoria:** 2026-12-11 (madrugada, -03).
**Auditor:** subagente auditor (frente 1 da missão NASH90s).
**Método:** leitura direta do código e dos documentos listados na tarefa + verificação em disco
(`ls`, `wc -l`, imports no venv, `ffmpeg -filters`, `lv2file -l`, `ls /usr/lib/lv2`,
`ls /usr/lib/ladspa`). Nada aqui foi afirmado sem arquivo ou comando verificado.
Números de sessões anteriores citados a partir dos relatórios são marcados como
[RELATÓRIO] (não re-medidos nesta auditoria); todo o resto é [VERIFICADO].
**Custo:** R$ 0 — só leitura e escrita deste documento. Nenhum arquivo existente foi
modificado; nenhum merge/deploy.

---

## 0. Veredicto em uma frase

**O motor de mix/master sem DAW é real e provado com áudio real (FASE 1 + DissHavoc
v1/v2/v3 + vocal-chaos + MASTER BEAT LOCK Ω); a "inteligência musical" e o "rapid
engine" ainda não existem em código — o diretório `rapid-mix-engine/` está vazio
exceto por um README, e tudo o que decide, classifica ou aprende vive hoje só em
documento (PLANO-FASES A–H) ou embutido como parâmetro fixo escolhido por humano.**

---

## 1. O que JÁ É REAL (verificado em disco/código)

| # | Componente | Arquivo | Evidência / medido |
|---|---|---|---|
| R1 | Pipeline completo sem DAW: intake → análise → alinhamento → mix → master → QC com laço → relatório | `nash_studio.py` (702 linhas) | Funções reais lidas: `intake()`, `alinhar()`, `vocal_chain_filter()`, `apply_vocal_chain()`, `mixar()`, `medir_loudness()`, `medir_pico()`, `medir_arquivo()`, `masterizar()`, `exportar_mp3()`, `avaliar_mix()`, `run_pipeline()`; CLI `run`/`analyze`. |
| R2 | Análise acústica | `audio_analysis.py` (160 linhas) | Funções reais lidas: `analisar()` (BPM + confiança, tom Krumhansl-Schmuckler, YIN, sibilância 5–8 kHz, piso de ruído, dinâmica, crest, MFCC-13, LUFS pyloudnorm), `primeiro_onset_forte()`, `detectar_tom()`, `tipo_pelo_nome()` (classificação **só por substring do nome do arquivo**). |
| R3 | 5 cadeias vocais parametrizadas | `nash_studio.py: VOCAL_CHAINS_FFMPEG` | Perfis `rap`, `trap`, `boombap`, `melodico`, `falado` com HP, cortes, comp, de-esser, presença, reverb/delay — traduzidos para filtros FFmpeg. |
| R4 | Mix/master com alvos fixos | `nash_studio.py` | Alvos reais no código: vocal RMS −18, beat −16, backing −22, double/ad-lib −20 dBFS; pico mix −3 dBFS; LUFS −14,0; TP −1,0 dBTP; clamp ±12 dB; laço do produtor máx. 3 iterações (só corrige pico/TP/clipping por trim). |
| R5 | 2 sessões FASE 1 executadas | `sessions/teste-fase1-sintetico/`, `sessions/teste-fase1-boombap/` | Arquivos presentes em disco: `mix_preliminar.wav`, `mix_final.wav`, `master_final.wav`, `master_final.mp3`, `report.json`, `RELATORIO.md`, `originals/`, `work/`. [RELATÓRIO] master LUFS −14,0 · TP −1,0 dBTP · 0 clipping nas duas (RELATORIO-FASE-1.md §5). Material sintético — não é voz real. |
| R6 | Cadeia vocal aprovada (padrão oficial) | `sessions/disshavoc-vocal/work/treat_vocal.py` (395 linhas) | Funções reais lidas: `mono_wav()`, `gap_rms_dbfs()`, `measure_lag_samples()` (correlação cruzada), `compensate_latency()`, `dry_chain()`, `tune_lv2file()`, `stereoize()`; cadeia: `afftdn nr=12 nf=-50` → x42-autotune (Am, corr 0,7) → cadeia seca trap → compensação de latência → estéreo. |
| R7 | Vocais tratados + vocal-mix aprovados | `sessions/disshavoc-vocal/treated/` | `Smoky - DISSHAVOC vocal1/2/3 treated.wav` (35.717.848 / 35.719.448 / 35.718.648 B), `vocal-mix.wav` (35.757.766 B) + `vocal-mix.mp3` — presentes em disco. |
| R8 | Final DissHavoc v1 | `sessions/disshavoc-vocal/DissHavoc_final.wav` (35.757.766 B) + `.mp3`, `report.json`, `RELATORIO.md` | Presentes em disco. [RELATÓRIO] LUFS −13,9 · TP −1,8 dBTP · 0 clipping (NASH-VOCAL-SIGNATURE.md §7). |
| R9 | DissHavoc v2 e v3 entregues | `sessions/disshavoc-vocal/v2/` e `v3/` | Cada uma: `DissHavoc_final_v2/v3.wav` (53.636.634 B), `.mp3` (8.110.542 B), `RELATORIO-v2.md` (12.754 B), `RELATORIO-v3.md` (19.963 B), `work/` com scripts (`mix_v2.py`, `mix_v3.py`, `verify_v2.py`, `verify_v3.py`, `analyze_stems.py`, `find_dips.py`). |
| R10 | Vocal design criativo (vocal-chaos) | `projects/disshavoc/vocal-chaos/work/build_stems.py` (325 linhas) | Funções reais lidas: `conv_reverb()`, `conv_revverb()` (reverse reverb por convolução), `delay_throw()`, `place()`, `pan_stereo()`, `ffmpeg_seg()` (rubberband pitch ±5st, `acrusher`, chorus, bandpass); 10 stems construídos. |
| R11 | Mix/master com sidechain em numpy | `projects/disshavoc/vocal-chaos/work/mix_master.py` (208 linhas) | Funções reais lidas: `sidechain_duck()` (chave = beat lowpass 120 Hz, threshold P50, ratio 2,0, ataque 5 ms, release 150 ms), `loudnorm_measure()`, correção de overshoot de TP por trim; `medicoes_final.json` em `work/`. |
| R12 | Stems + entregas vocal-chaos | `projects/disshavoc/vocal-chaos/stems/`, `deliverables/` | 10 stems (`01_LEAD` … `10_SHIMMER`, 71.515.464 B cada, float32 full-length); deliverables: `DissHavoc_VOCAL-CHAOS_final.wav` (53.636.634 B), `_final.mp3`, `_mix-sem-master.wav`, `_bus-vocal.wav` — presentes em disco. |
| R13 | Medição por banda + fidelidade A/B/C | `projects/disshavoc/master-beat-lock/measure.py` (146 linhas) | Funções reais lidas: `load()`, `band_energy()`, `band_energy_window()` (9 bandas 20 Hz–16 kHz), `loudnorm()`, `measure()`; `RELATORIO-MASTER-BEAT-LOCK.md` com prova por subtração (resíduo máx. 2,03×10⁻⁷, correlação 1,0000, lag 0). |
| R14 | Entregas MASTER BEAT LOCK Ω | `projects/disshavoc/master-beat-lock/deliverables/` | `DissHavoc_MASTER-BEAT-LOCK.wav` + `.mp3`, `DissHavoc_BEAT-OFICIAL_LYNX-corrigido.wav`, `DissHavoc_VOCAL-MIX_aprovado.wav`, `DissHavoc_MIX-sem-master.wav` — presentes em disco. Original `original/Smoky_-_HACK_ORI-a181b076.zip` presente. |
| R15 | Mix do beat por stems | `projects/disshavoc/beat-mix-master/deliverables/` | `DissHavoc_BEAT-MASTERIZADO.wav` + `.mp3`, `DissHavoc_BEAT-MIX-sem-master.wav`, `DissHavoc_BEAT-OFICIAL.wav` — presentes em disco. (O script `projects/disshavoc/beat/mix.py`, 97 linhas, existe; o conteúdo **não foi lido** nesta auditoria.) |
| R16 | Beat plug gerado (catálogo) | `beats/nash-plug-jovemdex-142/` | `nash-plug-jovemdex-142.wav` + `.mp3`, `.mmp` (LMMS), `build_plug_beat.py`, `nash-plug-jovemdex-142-RELATORIO.md`; `beats/INDEX.md` registra 142 BPM, Am, LUFS −13,9 · TP −6,5 dBTP. |
| R17 | Afinação gratuita funcional | `build/lv2file/lv2file` (44.472 B) + `/usr/lib/lv2/fat1.lv2/` | Binário executa (`--help` imprime usage real); `lv2file -l` lista `http://gareus.org/oss/lv2/fat1#scales`; `fat1.so`/`fat1.ttl` presentes. Usado por `treat_vocal.py: tune_lv2file()`. |
| R18 | FFmpeg 8.1.2 com filtros necessários | `ffmpeg --version` + `ffmpeg -filters` | [VERIFICADO] versão 8.1.2; filtros presentes: `afftdn`, `deesser`, `ladspa`, `lv2`, `rubberband`, `loudnorm`, `ebur128`, `astats`, `acompressor`, `aecho`, `sidechaincompress`, `aphasemeter` (lista parcial conferida). Compilado com `--enable-librubberband --enable-ladspa --enable-lv2`. |
| R19 | Venv com análise instalada | `~/workspace/nash-music-studio/.venv/bin/python` (Python 3.12.3) | [VERIFICADO] import OK: librosa 1.0.1, numpy 2.5.5, scipy 1.18.1, soundfile 0.14.0, pyloudnorm, scikit-learn 1.10.0 (este último **sem uso no código** — ver GAP). |
| R20 | Saturação/reverb LADSPA instalados | `/usr/lib/ladspa/tap_tubewarmth.so`, `tap_reverb.so` (e outros `tap_*.so`) | [VERIFICADO] arquivos presentes. **Nunca usados em nenhuma produção** (confirmado em `ai-producer/AUDITORIA-ARQUITETURA.md` §2.5; nenhum `ladspa` em `nash_studio.py`/`treat_vocal.py`/`build_stems.py`/`mix_master.py`). |
| R21 | Padrões oficiais (documento) | `standards/NASH-VOCAL-SIGNATURE.md`, `NASH-BEAT-FIDELITY.md`, `NASH-REFINEMENT-80-100.md` | Documentos lidos na íntegra. São norma escrita, não código — a aplicação é manual (ver §3). |
| R22 | Perfil sonoro do dono v1.0 (documento) | `ai-producer/SMOKY-SOUND-SIGNATURE.md` + `SMOKY-SOUND-SIGNATURE-CHANGELOG.md` | Perfil aprovado pelo dono 2026-12-10 20:29 -03, com referências medidas da MixMaster_4 (§4) e regra de versionamento (§5). Documento — nenhum código o lê. |
| R23 | LMMS instalado | `/usr/bin/lmms` | [VERIFICADO] presente. Geração/render de beats por `.mmp` (plug 142 BPM) e stems via `rendertracks` [RELATÓRIO]. |

---

## 2. O que FALTA para inteligência musical + mix rápida

| # | Gap | Por que falta | De onde viria |
|---|---|---|---|
| G1 | **Não existe código do rapid engine** | `rapid-mix-engine/engine/`, `learning/`, `profiles/`, `validation/` estão **vazios** (0 arquivos, verificado 2026-12-11 01:25); só existe `references/README.md`. | Criar do zero, reutilizando §4. |
| G2 | Classificação de arquivo **por conteúdo** (vocal / instrumental / música completa, com confiança + "não sei") | Só existe `tipo_pelo_nome()` — substring do nome do arquivo. Arquivo renomeado classifica errado. | Novo: heurística sobre o que `analisar()` já mede (YIN, MFCC, energia 300 Hz–3,4 kHz) — PLANO-FASES B1. |
| G3 | VAD (detecção de atividade de voz) + mapa voz/silêncio | Nenhum VAD instalado ou codificado. | Novo: energia por quadro + pitch YIN (sem instalar nada) — PLANO-FASES B2; ou `webrtcvad`/`silero-vad` (não instalados, D-INST). |
| G4 | Detecção de estrutura (intro/verso/refrão/outro, regiões de silêncio) | Nenhum código. | Novo: segmentação por energia/onsets + `silencedetect` — PLANO-FASES B3. |
| G5 | Medição de fase/correlação estéreo + compatibilidade mono | Ferramental existe (`aphasemeter`, `axcorrelate`, fold-down mono), mas **nenhum código mede e reporta**. | Novo: B4 — medir correlação L×R e perda mono (PLANO-FASES B4). |
| G6 | Avaliação de mascaramento / espaço para a voz / conflitos vocal×beat | Nenhuma análise espectral comparada vocal×beat. | Novo: B5 — energia por banda dos dois lados (reutilizar `measure.py: band_energy()`). |
| G7 | **Pipeline de decisão do produtor** (analisar → comparar com perfil → problemas → estratégia → executar) | O único "decisor" é `avaliar_mix()` — uma regra (trim por pico/TP/clipping). Perfil, ganhos e efeitos são escolhidos por humano. | Novo: `producer.py` / extensão de `nash_studio.py` com regras de detecção (tabela PLANO-FASES §4) — Fase C. |
| G8 | NL Music Director (comando pt-BR → parâmetros) + **8 perfis artísticos** | Não existem. Os 5 perfis de `VOCAL_CHAINS_FFMPEG` são por estilo genérico, não por artista; os 8 perfis nomeados (Brazilian Melodic Rap, Boom Bap, Modern Trap, Melodic Trap, Dark Trap, Atmospheric Trap, Aggressive Rap, Clean Studio Rap) não existem como conjuntos de parâmetros em lugar nenhum. | Novo, **depois** de G7 (PLANO-FASES H1–H3). |
| G9 | Afinação integrada ao pipeline principal | Afinação só existe em `treat_vocal.py` (sessão vocal). `nash_studio.py` **não afina** — o próprio relatório FASE 1 registra a limitação. | Integrar: chamar `tune_lv2file()` + compensação de latência a partir de `nash_studio.py` (PLANO-FASES A6/D6). |
| G10 | Time-stretch/pitch-shift de qualidade p/ voz no pipeline | `alinhar()` usa `atempo` (FFmpeg, qualidade limitada p/ voz) e só corrige razão 0,9–1,1; erro de oitava = sem correção. | Opção sem instalar nada: filtro FFmpeg `rubberband` (**presente**, ver R18) — já usado em `build_stems.py` p/ pitch. Opção com instalação: `pyrubberband` — **ausente** (ver §5). |
| G11 | Saturação de caráter no motor | `acrusher` é bit-crush, não saturação analógica. `tap_tubewarmth` instalado e nunca usado (R20). | D1 do PLANO-FASES: testar `tap_tubewarmth` via filtro `ladspa` (sem instalar nada); ou `pedalboard` (D-INST). |
| G12 | Reverb de qualidade | Não há filtro `reverb` no FFmpeg; o que existe é `aecho` (eco, não sala). `tap_reverb` modesto e nunca testado; `afir` (convolução) sem IRs validados — `vocal-chaos/work/` tem `ir_long.wav`/`ir_short.wav` e `test_afir2.wav`/`test_afir3.wav`, **conteúdo não verificado** nesta auditoria. | D2 do PLANO-FASES: testar `tap_reverb` / `afir` + IRs; ou `pedalboard` Freeverb (D-INST). |
| G13 | Separação de stems (Demucs/Open-Unmix) | Nada instalado; nenhum código. | D5 do PLANO-FASES: `onnxruntime` + `htdemucs` ONNX fp16 (166 MB) — **D-INST pendente**; alternativa leve Open-Unmix. Spleeter descartado (TF 1.x, Python < 3.12). |
| G14 | QC como **gate de entrega** (passa/falha, checklist completo) | QC existe como medição + 1 regra de trim; não existe checklist executável (clareza, sibilância pós-tratamento, integração vocal lag≠0, fidelidade do beat, 808, fase, mono, equilíbrio tonal). | Novo: `qc.py` (PLANO-FASES F1/F2), reutilizando §4. |
| G15 | Aprendizado por resultado (mecanismo executável) | A regra existe em documento (VOCAL SIGNATURE §9, SMOKY SOUND SIGNATURE §5, CHANGELOG existe); **nenhum código** versiona, compara A/B entre versões de perfil ou impede aprendizado com versão não aprovada. | Novo: mecanismo de versionamento + teste A/B (PLANO-FASES E1–E4). |
| G16 | Projeto editável p/ sessão vocal | O "projeto" hoje é stems + plano + relatório + script. Beats têm `.mmp` (LMMS); vocal não tem `.mmp`/`.rpp`/`.flp`. | Novo: gerar `.mmp` p/ sessão vocal ou documentar fallback (PLANO-FASES G3). |
| G17 | Recebimento/entrega pelo Worker + persistência (R2) | Sem D1 (aval do clone) e sem D4 (bucket R2): intake é local, entrega é arquivo no workspace + chat. | Decisões do dono (fora do caminho crítico do Tier 0). |
| G18 | Banco de referências com conteúdo | `rapid-mix-engine/references/` tem **só o README.md** (8.603 B). O README descreve `index.json`, `template-mapa.md`, `analise-vocal.md`, `mapa-disshavoc.md` — **nenhum desses arquivos existe em disco** (verificado). A única referência com medição real continua sendo a DissHavoc/MixMaster_4, via `ai-producer/RELATORIO-REFERENCIA.md` e `SMOKY-SOUND-SIGNATURE.md`. | Frente 3 da missão: criar os arquivos conforme o README (ou corrigir o README). Até lá, nenhum mapa alimenta perfil. |
| G19 | Discrepâncias conhecidas não resolvidas | (a) `sessions/disshavoc-vocal/work/report.json` ≠ `report.json` da sessão (SHAs dos tratados divergem; `work/report.json` aponta `work/DissHavoc_final.wav`, arquivo inexistente) — registrado em `ai-producer/AUDITORIA-ARQUITETURA.md` §5, **não re-verificado** nesta auditoria; (b) TP do beat DissHavoc −1,03 dBTP vs teto −1,0 (0,03 dB acima); (c) TP do plug −6,5 dBTP (conservador demais). | PLANO-FASES A1–A3. |
| G20 | Inteligência musical "por ouvido" (referência final) | Não há escuta automatizada nem métrica de "soa bem": avaliação é por medição; o ouvido do dono é o checkpoint final (regra permanente em todos os padrões). | Não automatizável sem inventar métrica — manter o gate humano (PLANO-FASES F16). |

---

## 3. O que é SÓ PLANO (existe em documento, não em código/arquivo executado)

| # | Item | Onde está escrito | Estado real em disco |
|---|---|---|---|
| P1 | Analyzer v2 (classificação + VAD + estrutura + fase/mono + mascaramento) | `ai-producer/PLANO-FASES.md` §3 (B1–B6) | **Nenhum arquivo.** Não existe `analyzer` v2 em lugar nenhum do workspace verificado. |
| P2 | Pipeline de decisão / `producer.py` | `ai-producer/PLANO-FASES.md` §4 (C1–C3) | **Nenhum arquivo.** |
| P3 | NL Music Director + 8 perfis artísticos | `ai-producer/PLANO-FASES.md` §9 (H1–H3); `ai-producer/AUDITORIA-ARQUITETURA.md` GAP-7 | **Nenhum arquivo.** Só os 5 perfis genéricos em `nash_studio.py` (R3). |
| P4 | QC como gate (`qc.py`) + checklist F1–F16 executável | `ai-producer/PLANO-FASES.md` §7 (F1–F2) | **Nenhum arquivo.** |
| P5 | Versionamento executável do perfil + A/B entre versões | `ai-producer/PLANO-FASES.md` §6 (E1–E4) | Só documento + `SMOKY-SOUND-SIGNATURE-CHANGELOG.md` (texto). Nenhum código. |
| P6 | Instalação de `pedalboard`, `pyrubberband`, `onnxruntime` + Demucs | `ai-producer/PLANO-FASES.md` §5 (D3–D5) | **Não instalados** (ver §5). Aguardam D-INST. |
| P7 | Banco de referências (index, template, mapas) | `rapid-mix-engine/references/README.md` §4/§7 | **Só o README existe.** `index.json`, `template-mapa.md`, `analise-vocal.md`, `mapa-disshavoc.md` ausentes (ver G18). |
| P8 | Perfis de mix por artista (`profiles/`) | `rapid-mix-engine/references/README.md` §8 | Diretório `rapid-mix-engine/profiles/` **vazio**. |
| P9 | Motor de mix rápida (`engine/`), aprendizado (`learning/`), validação (`validation/`) | Estrutura `rapid-mix-engine/` criada 2026-12-11 01:24 | Diretórios **vazios**. |
| P10 | Aplicação automática dos padrões (fidelidade, 80→100) no pipeline | `standards/*.md` + `ai-producer/AUDITORIA-ARQUITETURA.md` GAP-5/GAP-13 | Documento apenas. `nash_studio.py` não verifica fidelidade do beat, não faz A/B/C, não impede dupla masterização por si só. |
| P11 | Rotas `/api/audio/*` no Worker + upload/persistência R2 | `ai-producer/PLANO-FASES.md` §10 (D1/D4) | Não deployado; depende de decisão do dono. |
| P12 | "Nash aprendeu a identidade sonora do dono" | — | **Não é verdade em código.** O que existe é o perfil-documento v1.0 (R22) + cadeia vocal aprovada (R6). Nenhum aprendizado automático. |

---

## 4. Mapa de reuso — o que o rapid engine reutiliza e o que precisa criar

| Parte do rapid engine | Reutilizar (arquivo + função) | Criar do zero |
|---|---|---|
| Intake / validação | `nash_studio.py: intake()`, `detect_format()`, `file_info()`, `to_work_wav()` | Nada (só estender p/ upload Worker quando D1/D4 — fora do Tier 0). |
| Análise base | `audio_analysis.py: analisar()`, `primeiro_onset_forte()` | Classificação por conteúdo, VAD, estrutura, fase/mono, mascaramento (G2–G6) — novos módulos sobre `analisar()`. |
| Análise por banda / fidelidade | `projects/disshavoc/master-beat-lock/measure.py: band_energy()`, `band_energy_window()`, `loudnorm()`, `measure()` | Comparador A/B/C genérico (hoje o teste de fidelidade foi script ad hoc da missão MASTER BEAT LOCK, não uma função reutilizável). |
| Cadeia vocal | `nash_studio.py: VOCAL_CHAINS_FFMPEG`, `vocal_chain_filter()`, `apply_vocal_chain()`; `sessions/disshavoc-vocal/work/treat_vocal.py: dry_chain()`, `tune_lv2file()`, `measure_lag_samples()`, `compensate_latency()`, `gap_rms_dbfs()` | Integração da afinação + latência no pipeline principal (G9); decisão automática de qual cadeia/parâmetro usar (G7). |
| Efeitos criativos (throws, reverb, reverse, pitch doubles, lo-fi, stutter) | `projects/disshavoc/vocal-chaos/work/build_stems.py: delay_throw()`, `conv_reverb()`, `conv_revverb()`, `ffmpeg_seg()`, `make_ir()`, `place()`, `pan_stereo()` | Parametrização por perfil/BPM (hoje os tempos 138 BPM e os momentos estão hard-coded no script); biblioteca de FX reutilizável em vez de script por música. |
| Mix / balanço | `nash_studio.py: mixar()`, `gain_db_for_rms()`; `projects/disshavoc/vocal-chaos/work/mix_master.py: sidechain_duck()` | Decisão de ganhos por perfil + mascaramento (G6/G7); sidechain via `sidechaincompress` do FFmpeg como alternativa ao numpy (avaliar). |
| Master | `nash_studio.py: masterizar()`, `exportar_mp3()`; `mix_master.py: loudnorm_measure()` + correção de overshoot por trim | Nada no mecanismo; só o gate (G14) para barrar TP fora do teto. |
| Alinhamento / tempo | `nash_studio.py: alinhar()` (atempo + onset) | Time-stretch de qualidade: usar o filtro FFmpeg `rubberband` (já presente) no lugar de `atempo` p/ voz; `pyrubberband` só com D-INST (G10). |
| Medição / QC | `nash_studio.py: medir_loudness()`, `medir_pico()`, `medir_arquivo()`, `avaliar_mix()`; `measure.py` (ver acima) | `qc.py` com checklist F1–F16 e gate eliminatório (G14). |
| Perfil sonoro | `ai-producer/SMOKY-SOUND-SIGNATURE.md` (§4 = referências medidas; D1–D6 = decisões do dono) — como **dados de referência lidos pelo motor** | Leitor do perfil em código + comparação medição×perfil (passo 3 da Fase C); versionamento executável (G15). |
| Referências externas | `rapid-mix-engine/references/README.md` (regras de honestidade) | `index.json`, `template-mapa.md`, `analise-vocal.md`, `mapa-disshavoc.md` (G18) — e só depois, perfis em `profiles/`. |
| Beat (geração/render) | `beats/nash-plug-jovemdex-142/build_plug_beat.py` + `.mmp` (LMMS); `projects/disshavoc/beat/mix.py` + `mix_config.json` (existentes; conteúdo do `mix.py` não lido aqui) | Nada p/ o rapid engine — beat generation é frente separada; o rapid engine recebe o beat pronto e **não o reconstrói** (NASH-BEAT-FIDELITY §2.1). |
| Saturação / reverb de qualidade | `tap_tubewarmth` / `tap_reverb` (LADSPA, instalados — R20); filtro FFmpeg `rubberband` (R18) | Testes A/B medidos (PLANO-FASES D1/D2); `pedalboard` só com D-INST. |

---

## 5. Riscos e bloqueios honestos

1. **D-INST pendente (bloqueio formal).** Autorização para instalar pacotes gratuitos no venv
   (`pedalboard`, `pyrubberband`, `onnxruntime` + modelo Demucs ONNX) — registrada em
   `ai-producer/AUDITORIA-ARQUITETURA.md` §6 e `ai-producer/PLANO-FASES.md` §10. Instalar é
   mudança no ambiente e espera o aval do dono, mesmo sendo gratuito. **Verificado nesta
   auditoria:** `import pedalboard` → `ModuleNotFoundError`; `import pyrubberband` →
   `ModuleNotFoundError`; `import onnxruntime` → `ModuleNotFoundError` (venv, Python 3.12.3).
   Sem D-INST, G11–G13 só avançam pelas vias sem instalação (`tap_tubewarmth`/`tap_reverb`,
   filtro `rubberband` do FFmpeg).
2. **v4 em andamento — NÃO TOCAR.** `sessions/disshavoc-vocal/v4/` existe e `v4/work/` já
   contém trabalho ativo (`mix_v4.py`, `diagnose_v4.py`, `beat_v4_f32.wav`,
   `mix_premaster_v4_f32.wav`, `diagnose_v4.json`, `onset_check*.py`, `bass_onsets*.py`).
   Esta auditoria só listou os nomes; nenhum arquivo de v4 foi lido, modificado ou executado.
3. **O rapid engine não existe ainda — risco de recomeço.** Quem for construir a frente 2
   precisa partir deste mapa (§4) e não reescrever `nash_studio.py`/`treat_vocal.py`/
   `build_stems.py`/`mix_master.py`: são ~1.800 linhas provadas com áudio real. Duplicar
   cadeia vocal ou master é o erro a evitar (a FASE 1 já documentou o reuso como princípio).
4. **FLEX→Sakura (limite de fidelidade, não resolvível de graça).** Os 5 timbres FLEX do
   DissHavoc viraram Sakura no render LYNX — documentado em
   `projects/disshavoc/master-beat-lock/RELATORIO-MASTER-BEAT-LOCK.md` §7. Nenhuma ferramenta
   gratuita abre packs FLEX criptografados; fidelidade perfeita de timbre só com export do
   FL Studio no PC do dono. O rapid engine **não deve prometer** timbre FLEX exato.
5. **Overshoot de true peak na master (conhecido, com workaround).** O `loudnorm` do FFmpeg 8
   processa a 192 kHz e o `aresample` de volta p/ 44,1 kHz pode subir o TP ~+0,16 dB
   (MASTER BEAT LOCK §5.1; `upsample=false` não existe neste build). Workaround provado:
   trim final após o `aresample` (implementado em `mix_master.py` e na missão MASTER BEAT
   LOCK). Qualquer novo caminho de master precisa replicar a verificação + trim.
6. **Classificação por nome é frágil; classificação por conteúdo não existe.** Até G2 ser
   feito, qualquer automação que dependa de "o que é este arquivo" herda o erro de
   `tipo_pelo_nome()`. O pipeline de decisão (G7) **deve parar e pedir ao humano** quando a
   classificação for incerta — nunca inventar (regra da Fase C).
7. **Banco de referências descreve arquivos que não existem (G18).** O README da frente 3
   afirma a existência de `index.json`/`mapa-disshavoc.md` etc. Se a frente 3 (ou outra)
   construir perfis lendo esses arquivos, vai falhar. Corrigir o README ou criar os arquivos
   antes de qualquer perfil derivar deles.
8. **LYNX não verificado nesta auditoria.** O render LYNX é central p/ o beat oficial
   (MASTER BEAT LOCK Ω), mas o binário não está no PATH desta sessão e seu caminho de
   instalação não foi conferido aqui — os renders anteriores estão documentados no relatório
   da missão (§3), não re-validados. Antes de depender do LYNX no rapid engine, verificar
   onde vive o binário e se roda.
9. **Escuta humana continua sendo o gate final.** Nenhuma métrica desta auditoria mede
   "soa bem". Clareza, inteligibilidade e qualidade geral não têm limiar objetivo (PLANO-FASES
   F1/F2/F16) — o ouvido do dono decide. O rapid engine pode ser rápido, mas não pode
   aprovar sozinho o que só escuta aprova.
10. **Divergência de `report.json` da sessão vocal (não re-verificada).** Ver G19(a): se a
    frente 2 for consolidar relatórios, resolver primeiro (PLANO-FASES A1) — um rapid engine
    que lê `report.json` errado herda o erro.

---

## 6. Resumo — o que a frente 2 (construção) recebe

- **Base sólida e pronta p/ reuso:** pipeline FASE 1, cadeia vocal aprovada com afinação +
  latência medida, vocal-chaos (FX criativos + sidechain numpy), medição por banda +
  fidelidade A/B/C, master dual-pass com correção de TP, perfil SMOKY v1.0 (documento),
  padrões oficiais (documento), beat plug LMMS, ambiente verificado (FFmpeg 8.1.2,
  venv com librosa/pyloudnorm/numpy/scipy/soundfile, lv2file + x42-autotune, TAP LADSPA).
- **A construir, em ordem (PLANO-FASES):** A (higiene: A1/A6) → B (analyzer v2: G2–G6) →
  C (pipeline de decisão: G7) → D (motor: G10–G13, com/sem D-INST) → E (aprendizado: G15) →
  F (QC gate: G14) → G (entrega) → H (NL + 8 perfis: G8). Nada disso existe em código hoje.
- **Bloqueios externos:** D-INST (instalações), v4 em andamento (não tocar), D1/D4
  (Worker/R2 — fora do caminho crítico), export FL do dono (timbre FLEX exato).

*Fim da auditoria. Tudo o que é afirmado como "real" tem caminho de arquivo ou comando
verificado nesta sessão; o resto está marcado [RELATÓRIO] ou "só plano".*
