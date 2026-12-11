# MOSH v5 — RELATÓRIO DE PRODUÇÃO (padrão da bolha + timbres fiéis ao master)

**Data:** 2026-12-11 · **Projeto:** Mosh (Smoky), Rock/Trap · **BPM:** 118 · **Custo:** R$ 0
**Direção do dono (áudio, 04:47 -03):** o som está sem defeito e melhorando cada vez mais — mas os timbres precisam ficar fiéis à versão de referência (o master), sem continuar mexendo nos timbres dele; e o efeito de bolha (grave meio reverso, stem-8) está repetindo demais: na referência bate uma vez, fica em silêncio e depois bate de novo; na v4 bate em todo compasso, em sequência.
**Método:** só medição real — Python (numpy/scipy/soundfile/pyloudnorm BS.1770) + ffmpeg. Nenhum número inventado, nenhuma batida inventada.
**Originais e v1–v4:** intactos (SHAs re-verificados no início e no fim do build; `originaisIntactos: true` em `report.json`).

## 0. Entregas

| Arquivo | Formato | Duração | SHA-256 (prefixo) |
|---|---|---|---|
| `Mosh_final_v5.wav` | PCM 24-bit, 44,1 kHz, estéreo | 224,5 s | `bcb357b1d7e5…` |
| `Mosh_final_v5.mp3` | 320 kbps | 224,5 s | `0039d0792e3e…` |
| `AB_v4_v5.mp3` | 320 kbps, volume normalizado | 49,32 s | `23b0eaab8b48…` |
| `RELATORIO-v5.md` + `report.json` | medições completas (candidatos compasso a compasso) | — | — |
| `work/` | `build_mosh_v5.py` + intermediários (incl. `stem8_v5.wav`) | — | — |

**Final medido: LUFS −14,01 · TP −1,12 dBTP (banda aprovada [−1,5, −1,0]) · pico −1,40 dBFS · 0 amostras full-scale · QC PASS (5/5).**
A/B: v4 40,68–65,09 s → 0,5 s de silêncio → v5 40,68–65,09 s (o trecho do drop onde a bolha repetia), ganho linear medido p/ LUFS −14,0 no arquivo inteiro, TP −1,8 dBTP — volume normal, a diferença audível é só o padrão da bolha.

Nota de medição: LUFS/TP medidos com pyloudnorm (BS.1770) + true peak por oversampling 4×. Validação do método nos arquivos conhecidos: master −15,89 LUFS / TP +0,24 (referência conhecida: −15,9 / +0,23); final v4 −14,04 / −1,22 (relatório v4: −14,0 / −1,2). O `loudnorm` do ffmpeg travou nesta VM (>80 min sem concluir) e não foi usado; a masterização v5 é ganho linear medido + limiter −1,4 dBFS, a mesma arquitetura da v4.

## 1. A bolha — diagnóstico medido (o dono estava certo)

O stem-8 do render LYNX **não é o Boom escrito no .flp**: é um swell grave em crescendo (ataque reverso, textura de bolha) que, dentro de cada bloco, **repete a cada compasso** (período 2,034 s = 1 compasso a 118 BPM, reset de >30 dB no envelope). O .flp tem só **12 disparos escritos** do canal Boom (CH8), em pares espaçados: compassos 20, 24, 36, 40, 52, 56, 68, 72, 84, 88, 92, 96 (disparo no tempo 2 do compasso; o swell atinge o pico +3,27 s depois).

Picos principais do swell no stem-8 (envelope RMS 10 ms suavizado, > −15 dBFS):
- **Stem-8 original (v1–v4): 48 picos** — um por compasso dentro dos blocos (ex.: 44,96 · 46,99 · 49,03 · 51,06 · 53,09 · 55,13 · 57,16 · 59,20 s…).
- **Master dele:** nos mesmos instantes candidatos, a energia grave (45–250 Hz, janela de 0,35 s até o pico) só está presente nos disparos escritos. Mediana nos 12 disparos escritos: **−20,0 dBFS**; nos compassos extras **sem 808** (onde nada mascara): **−33,9 dBFS** — **13,9 dB abaixo**, ou seja, silêncio de bolha entre uma batida e outra, exatamente como o dono descreveu.
- **v4:** disparos escritos −22,5 dBFS e extras sem 808 **−22,4 dBFS** — a bolha batia igual em todo compasso, em sequência. Confirmado por medição.

## 2. Correção aplicada (só a bolha; nada mais foi mexido)

Reconstrução do stem-8 a partir do próprio material do render, sem inventar batida nenhuma:
- Para cada um dos 12 disparos escritos, fica **só o primeiro swell** (segmento de 3,42 s a partir do disparo: crescendo → pico em +3,27 s → vale do reset, fade-out de 80 ms no fim), extraído do início do bloco correspondente.
- Todos os ciclos extras entre disparos foram **mutados** (silêncio restaurado). Ganho do stem-8 mantido em **0 dB** (o nível que casava com o master desde a v3; o +4 dB da v2 não voltou).
- A troca foi feita sobre o `beat_mix_raw` da v4 subtraindo a contribuição antiga do stem-8 e somando a nova — **todo o resto do beat é o da v4, amostra a amostra**. Prova: a intro do beat v5 (0–40,68 s) é **bit-idêntica** à da v4 (diferença máxima 0,0; RMS da diferença em silêncio digital).
- Voz, efeitos aprovados (21 throws, 3 stutters, pitch-echo, 8 efeitos DissHavoc da v4), balanceamento rock ↔ trap, intro corrigida e calibração do beat (−15,24 dB, a mesma da v4): **preservados sem nova mexida**, conforme a direção de não degradar o que está melhorando.

### Padrão corrigido, provado por medição

Picos principais do swell no stem-8 v5: **12** — 44,96 · 53,09 · 77,50 · 85,64 · 110,04 · 118,18 · 142,59 · 150,72 · 175,13 · 183,26 · 191,40 · 199,53 s. Um por disparo escrito; entre eles, silêncio. (Cada swell tem um pico parcial em +1,74 s que faz parte da forma do crescendo — é o mesmo swell, não uma batida extra; os 24 picos de envelope a −30 dBFS são 12 pares parcial+principal.)

Energia grave 45–250 Hz na janela do pico (mediana; tabela completa compasso a compasso em `report.json`):

| Instantes | Master dele | v4 | v5 |
|---|---|---|---|
| 12 disparos escritos | −20,0 dBFS | −22,5 | −23,6 |
| Compassos extras sem 808 (n=11) | **−33,9** | −22,4 | **−31,4** |
| Todos os extras (n=35, inclui compassos com 808) | −27,3 | −20,8 | −23,8 |

Leitura honesta: nos compassos extras a v5 voltou para perto do silêncio do master (−31,4 vs −33,9 de mediana; na v4 era −22,4, batendo igual ao disparo). Nos disparos escritos a v5 fica ~3,6 dB abaixo da mediana do master nessa janela — o nível do stem não foi empurrado para compensar (fidelidade primeiro; o dono reclamou do padrão, não do nível, e o +4 dB da v2 já tinha passado do ponto). Os dois últimos disparos (compassos 92 e 96) também estão fracos no master dele (−38,9 e −35,9 dBFS na janela, seção final mais vazia) — foram mantidos porque estão escritos no .flp dele e presentes, ainda que fracos, na referência.

RMS do stem-8: −22,90 dBFS (original, 48 picos) → **−28,91 dBFS** (v5, 12 picos); pico do stem praticamente igual (0,978 → 0,976) — cada batida mantém a força, só parou de repetir.

## 3. Timbres — estado medido vs master (sem nova mexida, por direção do dono)

A v5 **não aplicou nenhum processamento novo de timbre**: piano, pluck, guitarras e wash estão exatamente como na v4 (intro do beat bit-idêntica, §2). O estado medido continua o da aproximação da v4 — documentado aqui para não vender aproximação como restauração:

| Métrica | LYNX cru | v4/v5 (aproximação) | Referência |
|---|---|---|---|
| Pluck espectro intro 60–250 Hz | 62,0% | 43,8% | master (janela c/ guitarras) 36,1% |
| Pluck 1–4 kHz | 5,7% | 12,2% | master 17,5% |
| Pluck centroide | 373 Hz | 527 Hz | master 1536 Hz (c/ guitarras) |
| Pluck fundamental (broadband) | 43,6% | 34,7% | original narrowband 11,1% (v3) |
| Piano decaimento mediano intro | −0,6 dB/250 ms | −4,5 dB/250 ms | piano real decai; master contaminado |
| Piano fundamental (intro / drop) | 69,6% / 77,6% | 77,1% (intro, broadband) | tom quase senoidal — não é piano |
| Piano 4–8 kHz | 0,2% | 0,7% | sem ataque de martelo p/ recuperar |
| Picos de ataque intro, beat inteiro | render LYNX 140 | 48 | master dele: 40 |
| Gap 8–16 kHz 10–14 s (wash) | render −42,3 dB | −65,9 dB | master −75,5 dB |

Verificação dos demais timbres contra o master: os samples (clap, hat, crash, hit metal, 808 Ouhboy, boom) são reproduzidos pelo LYNX a partir dos arquivos do projeto — timbre de origem intacto, só ganho/EQ de mix. Os timbres **trocados na conversão** continuam sendo os instrumentos: piano (FL Keys → preset genérico, o pior), pluck/pluck 2 (FL Studio Mobile MiniSynth Fifth/Underbit → preset genérico) e as duas guitarras (FL Slayer → set próprio do LYNX, sem picks/chords/glide originais). Nenhum nível de timbre trocado foi empurrado na v5 para compensar.

**O que ainda exige export do FL Studio para fidelidade exata:** piano, plucks e guitarras com os plugins originais (FL Keys/mda Piano, FL Studio Mobile, FL Slayer) só existem dentro do FL Studio. Com o material disponível (render/stems LYNX + master mixado), o teto é a aproximação medida acima — envelope e espectro próximos, corpo/ataque originais não recuperáveis. O dono só tem iPhone; o LYNX SHARE é a via gratuita e é ele quem troca esses timbres. Isso não é cobrado dele como tarefa fácil: é o limite técnico real, e a decisão de um dia exportar do FL (se tiver acesso a um PC) continua dele.

## 4. O que foi mantido (não degradar o que o dono aprovou)

- Voz intacta (mesmo `vocal_mix_v4`, sem re-tratamento, sem censura — conteúdo explícito intacto).
- Efeitos aprovados: 21 throws, 3 stutters, pitch-echo final + os 8 efeitos DissHavoc adaptados na v4.
- Balanceamento rock ↔ trap da v2–v4 e intro corrigida (lift +3,5 dB) — intro do beat bit-idêntica à v4.
- Master LUFS −14,01 / TP −1,12 dBTP / 0 clipping; duração 224,5 s.
- Outro em loop (196,36–204,50 s) mantido como na v1–v4, agora sobre o beat corrigido: o trecho repetido carrega a cauda do último swell escrito e silêncio — não volta a bater em todo compasso. A decisão do outro (loop vs trecho do master vs outro final) continua pendente do dono desde a v1.

## 5. Ressalvas honestas

1. **Piano/pluck/guitarras aproximados, não restaurados** (§3). Fidelidade exata de timbre exige export do FL Studio com os plugins originais.
2. Nos disparos escritos, a bolha da v5 mede ~3,6 dB abaixo da mediana do master na janela do pico (§2) — nível não empurrado por decisão de fidelidade; se o dono ouvir a batida fraca, é um ajuste de ganho isolado do stem-8, sem tocar no padrão.
3. Wash ainda ~10 dB acima do master no gap HF e ataques da intro 48 vs 40 do master — herdados da v4, sem nova mexida nesta versão.
4. Veredicto de escuta do dono pendente, como sempre — a medição prova o padrão; quem aprova o som é ele.

## 6. Decisões pendentes do dono

1. **Escuta da v5:** a bolha agora bate → silêncio → bate, igual à referência? O nível da batida está bom ou quer um pouco mais?
2. **Timbres:** aceita a aproximação atual, ou um dia exporta beat/canais do FL p/ fidelidade total?
3. **Outro:** manter o loop, colar o trecho do master (com o clipping dele), ou outro final?
