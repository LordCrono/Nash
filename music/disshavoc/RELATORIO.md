# RELATÓRIO TÉCNICO — DissHavoc: tratamento do vocal + música final

**Música:** DissHavoc — **138 BPM** — **3:22,7 (202,708 s)**
**Data:** 2026-12-10 (noite, -03).
**Coordenador:** sessão vocal (chat "Testar o Nash").
**Custo:** R$ 0 — tudo local e gratuito (FFmpeg 8 + x42-autotune + lv2file).
**Status:** ✅ VOCAL TRATADO + MÚSICA FINAL ENTREGUE (voz + beat juntos).

---

## 1. Veredicto

O vocal foi tratado faixa a faixa e colado sobre o beat mixado — porque o
beat **já estava pronto** quando o tratamento terminou (mix do beat
concluída 19:03 -03 no chat principal, `LUFS -14,14 / TP -1,03 dBTP`).
A música final mede **LUFS -13,9 · true peak -1,8 dBTP · pico -2,20 dBFS ·
0 clipping**. Nenhum time-stretch, nenhum deslocamento de entrada: a
primeira palavra continua entrando exatamente onde estava (lag medido
**0 amostras** nas 3 faixas tratadas, ver §5).

## 2. Arquivos entregues

`~/workspace/nash-music-studio/sessions/disshavoc-vocal/`

| Arquivo | Tamanho | SHA-256 | Medição |
|---|---|---|---|
| `treated/Smoky - DISSHAVOC vocal1 treated.wav` | 35.717.848 B | `d0eae5c8…` | pico −5,69 dBFS · LUFS −20,5 · 0 clip |
| `treated/Smoky - DISSHAVOC vocal2 treated.wav` | 35.719.448 B | `e0a295b9…` | pico −0,65 dBFS · LUFS −17,1 · 0 clip |
| `treated/Smoky - DISSHAVOC vocal3 treated.wav` | 35.718.648 B | `235ceae2…` | pico −4,27 dBFS · LUFS −19,9 · 0 clip |
| `treated/vocal-mix.wav` | 35.757.766 B | `a3f78d52…` | pico −1,00 dBFS · LUFS −14,0 · TP −1,0 dBTP · 0 clip |
| `treated/vocal-mix.mp3` (320k) | 8.110.542 B | `a1056d12…` | — |
| `DissHavoc_final.wav` | 35.757.766 B | `528d141a…` | pico −2,20 dBFS · LUFS −13,9 · TP −1,8 dBTP · 0 clip |
| `DissHavoc_final.mp3` (320k) | 8.110.542 B | `28e22b98…` | — |
| `report.json` | 8.213 B | — | medições estruturadas (padrão FASE 1) |
| `RELATORIO.md` | — | — | este relatório |

Originais preservados e conferidos (SHA idênticos ao recebimento):
vocal1 `ceb7730b…`, vocal2 `a0a1b3ce…`, vocal3 `c49f13bf…` — nunca
sobrescritos. Beat usado **só como leitura**
(`DissHavoc_beat_mix_16bit.wav`, SHA `286f1006…`, 197,652 s) — não
re-mixado nem modificado. Ferramentas: `work/treat_vocal.py`,
`work/measure_pitch.py`.

## 3. O que foi feito em cada faixa

As 3 faixas são **dual-mono** (L==R exato, verificado) — o tratamento roda
em mono e o estéreo é a duplicação do mono nos dois canais. Cadeia única
para as 3 (mesma performance, mesma letra, mesmo tempo):

```
mono > afftdn nr=12 nf=-50 (ruído)
     > x42-autotune (Lá menor, corr 0.7) — ver §4
     > HP 80 Hz, −3 dB @ 300 Hz, −2 dB @ 900 Hz,
       compressor 4:1 (thr −18 dB, makeup +3 dB),
       de-esser estático −5 dB @ 6,5 kHz, presença +4 dB @ 5 kHz
     > compensação de latência (ver §5)
     > estéreo (L=R)
```

Perfil base: trap da FASE 1 (`nash_studio.py`). Sibilância medida
~12% nas 3 faixas (< 35%) → de-esser estático, pela regra da FASE 1.
Duração final de cada tratado = duração exata do original em amostras
(8.929.451 / 8.929.851 / 8.929.651 frames).

| Faixa | Papel | Ruído intro (0,2–1,0 s) | Afinação (mediana \|desvio\|, 30–90 s) | Dentro de ±50 cents |
|---|---|---|---|---|
| vocal1 | lead | −61,5 → **−69,1 dBFS (−7,6 dB)** | 46,0 → **32,5 cents** | 53,7% → **70,2%** |
| vocal2 | camada | −56,6 → **−59,5 dBFS (−2,9 dB)** | 48,4 → **34,1 cents** | 51,6% → **69,4%** |
| vocal3 | camada | −61,7 → **−69,2 dBFS (−7,5 dB)** | 43,2 → **29,8 cents** | 57,4% → **71,2%** |

## 4. Ruído — BM-800 + interface antiga

Medição honesta, duas métricas (elas medem coisas diferentes):

- **RMS do silêncio da intro (0,2–1,0 s, antes da primeira palavra):**
  é a medida direta do chiado estacionário. `afftdn nr=12` tirou
  **−7,6 / −2,9 / −7,5 dB** (vocal1/2/3). No trecho de teste (gap
  20,5–21,3 s do vocal1) a redução foi de **−11,5 dB**
  (−69,1 → −80,6 dBFS), com a voz intacta (pico 0,5245 → 0,524;
  LUFS −24,0 → −24,0; 0 clipping). `nr=20` tiraria −18,3 dB, mas
  aumenta o risco de artefato ("água" na voz) — ficou o `nr=12`,
  seguro e provado.
- **`noiseFloorDb` (método do Audio Notebook — mediana dos 20% de
  quadros mais silenciosos):** −51,1 → −50,2 · −42,5 → −40,7 ·
  −47,5 → −46,0. Ele **subiu** levemente — não é piora do ruído: o
  compressor (makeup +3 dB) e a presença (+4 dB) levantam o nível
  dos quadros quietos (respiração, room tone). O chiado estacionário
  caiu (medida da intro acima); o que subiu é o chão da sala
  amplificado junto com a voz. Efeito esperado da cadeia, registrado
  sem esconder.
- **Vocal2 é o mais ruidoso** (−42,5 dB de piso, o mais alto dos 3) e
  o que menos melhorou na intro (−2,9 dB): o ruído dele é menos
  estacionário (respiração/room), e o `afftdn` só tira o estacionário.
  Não foi forçado `nr` maior nele para não criar artefato.

Espectro do ruído (gap do vocal1): sem hum de rede (só 9% abaixo de
100 Hz); energia concentrada em 300 Hz–4 kHz (room tone + respiração).
O HP de 80 Hz tira o pouco grave que havia.

## 5. Afinação — x42-autotune (gratuito, open-source)

**Não é Auto-Tune Antares (pago) — nunca foi afirmado que é.** O caminho
gratuito usado é o **x42-autotune 0.8.11** (plugin LV2 de Robin Gareus,
versão do AT1 de Fons Adriaensen, licença GPL), rodado offline com o
**lv2file** (compilado do fonte, `~/workspace/nash-music-studio/build/`).
O pacote `x42-plugins` do Ubuntu já trazia o plugin (`fat1.lv2`) —
não foi preciso compilar o plugin, só o host. O filtro `lv2` do FFmpeg
8.1.2 **não aceita o URI do plugin** (o parser do grafo divide no `:` de
`http://`, mesmo escapado ou entre aspas — testado nas 3 formas); por
isso o `lv2file`.

Parâmetros (iguais nas 3 faixas): modo Auto, afinação 440 Hz, bias 0,5,
filter 0,1 (Med), **correção 0,7** (não total, para não robotizar o
rap), escala **Lá menor** (a estimativa de tom mais confiável — vocal1
Am, confiança 0,619; mediana de pitch ~214 Hz ≈ A3), fastmode off.

**Evidência (medida, não afirmada):** trecho de teste 20–50 s do vocal1
— mediana do |desvio| 44,4 → 34,2 cents; dentro de ±50 cents
55,8% → 70,8%. No teste final (janela 30–90 s, tabela §3) as 3 faixas
melhoraram de forma consistente (43–48 → 30–34 cents; ±50 cents
52–57% → 69–71%). É correção **leve**, adequada para rap (a voz é
majoritariamente falada/rimada, não cantada — o desvio-padrão de pitch
é ~1000 cents por natureza). Correção total (1,0) robotizaria a
entrega; 0,7 foi a escolha documentada.

## 6. Latência — o achado técnico da sessão

Os dois primeiros elos da cadeia **atrasam o áudio e ninguém compensa
sozinho**: medido por correlação cruzada no trecho 20–50 s do vocal1,
`afftdn` atrasa **1102 amostras (~25,0 ms)** e o x42-autotune via
lv2file atrasa **1056 amostras (~23,9 ms)**. Somados: **~49 ms** —
quase 1/9 de batida a 138 BPM. Sem correção, a entrada da voz andaria
49 ms para frente do beat (flam audível), violando o brief.

**Correção aplicada:** latência total medida por faixa
(2157 / 2158 / 2158 amostras = 48,9 ms), removida do início com
`atrim` e fim completado com silêncio até a duração exata em amostras.
**Verificação final nos arquivos entregues: lag 0 amostras nas 3
faixas** (correlação cruzada contra o original). Entrada e timing
intactos — primeira palavra em ~1,15 s, como gravado.

## 7. Reverb e delay — um momento para cada um

Como pedido: **nunca tudo junto**.

- **Momento do reverb — só o lead (vocal1):** send `aecho` 60|120 ms,
  wet 0,15. É o lead que ganha o espaço e a imersão.
- **Momento do delay — só as camadas (vocal2/vocal3):** `aecho`
  **217 ms = semicolcheia a 138 BPM**, feedback 0,30, wet 0,12. São
  as camadas que carregam o eco e a atmosfera ("outro universo").
- O delay de 217 ms (e não os 380 ms genéricos do perfil trap da
  FASE 1) é o valor musical correto para **esta** música a 138 BPM.

**Mix do vocal** (`treated/vocal-mix.wav`, pronta para colar no beat):
lead alvo RMS −18 dBFS (ganho +6,44 dB), camadas alvo RMS −22 dBFS
(ganhos −0,95 / +1,84 dB), pans 0 / −0,25 / +0,25 (constant-power).
Master loudnorm dual-pass: **LUFS −14,0 · TP −1,0 dBTP · pico
−1,00 dBFS · 0 clipping**. Duração 202,708 s — os 0,227 s a mais que
o vocal são a **cauda do delay** no fim (o último eco decaindo),
não mudança de tempo.

## 8. Música final — voz colada no beat

`DissHavoc_final.wav` (+ MP3 320k): beat mixado (só leitura) a 0 dB +
vocal-mix a **+1,5 dB** (voz levemente à frente do beat), offset **0**,
sem stretch. Master loudnorm dual-pass: **LUFS −13,9 (alvo −14,0) ·
true peak −1,8 dBTP (teto −1,0) · pico −2,20 dBFS · 0 clipping**.
Duração 202,708 s.

**Achado — a cauda a cappella:** o vocal tem voz de verdade até
~202,2 s (última amostra > −40 dBFS: 202,13 / 202,30 / 202,22 s),
mas o beat termina em **197,65 s** — e o próprio projeto `.flp`
termina em 195,65 s de compassos (`song_end_ticks` 43200). Ou seja: os
**últimos ~4,8 s da música final são só a voz, sem beat**. Não foi
cortado nada (cortar letra não é decisão do coordenador) e não foi
esticado nada. Opções para o dono: (a) manter como outro da voz;
(b) pedir a extensão do beat no outro chat (o `.flp` teria de ganhar
~3 compassos); (c) cortar a cauda. A decisão é dele.

## 9. Limitações honestas

1. **Avaliação por medição, não por escuta.** O ouvido do dono é o
   checkpoint final — como no FaceID. A afinação leve (corr 0,7) e o
   balanço voz/beat (+1,5 dB) são ajustes de gosto: se ele quiser a
   voz mais colada ou mais à frente, o re-render leva ~2 min.
2. **Afinação leve, não perfeita.** Rap não é canto melódico: mesmo
   depois da correção, ~30% dos quadros vozeados ficam fora de
   ±50 cents — é a natureza da voz falada, não falha do autotune.
3. **Vocal2 continua o mais ruidoso** (−59,5 dBFS na intro). Se o
   dono quiser mais limpeza nele, o caminho é `nr` maior só nessa
   faixa, aceitando o risco de artefato — ou regravação.
4. **FLEX do beat é aproximação** (relatório do beat) — não é tema
   desta sessão, mas afeta a música final.
5. **Sem projeto .flp/.mmp do vocal.** O "projeto editável" aqui é o
   conjunto (stems tratados + vocal-mix + este relatório + script).

## 10. Pendências

- **Ouvido do dono:** avaliar `DissHavoc_final.wav`/`.mp3` (e o
  `vocal-mix`, se quiser a voz sozinha). Dizer se a afinação, o
  reverb/delay e o balanço voz/beat estão certos ou o que muda.
- **Cauda a cappella (~4,8 s):** decidir entre manter, estender o
  beat ou cortar — ver §8.
- Nada mais pendente do lado técnico: vocal tratado, mix do vocal e
  música final estão entregues e medidos.
