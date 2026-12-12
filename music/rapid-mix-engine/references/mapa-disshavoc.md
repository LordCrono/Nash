# MAPA DE REFERÊNCIA — DissHavoc / MixMaster_4 (Smoky)

**Status:** MAPA PRONTO — 2026-12-10.
**Único mapa do banco com conteúdo real.** Todos os números abaixo foram copiados de medições existentes — nada foi inventado.
**Fontes primárias:** `ai-producer/RELATORIO-REFERENCIA.md` (análise da primeira missão do AI Producer, 2026-12-10) e `ai-producer/SMOKY-SOUND-SIGNATURE.md` (perfil v1.0, aprovado pelo dono em 2026-12-10 20:29 -03).
**Regra de rótulos:** [OUVIDO] / [MEDIDO] / [HIPÓTESE] / [TESTAR] — nenhuma afirmação sem rótulo.

---

## 1. Identificação

| Campo | Valor |
|---|---|
| Artista | Smoky (o dono) |
| Música | DissHavoc ("Smoky - Hack") |
| Álbum / ano | — (projeto próprio; MixMasters datadas 03/10 e 06/10) |
| Fonte legal do áudio | Arquivo enviado pelo dono — e-mail 2026-12-10 19:48 -03, assunto "Dias Havoc Original mix master by Smoky", ZIP `Smoky-DISSHAVOC.zip` (249.493.088 B, SHA-256 `2b78f7b733075cb8d9b630e46f5805287b06b3e007c8fc15ca19fcdc30d5f571`), extraído em `projects/disshavoc/reference/` (70 arquivos) [MEDIDO] |
| Data da análise | 2026-12-10 |
| Analista | Primeira missão do AI Producer (coordenador) — análise por medição; a escuta que decide é a do dono |
| Estado | mapa_pronto |
| Arquivo de áudio local? | Sim — material do próprio dono, preservado em `projects/disshavoc/reference/` (originais nunca modificados). Nenhum áudio de terceiros neste banco. |
| Versão de referência | `Smoky - Hack - MixMaster_4.wav` — a mais recente (06/10 20:53), a mais pesada em sub, carregada de volta no projeto dentro do Edison; confirmada como final oficial pelo dono (D1) [MEDIDO] |
| SHA-256 da MixMaster_4 | `c8a1ffcf6eaf9aeb75511c8d8109c515a47a1d04994240e2642d4eb4e022dfe6` [MEDIDO] |

---

## 2. Estética vocal

- Rap falado/rimado (não canto melódico), com corpo nos médios-graves e articulação clara [MEDIDO — YIN, amostra de 8 takes: f0 mediana 166–402 Hz, 100% dos quadros vozeados; centróide mediano ~1840–1890 Hz].
- Voz misturada **abaixo do beat**: a voz não domina a mix; o 808 é o protagonista [MEDIDO — presença vocal (2–4 kHz) na MixMaster_4: −39,58 dBFS, 10,50 dB abaixo da final do Nash em termos absolutos; −5,38 dB em loudness compensado; correlação vocal1 crua vs. MixMaster_4 (30–90 s): 0,0051 — a voz está enterrada sob o beat].
- Corpo vocal nos médios-graves preservado: banda 250–500 Hz −27,44 dBFS — em loudness compensado, −0,43 dB em relação à final do Nash (≈ igual) [MEDIDO].
- Gravação em takes curtos (5–16 s), 65 takes, compostos em 3 faixas (lead + 2 camadas); todos dual-mono (65/65, L==R exato) — microfone mono em track estéreo [MEDIDO].
- Nível dos takes brutos: RMS médio −24,15 dBFS; pico máx −8,8 dBFS; atividade 53,6% dos quadros acima de −45 dBFS [MEDIDO].
- Tom/escala: vocal isolado → Lá menor (confiança 0,619); mix completa → C maior (confiança 0,711) — mesma armadura (relativos); o modo é inconclusivo por chroma [ESTIMATIVA].

---

## 3. Cadeia de processamento provável

> Só o que é identificável. Parâmetros não identificáveis a partir do estéreo final ficam "—".

| Elo | Identificado? | Detalhe |
|---|---|---|
| Redução de ruído | — | Não identificável do estéreo final. (Referência aprovada do Nash, não do dono: `afftdn nr=12 nf=-50`; ruído da intro após a cadeia Nash: −69,1 / −59,5 / −69,2 dBFS [MEDIDO — cadeia do Nash].) |
| Afinação / correção de pitch | — | Não identificável do estéreo final. (Referência aprovada do Nash: x42-autotune, correção 0,7, Lá menor; mediana \|desvio\| 46,0 → 32,5 cents; dentro de ±50 cents 53,7% → 70,2% [MEDIDO — cadeia do Nash].) |
| EQ | — | O `.flp` declara **Fruity Parametric EQ 2**, sem parâmetros legíveis pelo parse [MEDIDO — declaração de nome]. Valores: — |
| Compressão | — | Não identificável do estéreo final; parâmetros do Maximus/Fruity Limiter não legíveis pelo parse. |
| De-esser | — | Não identificável do estéreo final. |
| Saturação / distorção | — | Não identificável do estéreo final. |
| Presença / exciter | — | Não identificável do estéreo final. |
| Plugins declarados no `.flp` (nomes lidos) | [MEDIDO] | Edison, Fruity Limiter, Fruity Parametric EQ 2, Fruity Reeverb 2, Fruity Soft Clipper, Fruity Wrapper, Maximus. Em qual insert está cada plugin: — (exceto o Edison, confirmado no insert BEAT pela ordem dos eventos). |
| Inserts de mixer nomeados | [MEDIDO] | BEAT, BEAT L, BEAT R, REVERB, VOCAL. |

---

## 4. Efeitos e momentos de aplicação

| Efeito | Onde aparece | Intensidade percebida | Momento |
|---|---|---|---|
| Reverb | — (tempo/trecho não identificáveis do estéreo final) | — | [MEDIDO — existência] Insert de mixer **REVERB** + plugin **Fruity Reeverb 2** declarados no `.flp`. Tempo e wet: — |
| Delay | — | — | — (não identificável do estéreo final) |
| Delay ping-pong | — | — | [TESTAR] |
| Reverse reverb | — | — | [TESTAR] |
| Chorus / flanger / phaser | — | — | [TESTAR] |
| Filtros | — | — | [TESTAR] |
| Stutter / glitch | — | — | [TESTAR] |

**Regra de separação (padrão Nash aprovado):** reverb só no lead (`aecho` 60|120 ms, wet 0,15); delay só nas camadas (217 ms = semicolcheia a 138 BPM, feedback 0,30, wet 0,12) — um momento para cada efeito [MEDIDO — cadeia aprovada do Nash, `standards/NASH-VOCAL-SIGNATURE.md` §4]. Se a referência do dono segue ou quebra essa separação: — (valores do dono não identificáveis) [TESTAR — precisaria do vocal processado dele separado].

---

## 5. Estrutura de camadas

| Camada | Papel | Pan / posição | Tratamento distinto? |
|---|---|---|---|
| Lead (vocal1) | Voz principal | Centro (referência Nash: pan 0; alvo RMS −18 dBFS; ganho medido +6,44 dB) [MEDIDO — cadeia do Nash] | Reverb só no lead (cadeia Nash) [MEDIDO] |
| Camada 2 (vocal2) | Coro / camada | Referência Nash: pan −0,25; alvo RMS −22 dBFS; ganho medido −0,95 dB [MEDIDO — cadeia do Nash] | Delay só nas camadas (cadeia Nash) [MEDIDO] |
| Camada 3 (vocal3) | Coro / camada | Referência Nash: pan +0,25; alvo RMS −22 dBFS; ganho medido +1,84 dB [MEDIDO — cadeia do Nash] | Delay só nas camadas (cadeia Nash) [MEDIDO] |
| Doubles / ad-libs / backing / harmonizações | — | — | [TESTAR — não separados nos materiais recebidos; os 65 takes são a matéria-prima das 3 faixas consolidadas] |

- Correspondência takes → vocal1/2/3: take `_REC 13-53-25` aparece no vocal1 em 80,53 s (corr 0,4272); take `untitled 12-37-48` aparece em 118,88 s (corr 0,5689) — correlação moderada (não ~1,0) porque o vocal1 tem o processamento do insert VOCAL + comping/edição [MEDIDO]. A correspondência amostra a amostra não foi provada [TESTAR].
- Mudanças de textura entre seções: — (não medidas por seção nesta análise) [TESTAR].

---

## 6. Automação necessária

| Automação | Onde | O que muda |
|---|---|---|
| Ganho da voz | — | — [TESTAR] |
| Wet de reverb/delay | — | — [TESTAR] |
| Filtro | — | — [TESTAR] |
| Pan | — | — [TESTAR] |
| Pitch / formant | — | — [TESTAR] |
| Entradas / cortes (drops) | — | — [TESTAR] |
| Outro | [MEDIDO] | Blocos de RMS: 0–30 s −20,44; 30–90 s −19,64; 90–150 s −19,72; 150–198 s −21,88 dBFS — o outro (150–198 s) é ~2 dB mais quieto; a música tem um outro real, não um corte seco. |

---

## 7. Características da mixagem

| Aspecto | Valor / descrição |
|---|---|
| BPM | **138,000** [MEDIDO — evento de tempo do `.flp`, DWORD+28 = 138000; o `beat_track` do librosa falhou — 1 beat detectado, estimativa 136 não utilizável] |
| Tom / escala | Vocal: Lá menor (conf. 0,619); mix: C maior (conf. 0,711) — modo inconclusivo [ESTIMATIVA] |
| Peso do sub (20–60 Hz) | **56,40%** da energia total (full); 52,72% na janela "cheio" (c.48–56) [MEDIDO] |
| Sub absoluto | **−21,39 dBFS** (full); −21,51 dBFS (cheio) [MEDIDO] |
| 808 | Hit único a 33 Hz, 169 notas, key 60, vel. 128, truncado a 0,109 s; sample quase seno puro, 93,75% da energia em 20–60 Hz [MEDIDO — do diagnóstico + `.flp`]. Agressividade: crest 9,14 dB (baixo — 808 sustenido domina); a agressividade percebida vem do 808 sustenido + transientes preservados — o crest baixo indica densidade, não falta de punch [MEDIDO + ESTIMATIVA] |
| Kick | **Não existe kick drum no projeto original** — o grave é só 808 + PizziBass [MEDIDO] |
| Bateria | Percussiva e seca; rim −29,45; triangle −27,93; metal blip −29,03; shakers −26,44/−27,76 dBFS RMS bruto — todos 10–15 dB abaixo do 808 (−16,55 dBFS) [MEDIDO — stems brutos do diagnóstico] |
| PizziBass | 99,17% da energia em 120–250 Hz (fundamental quase pura) [MEDIDO] |
| Energia por banda (%) — full | 20–60: 56,40; 60–120: 12,51; 120–250: 10,30; 250–500: 14,01; 500–1000: 2,82; 1–2k: 1,86; 2–4k: 0,86; 4–8k: 0,73; 8–16k: 0,51 [MEDIDO — FFT/Parseval] |
| Níveis absolutos por banda (dBFS RMS) — full | 20–60: −21,39; 60–120: −27,93; 120–250: −28,78; 250–500: −27,44; 500–1000: −34,40; 1–2k: −36,21; 2–4k: −39,58; 4–8k: −40,29; 8–16k: −41,84 [MEDIDO] |
| Presença vocal (2–4 kHz) | −39,58 dBFS; 0,86% da energia [MEDIDO] |
| Agudos > 8 kHz | 0,51% da energia; −41,84 dBFS — contidos, não brilhantes [MEDIDO] |
| Espaço estéreo | Correlação L×R **0,9639** (full) / 0,9593 (cheio); RMS L −18,86 / R −18,78 dBFS (dif. 0,08 dB); pico da soma mono = pico estéreo (−9,76 dBFS) — mix quase mono, compatibilidade mono total [MEDIDO]. O projeto tem inserts BEAT L e BEAT R (beat roteado em L/R separados), mas o resultado é quase mono [MEDIDO]. |
| Dinâmica | LRA **2,40**; crest **9,14 dB**; 0 clipping [MEDIDO]. Energia densa e constante, sem picos de dinâmica [MEDIDO]. |
| Energia por seção (RMS por bloco) | 0–30 s: −20,44; 30–90 s: −19,64; 90–150 s: −19,72; 150–198 s: −21,88 dBFS [MEDIDO — perfil por segundo] |
| Evolução das versões (sub %) | MM7 (03/10): 50,16% → MM8: 43,34% → MM3 (06/10): 50,07% → **MM4: 56,40%** — o dono aumentou o sub na versão final; o RMS também subiu (−19,6 → −18,9 dBFS) [MEDIDO] |

---

## 8. Características da masterização

| Métrica | Valor | Método / fonte |
|---|---|---|
| LUFS integrado | **−19,12** | ffmpeg loudnorm, single-pass measure [MEDIDO] |
| True peak | **−8,57 dBTP** | idem [MEDIDO] |
| Pico | **−9,76 dBFS** | computação direta (maior \|amostra\|) [MEDIDO] |
| RMS | **−18,90 dBFS** | idem [MEDIDO] |
| LRA | **2,40** | loudnorm [MEDIDO] |
| Crest factor | **9,14 dB** | pico/RMS [MEDIDO] |
| Clipping (≥ 0,9999) | **0 amostras** | contagem direta [MEDIDO] |
| Duração / último som | 198,003 s; último som > −40 dBFS em **196,08 s**; ~1,9 s finais quase silêncio [MEDIDO] |
| Começo | Primeiro som > −40 dBFS em 0,0002 s — sem fade-in longo [MEDIDO] |
| Cauda | Sem cauda a cappella — tudo termina junto em ~196,1 s [MEDIDO] |
| Teto | As 4 versões têm pico idêntico −9,76 dBFS e LUFS entre −18,79 e −19,24 — teto consistente. Por que o pico é idêntico: teto fixo de limiter ou o mesmo pico do 808 — não dá para distinguir sem os parâmetros [HIPÓTESE — duas explicações possíveis, nenhuma confirmável] |
| Conflito registrado | O alvo do Nash (−14,0 LUFS / −1,0 dBTP) é **5,12 LU mais alto** que a master do dono. Decisão do dono (D4, 2026-12-10): usar o padrão Nash nas produções; o valor ~−19 LUFS permanece como referência do som dele [MEDIDO + decisão registrada] |

**Evolução das 4 MixMasters** [MEDIDO]:

| Versão | Data | LUFS | TP (dBTP) | LRA | Pico (dBFS) | RMS (dBFS) | Crest (dB) | Sub (%) | Sub abs. (dBFS) |
|---|---|---|---|---|---|---|---|---|---|
| MM7 | 03/10 21:12 | −19,22 | −8,83 | 2,90 | −9,76 | −19,60 | 9,84 | 50,16 | −22,60 |
| MM8 | 03/10 21:40 | −18,79 | −8,79 | 2,10 | −9,76 | −19,57 | 9,81 | 43,34 | −23,24 |
| MM3 | 06/10 20:44 | −19,24 | −8,80 | 3,00 | −9,76 | −19,58 | 9,83 | 50,07 | −22,59 |
| **MM4** | **06/10 20:53** | **−19,12** | **−8,57** | **2,40** | **−9,76** | **−18,90** | **9,14** | **56,40** | **−21,39** |

---

## 9. O que este mapa ensina ao Rapid Mix Engine

- **O sub nunca se sacrifica para ganhar loudness** [MEDIDO — MM4: sub 56,4%, +17,42 dB acima da final do Nash em loudness compensado]: balanço por RMS/LUFS, nunca por pico; uma só masterização; sem LP no 808 sem medir.
- **A voz se adapta ao beat, não o contrário** [MEDIDO — voz ~5 dB abaixo do balanço do Nash em loudness compensado]: intervenções na voz (EQ corretiva, dinâmica, automação); beat intacto.
- **Master com headroom, não para loudness** [MEDIDO — LUFS −19,12 / TP −8,57 / pico −9,76]: referência ~−19 LUFS (decisão D4: usar −14,0 do Nash nas produções).
- **Mix quase mono, centro firme** [MEDIDO — corr. L×R 0,9639; takes dual-mono 65/65]: 808 + lead no centro; largura só nas camadas (±0,25).
- **Energia densa e constante** [MEDIDO — LRA 2,40; crest 9,14 dB; outro −2 dB]: não "abrir" a dinâmica às custas do sub; outro mais quieto.
- **Nunca reconstruir o beat** [MEDIDO — correlação MM4 vs. reconstrução do Nash: 0,02]: só trabalhar com o render original; sem render, pedir — nunca reconstruir.
- **Referência por ouvido** [princípio do dono, 2026-12-10 19:57 -03]: o som final é a referência; sem stems não há tentação de reconstruir.
- **NÃO copiar:** os parâmetros de plugin do dono (não identificáveis — não existem neste mapa); a master ~−19 LUFS como alvo automático (decisão D4 manda usar −14,0); o balanço voz-abaixo-do-beat como padrão (decisão D5 manda usar a versão Nash, +1,5 dB, voz à frente).

---

## 10. Itens em aberto ([TESTAR])

- Parâmetros dos plugins do dono (EQ, compressor, limiter, Maximus, reverb — valores): precisaria dos parâmetros do projeto ou do vocal/beat processados separados — nenhum dos dois foi enviado.
- Em qual insert está cada plugin (exceto o Edison, confirmado no BEAT).
- O tratamento vocal do dono (EQ, compressão, afinação, de-esser, reverb/delay — valores): não identificável do estéreo final.
- A comparação A/B/C do beat (original vs. usado na mixagem vs. final): impossível sem o render do beat sozinho (decisão D2 pendente).
- Os timbres FLEX exatos (como soam os synths originais isolados): sem stems do beat, só dá para medir o conjunto (voz+beat).
- Se há diferença de arranjo entre o projeto do beat (HACK ORI, 12 canais) e o projeto da música completa (DISSHAVOC, 74 canais): não descartável, não confirmável sem o render do beat.
- Por que o pico é idêntico (−9,76 dBFS) nas 4 versões: teto fixo de limiter ou o mesmo pico do 808.
- A correspondência exata takes → vocal1/2/3 (amostra a amostra).
- O tom/modo (chroma inconclusivo: C maior vs. Lá menor).
- Mudanças de textura/efeitos por seção (não medidas por seção nesta análise).
- Julgamentos auditivos do coordenador: a análise foi por medição; não houve sessão de escuta do coordenador. A escuta que decide é a do dono.

---

## 11. Fontes

- `ai-producer/RELATORIO-REFERENCIA.md` — relatório completo da análise (medições, comparações, limites honestos).
- `ai-producer/SMOKY-SOUND-SIGNATURE.md` — perfil v1.0 (aprovado pelo dono em 2026-12-10 20:29 -03).
- `standards/NASH-VOCAL-SIGNATURE.md` — cadeia vocal aprovada (valores citados como referência do Nash, não do dono).
- `projects/disshavoc/reference/analise/` — `inventario.json`, `medicoes_parteA.json`, `medicoes_parteB.json`, `medicoes_parteC.json`, `loudnorm.json`, `flp_texts.json` (dados brutos das medições).
