# FRAMEWORK DE ANÁLISE VOCAL — NASH90s / RAPID MIX ENGINE Ω

**Status:** v1.0 — 2026-12-10.
**Uso:** framework de análise profunda dos vocais, aplicado a cada referência do banco (`index.json` / `mapa-<slug>.md`). Também é o roteiro da escuta estruturada (estado OUVIDA) e da medição (estado MEDIDA).
**Documentos irmãos:** `template-mapa.md` (onde os resultados vão parar), `standards/NASH-VOCAL-SIGNATURE.md` (cadeia vocal aprovada e métricas de aceitação), `ai-producer/SMOKY-SOUND-SIGNATURE.md` (perfil sonoro do dono).

---

## 0. Regras de rótulo (valem para todo o framework)

Toda afirmação produzida por este framework carrega um rótulo obrigatório:

- **[OUVIDO]** — identificado pela audição (citar trecho/tempo quando possível).
- **[MEDIDO]** — número obtido por ferramenta, com método e fonte.
- **[HIPÓTESE]** — inferência de engenharia, com incerteza declarada.
- **[TESTAR]** — precisa ser testado; evidência insuficiente para afirmar.

Sem evidência: **"—"** com o motivo. Nunca inventar.

---

## 1. Voz principal

### 1.1 Timbre e textura

| Campo | O que observar | Rótulo |
|---|---|---|
| Timbre geral (grave / médio / agudo; escuro / claro) | Ouvir o corpo da voz: onde está a energia — médios-graves (250–500 Hz) ou presença (2–4 kHz)? | [OUVIDO] / [MEDIDO] |
| Textura (áspera / lisa / nasal / rouca / encorpada / fina) | Descrever a superfície da voz; notar mudanças ao longo da faixa. | [OUVIDO] |
| Articulação / inteligibilidade | As palavras são claras ou a voz é mais textura que letra? Consoantes cortadas ou marcadas? | [OUVIDO] |
| Registro | Falado / rimado / cantado / misto — e onde muda. | [OUVIDO] |
| Faixa de pitch (f0 mediana, mín–máx) | Medir por YIN ou equivalente numa janela representativa; registrar método e janela. | [MEDIDO] |
| % de quadros vozeados | Medir; rap falado tende a 100% vozeado com desvio-padrão de pitch alto (~1000 cents). | [MEDIDO] |

### 1.2 Presença e posição na mix

| Campo | O que observar | Rótulo |
|---|---|---|
| Voz à frente / equilibrada / enterrada sob o beat | Comparar presença vocal (2–4 kHz) com o nível do beat/sub. | [OUVIDO] / [MEDIDO] |
| Presença vocal absoluta (banda 2–4 kHz, dBFS) | FFT/Parseval na mix final; comparar com referência (DissHavoc: −39,58 dBFS na MixMaster_4). | [MEDIDO] |
| Corpo vocal (bandas 250–500 Hz e 500–1000 Hz, dBFS) | Idem; comparar com referência (DissHavoc MM4: 250–500 Hz −27,44 dBFS; 500–1000 Hz −34,40 dBFS). | [MEDIDO] |
| Correlação voz crua vs. mix final | Se houver vocal isolado: correlação cruzada indica se a voz está à frente (alta) ou enterrada (baixa — DissHavoc: 0,0051). | [MEDIDO] |

### 1.3 EQ / compressão / saturação perceptíveis

| Campo | O que observar | Rótulo |
|---|---|---|
| EQ perceptível (corte de graves? presença levantada? ar?) | Ouvir; confirmar por banda quando houver vocal isolado. Parâmetros exatos de EQ do artista **não são identificáveis** do estéreo final — registrar "—" se for o caso. | [OUVIDO] / [HIPÓTESE] / — |
| Compressão perceptível (voz nivelada? transientes achatados?) | Ouvir a dinâmica da voz entre frases fortes e fracas. Não afirmar ratio/threshold sem evidência. | [OUVIDO] / [HIPÓTESE] |
| Saturação / distorção | Voz limpa ou com grit / saturação intencional? Onde aparece? | [OUVIDO] |
| De-esser / controle de sibilância | Sibilância marcada ou controlada? Medir % de sibilância se houver vocal isolado (regra da FASE 1: < 35% = de-esser estático). | [OUVIDO] / [MEDIDO] |

### 1.4 Pitch / formant

| Campo | O que observar | Rótulo |
|---|---|---|
| Correção de afinação (natural / leve / marcada / robotizada) | Ouvir transições de nota; correção leve (corr ~0,7, referência Nash) vs. efeito T-Pain. | [OUVIDO] |
| Medição de afinação (mediana |desvio|, % dentro de ±50 cents) | Medir com a escala estimada (nunca assumir a escala — medir antes). Referência Nash aprovada: mediana |desvio| 32,5/34,1/29,8 cents; dentro de ±50 cents 70,2%/69,4%/71,2%. | [MEDIDO] |
| Formant / caráter (voz natural ou deslocada?) | Mudança de formant perceptível (voz mais grave/aguda que o natural)? | [OUVIDO] / [HIPÓTESE] |
| Escala / tom | Estimar por chroma (vocal isolado e mix); registrar confiança. Referência DissHavoc: vocal → Lá menor (conf. 0,619); mix → C maior (conf. 0,711) — modo inconclusivo por chroma. | [MEDIDO] |

### 1.5 Quantidade de efeitos e voz seca vs. processada

| Campo | O que observar | Rótulo |
|---|---|---|
| Voz seca vs. processada (proporção percebida) | A voz soa próxima/seca ou distante/molhada? | [OUVIDO] |
| Quantidade de efeitos (nenhum / leve / moderado / pesado) | Contar efeitos audíveis simultaneamente por trecho. | [OUVIDO] |
| Ruído de fundo / room tone | Silêncio limpo ou respiração/sala audível? Medir RMS da intro (0,2–1,0 s) se houver vocal isolado. Referência Nash: −69,1 / −59,5 / −69,2 dBFS. | [OUVIDO] / [MEDIDO] |

---

## 2. Vocal design (camadas e construção)

| Campo | O que observar | Rótulo |
|---|---|---|
| Doubles (voz dobrada) | Há dobra da lead? Em que trechos? Mesma performance ou take diferente? | [OUVIDO] |
| Ad-libs | Onde entram? São improvisados, gritos, frases curtas, risadas? Pan e nível relativos à lead. | [OUVIDO] |
| Backing / harmonizações | Há vozes de apoio harmonizando? Em que intervalos? Só no refrão ou em toda a faixa? | [OUVIDO] |
| Camadas graves / agudas | Camadas abaixo/acima da lead (oitava? uníssono grave? falsete?) — onde aparecem? | [OUVIDO] |
| Mudanças de textura entre seções | A voz muda de textura no refrão vs. verso (mais agressiva? mais suave? mais processada?) | [OUVIDO] |
| Respostas / dobras (call & response) | A lead "responde" a si mesma? Em que momentos? | [OUVIDO] |
| Pans das camadas | Camadas no centro ou abertas (±0,25, referência Nash)? Largura estéreo do vocal. | [OUVIDO] / [MEDIDO] |
| Ganhos relativos (lead vs. camadas) | Medir RMS por camada se houver stems; senão, estimar por audição. Referência Nash: lead alvo RMS −18 dBFS; camadas −22 dBFS. | [MEDIDO] / [OUVIDO] |

---

## 3. Efeitos

Para cada efeito: **onde aparece (trecho/tempo), em qual camada, com que intensidade, e se é o único efeito naquele momento** (regra de separação: um momento para cada efeito).

| Efeito | O que observar | Rótulo |
|---|---|---|
| Delay | Tempo (ms) — é musical (calculado para o BPM)? Feedback e wet percebidos. Referência Nash: 217 ms = semicolcheia a 138 BPM, feedback 0,30, wet 0,12, só nas camadas. | [OUVIDO] / [MEDIDO] / [HIPÓTESE] |
| Reverb | Tamanho percebido (curto / médio / longo), wet. Referência Nash: só no lead, `aecho` 60\|120 ms, wet 0,15. | [OUVIDO] / [HIPÓTESE] |
| Delay ping-pong | O eco alterna L/R? Em que trecho? | [OUVIDO] |
| Reverse reverb | Reverb reverso antes de entradas (swell)? Onde? | [OUVIDO] |
| Chorus / flanger / phaser | Modulação audível na voz? Em que trecho e com que intensidade? | [OUVIDO] |
| Filtros (HP/LP, automação de corte) | Voz filtrada (telefone, rádio, submersa) em algum trecho? O filtro abre/fecha ao longo da música? | [OUVIDO] |
| Stutter / glitch | Repetição cortada de sílaba/palavra? Onde? | [OUVIDO] |
| Automações de efeito | Wet, tempo ou mix mudando dentro da faixa (throws no fim de frase, antes de viradas)? | [OUVIDO] |

**O que NÃO afirmar sem evidência:** marca/modelo de plugin, valores exatos de tempo/wet/feedback, parâmetros de EQ/compressor. Se não for identificável, o campo fica "—".

---

## 4. Arranjo vocal (efeitos por seção)

Preencher uma linha por seção presente na faixa. Registrar **como os efeitos mudam** entre seções — não basta listar efeitos; o arranjo é a variação.

| Seção | Voz (lead/camadas) | Efeitos ativos | O que muda em relação à seção anterior |
|---|---|---|---|
| Intro | — | — | — |
| Verso | — | — | — |
| Pré-refrão | — | — | — |
| Refrão | — | — | — |
| Ponte | — | — | — |
| Drops / viradas | — | — | — |
| Finalização / outro | — | — | — |

Perguntas-guia por seção:
- A voz entra seca ou processada?
- O reverb/delay aumenta no refrão e some no verso (ou o contrário)?
- Há drops de voz (corte total) em algum momento? Onde e por quê?
- A finalização é a cappella, fade, corte seco, ou tudo junto?
- A textura da voz muda (mais agressiva no refrão, mais íntima no verso)?

---

## 5. Checklist executável (por referência)

### 5.1 Escuta estruturada (estado OUVIDA)

- [ ] Ouvir a faixa completa, sem interrupção, uma vez (impressão geral).
- [ ] Ouvir de novo anotando por seção (§4) — intro, verso, pré-refrão, refrão, ponte, drops, outro.
- [ ] Identificar lead vs. camadas (§2) — quantas vozes, onde entram.
- [ ] Mapear efeitos por trecho (§3) — qual efeito, onde, em qual camada.
- [ ] Anotar timbre/textura/presença da voz principal (§1) com [OUVIDO] e trecho/tempo.
- [ ] Registrar a fonte legal do áudio e a data da escuta.

### 5.2 Medição (estado MEDIDA)

Ferramentas: FFmpeg (loudnorm, medição de pico/RMS), librosa/pyloudnorm (LUFS, espectro, YIN), correlação cruzada — as mesmas usadas em `RELATORIO-REFERENCIA.md`. R$ 0.

- [ ] LUFS integrado / TP / LRA / pico / RMS / crest / clipping — método: ffmpeg loudnorm + computação direta.
- [ ] Energia por banda (%) e níveis absolutos por banda (dBFS RMS) — método: FFT/Parseval. Bandas: 20–60, 60–120, 120–250, 250–500, 500–1000, 1–2k, 2–4k, 4–8k, 8–16k Hz.
- [ ] Correlação L×R, RMS L/R, pico da soma mono — método: Pearson por canal.
- [ ] Perfil por segundo (RMS por bloco) — identificar outro, drops, seções.
- [ ] BPM e tom/escala — método: evento de tempo do projeto (se houver) ou estimativa; chroma com confiança.
- [ ] Pitch vocal (f0 mediana, % vozeado, mediana |desvio|, % dentro de ±50 cents) — só com vocal isolado ou stem.
- [ ] Ruído da intro (RMS 0,2–1,0 s) — só com vocal isolado.
- [ ] Primeiro/último som > −40 dBFS; duração total; cauda (a cappella? fade? corte?).
- [ ] Registrar método, ferramenta, janela e data de cada medição. Medição sem método não vale.

### 5.3 Campos de medição (copiar para o mapa)

| Métrica | Valor | Método | Fonte / data |
|---|---|---|---|
| LUFS integrado | — | — | — |
| True peak (dBTP) | — | — | — |
| Pico (dBFS) | — | — | — |
| RMS (dBFS) | — | — | — |
| LRA | — | — | — |
| Crest factor (dB) | — | — | — |
| Clipping (amostras) | — | — | — |
| Correlação L×R | — | — | — |
| Sub 20–60 Hz (% / dBFS) | — | — | — |
| Presença 2–4 kHz (dBFS) | — | — | — |
| Agudos > 8 kHz (%) | — | — | — |
| BPM | — | — | — |
| Tom / escala (confiança) | — | — | — |
| f0 mediana (Hz) | — | — | — |
| Afinação — mediana |desvio| (cents) | — | — | — |
| Afinação — dentro de ±50 cents (%) | — | — | — |
| Ruído da intro (dBFS) | — | — | — |
| Duração / último som | — | — | — |

---

## 6. Comparação com os padrões aprovados

Todo mapa pronto compara a referência com os padrões vigentes (quando houver medição equivalente):

| Padrão | O que comparar |
|---|---|
| `standards/NASH-VOCAL-SIGNATURE.md` (§7) | Ruído da intro, afinação, latência, LUFS/TP do vocal-mix e da final. |
| `ai-producer/SMOKY-SOUND-SIGNATURE.md` (§4) | Sub 20–60 Hz, presença vocal, correlação L×R, LRA/crest, LUFS/TP/píco da master. |

A comparação mostra **onde a referência converge e onde diverge** do som do dono e da cadeia aprovada — é isso que o motor aprende. Divergência não é erro: é informação.
