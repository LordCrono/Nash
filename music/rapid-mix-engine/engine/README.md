# NASH RAPID MIX ENGINE — engine/

Pipeline rápido: vocal + beat → música finalizada, com META de até 10
minutos de processamento ativo. R$ 0, FFmpeg 8 + Python/librosa/pyloudnorm
+ plugins LV2 gratuitos do ambiente. Nada pago, sem cracks.

## Uso

```bash
cd ~/workspace/nash-music-studio
.venv/bin/python rapid-mix-engine/engine/rapid_mix.py \
  --vocal <vocal.wav> --beat <beat.wav> \
  [--v1 <vocal1 tratado.wav> --v2 <vocal2 tratado.wav> --v3 <vocal3 tratado.wav>] \
  [--profile approved|melodic-trap|...] [--design none|rapid|full] \
  [--bpm 138] --out <dir> --name <nome>
```

- `--vocal`: vocal já tratado (ex.: vocal-mix aprovado) OU cru — se o
  vocal for cru, a cadeia aprovada precisa ser aplicada antes (treat_vocal.py);
  o engine NÃO aplica a cadeia de tratamento por conta própria (ainda —
  ver "Limites").
- `--v1/--v2/--v3`: as três faixas tratadas separadas, usadas como fonte
  dos doubles (telefone, agudo, grave, lo-fi, shimmer). Se ausentes, o
  design usa o vocal-mix como fonte (fallback, registrado no relatório).
- `--profile`: perfil vocal (ver `presets.py`). `approved` = cadeia do
  NASH VOCAL SIGNATURE v1.0 (o único validado por escuta do dono).
- `--design`: `none` (só lead), `rapid` (3 momentos: M1, M6, M10),
  `full` (10 momentos provados da DissHavoc).
- `--bpm`: BPM do projeto. Se ausente, usa o medido no beat (librosa,
  ±2 BPM). Para a DissHavoc, o BPM real é 138 (do .flp) — passar explícito.

Saída: bundle completo (WAV final 24-bit, MP3 320k, mix sem master,
bus vocal, beat usado, stems, originais com SHA, work/, RELATORIO.md,
report.json, timings.json).

## Módulos

| Módulo | Papel | Reutiliza |
|---|---|---|
| `rapid_mix.py` | Orquestrador CLI com timers por etapa | tudo abaixo |
| `analyzer_v2.py` | Análise B1–B6 (classificação, VAD, estrutura, fase, bandas, mascaramento) | `audio_analysis.analisar()` (Audio Notebook) |
| `producer.py` | Decisão (Fase C): regras R1–R8 + base do perfil | SMOKY SOUND SIGNATURE (D4/D5) |
| `presets.py` | Cadeia aprovada + 8 perfis artísticos (deltas) | NASH VOCAL SIGNATURE v1.0 |
| `vocal_design.py` | Vocal design parametrizado (full/rapid/none) + derive_moments() | builders de `vocal-chaos/work/build_stems.py` (importados, não copiados) |
| `qc.py` | Gate de 16 itens (Fase F), 6 eliminatórios | loudnorm / ebur128 / astats |
| `learn.py` | Registro de aprendizado append-only (Fase E) | — |
| `bundle.py` | Bundle de entrega + relatório (Fase G) | — |

## Decisões de reuso (com prova)

1. **Master: loudnorm dual-pass LINEAR, sem HP 30 Hz e sem compressor.**
   `nash_studio.masterizar()` NÃO é reutilizado no master final, porque
   ele aplica highpass 30 Hz + compressor antes do loudnorm — e o HP 30 Hz
   foi PROVADO destrutivo no 808 de 33 Hz (MIX & MASTER PRESERVATION:
   HP 30 Hz → TP +0,15 dBTP, sub 65,32% → 55,53%). O master do engine é
   só ganho global + loudnorm linear (mesma abordagem do vocal-chaos e do
   MASTER BEAT LOCK). `masterizar()` segue válido para o contexto original
   dele (material sintético da FASE 1), não para o beat da DissHavoc.
2. **Design: builders do vocal-chaos importados, não copiados.**
   `vocal_design.py` importa `build_stems` e parametriza os momentos.
   Os temporários do vocal-chaos são redirecionados para o work da sessão
   (`bs.W = work`) — nada é escrito no diretório da missão vocal-chaos.
3. **Classificação por conteúdo, não por nome de arquivo.**
   `analyzer_v2.classify()` usa banda vocal (250 Hz–4 kHz, graduada) e
   sub (20–60 Hz) como discriminadores principais, calibrados nos
   arquivos reais da DissHavoc (vocal-mix: 86,0% banda vocal, 0,0% sub;
   beat: 9,7% banda vocal, 65,3% sub). Synths com pitch imitam f0/centroide/
   sibilância — por isso esses têm peso menor. `musica_completa` só quando
   v_score ≥ 0,6 E i_score ≥ 0,6.
4. **VAD rápido (ZCR), sem segundo YIN.** O YIN já roda em `analisar()`;
   o VAD usa energia + taxa de cruzamento por zero. Mais rápido
   (vocal 22,4 s → 16,0 s; beat 19,0 s → 10,4 s) e suficiente para
   localizar frases e pausas. É aproximação — validar por escuta.

## Limites honestos (não escondidos)

- O engine NÃO aplica a cadeia vocal aprovada a um vocal cru ainda:
  ele recebe o vocal já tratado (vocal-mix) e trabalha a integração +
  design + master. A integração do `treat_vocal.py` (afftdn + x42-autotune
  + latência) como etapa do pipeline é o próximo passo (Fase D).
- `derive_moments()` é heurística: na validação da DissHavoc encontrou
  6 momentos candidatos, dos quais 2 alinham com os provados (interlúdio
  e cauda). Não substitui os momentos provados — é ponto de partida para
  músicas novas, a validar por escuta.
- Os 8 perfis artísticos são deltas definidos, PENDENTES de validação
  por escuta do dono (só `approved` é validado).
- Sem separação de stems (Demucs) e sem reverb de qualidade integrado
  (tap_reverb foi testado e abandonado no vocal-chaos) — dependem de
  D-INST (autorização pendente do dono).
