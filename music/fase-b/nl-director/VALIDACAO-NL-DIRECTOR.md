# VALIDAÇÃO — NL Music Director (FASE B / FRENTE 3)

**Data:** 2026-12-11 (madrugada, -03).
**Módulo:** `~/workspace/nash-music-studio/rapid-mix-engine/engine/nl_director.py` (543 linhas, arquivo novo — nenhum arquivo existente tocado).
**Comando de reprodução:** `cd rapid-mix-engine/engine && python3 nl_director.py --validate`
**Saída bruta:** `validacao-7-comandos.json` (neste diretório).
**Custo:** R$ 0.

## Resumo

| Veredicto | Comandos |
|---|---|
| match (4) | C1, C3, C6, C7 |
| partial (3) | C2, C4, C5 |
| miss (0) | — |
| não coberto (0) | — |

**Regra de veredicto:** `match` = todas as intenções esperadas detectadas, nenhuma extra, nenhuma ambiguidade. Qualquer ambiguidade conhecida ou intenção extra rebaixa para `partial`. `miss` = nenhuma intenção esperada detectada. Nenhum comando ficou sem cobertura — mas "coberto" não significa "resolvido": os 3 `partial` carregam ressalvas reais (ver abaixo).

## Tabela comando → saída → correspondência real

### C1 — "você pode mixar" — ✅ match
- **Fonte:** WhatsApp, 2026-12-10 21:39 -03.
- **Intenções detectadas:** `authorize_beat_mix`.
- **Parâmetros:** `{"beat_mix_allowed": true}`. Perfil sugerido: `approved`.
- **Correspondência real:** exata. Antes de C1 o beat era intocável; depois, deltas por stem (808 +1,58 dB na v3; hi-hat/clap na v4).
- **Erros/ambiguidades:** nenhuma.

### C2 — "tá bem melhor. hi-hat e clap somem em alguns momentos. mais efeitos, mais reverb. fresh air" — ⚠️ partial
- **Fonte:** WhatsApp, 2026-12-10 21:55 -03 (feedback da v3).
- **Intenções detectadas:** `partial_approval`, `stem_hihat_clap_up`, `reverb_up`, `fresh_air` (todas as 4 esperadas, nenhuma extra, nenhuma faltando).
- **Parâmetros:** stems hi-hat/clap +2,0 dB; reverb base −16 dB; fresh air +1,44 dB em 12–16 kHz; perfil sugerido `approved-v4`.
- **Correspondência real:** os 4 itens da v4 — (1) hi-hat/clap +2,0 dB 8–16 kHz; (2) reverb de base −16 dB na voz inteira; (3) fresh air +1,44 dB; (4) palavrão restaurado (regra absoluta — **não** é parâmetro de mix e não aparece na saída do diretor; registrado aqui para não parecer esquecimento).
- **Por que partial, não match:**
  1. "mais efeitos/reverb" é ambíguo: o diretor mapeia para reverb de base + throws, mas o comando não distingue base de throws — a v4 fez os dois, o comando não dizia qual.
  2. "tá bem melhor" sem ordem de pausa é aprovação parcial (continuar iterando), não parada — o diretor distingue pelos outros intents presentes, e sinaliza isso como ambiguidade porque a distinção é inferência, não literalidade.

### C3 — "mais Auto-Tune, no estilo geral de Felipe Ret, Menor Toddy, Jovem Dex, Tz da Coronel — mais presente, mais marcado" — ✅ match
- **Fonte:** áudio, 2026-12-10 22:03 -03.
- **Intenções detectadas:** `tuning_up`.
- **Parâmetros:** tuning corr 0,95 / filter 0,05 via Mid; perfil sugerido `approved-v4`.
- **Correspondência real:** exata — v4 §8 (mediana 33,3 → 23,4 cents).
- **Style tags:** `felipe ret`, `menor toddy`, `jovem dex`, `tz da coronel` — registradas como tag de estilo apenas. Nomes de artistas nunca viram parâmetro de identidade vocal nem reprodução de gravação protegida.
- **Erros/ambiguidades:** nenhuma.

### C4 — "testar tirar as batidas do 808 no compasso 4. mais automações na voz. pesquisar e implementar a travadinha do Derek, do Recayd Mob, e outros efeitos vocais" — ⚠️ partial
- **Fonte:** WhatsApp, 2026-12-10 22:41 -03 (origem da v5).
- **Intenções detectadas:** `arrangement_808_bar4`, `vocal_automation`, `stutter`, `creative_effects` (todas as esperadas).
- **Parâmetros:** arrangement remove_808_bar 4, mode `testar`; vocal_design automation + stutter + design full.
- **Correspondência real:** v5 (memória) — remoção-teste do 808 no compasso 4 + mais automações + travadinha.
- **Por que partial, não match:**
  1. A variante específica "travadinha do Derek" **não tem builder provado** no engine. O diretor mapeia para o stutter genérico (M7 — última sílaba 4x a cada semicolcheia) e marca a variante como hipótese não validada. Mapear como se existisse seria inventar.
  2. "outros efeitos vocais" é delegação aberta: só liga `design=full` (os 10 momentos provados). Efeitos novos não são inventados — ficam como pendência para a produção propor e o dono aprovar.
  3. Detalhe honesto: `moderation: null` — C4 não diz "com moderação" (só C5 diz); o diretor não transfere a moderação de um comando para outro.

### C5 — "open hats muito altos, abaixar. hi-hat e clap sobem um pouco mais. mais throws no fim das frases, com mais frequência. vamos brincar: mais travadinhas com moderação, sem cansar, e outros efeitos vocais criativos, a critério da produção" — ⚠️ partial
- **Fonte:** WhatsApp, 2026-12-10 23:06–23:10 -03 (origem da v6).
- **Intenções detectadas:** `stem_open_hat_down`, `stem_hihat_clap_up`, `delay_throws_up`, `stutter`, `creative_effects` (todas as 5 esperadas).
- **Parâmetros:** stems hi-hat/clap +1,0 dB ("um pouco mais" = 0,5× o delta-base de +2,0 dB); open hat −3,0 dB ("muito altos" = 1,5× o delta-base de −2,0 dB); delay throws +2 ("mais frequente"); stutter com moderação; design full; perfil sugerido `approved-v4`.
- **Correspondência real:** v6 (memória) — open hats abaixados; hi-hat/clap subiram um pouco; mais throws no fim das frases com mais frequência; travadinhas com moderação + efeitos criativos.
- **Por que partial, não match:**
  1. Open hat (abaixar) × hi-hat fechado (subir) no mesmo comando, deltas opostos, stems distintos — o diretor distingue, mas sinaliza porque confundir os dois é o erro mais provável aqui.
  2. Delegação aberta ("a critério da produção") — mesma ressalva de C4.
- **Erro encontrado e corrigido durante esta validação (registrado, não escondido):** a primeira versão calculava intensidade/direção **globalmente** para o comando inteiro — "abaixar" + "um pouco mais" invertiam os deltas (hi-hat −1,0 dB em vez de +1,0; open hat +1,0 em vez de −3,0). A segunda versão usava janela de ±60 caracteres, que sangrava entre cláusulas (mesmo erro). A versão final divide o comando em **cláusulas** (vírgula/ponto, antes da normalização — a normalização apaga a pontuação) e lê intensidade/direção dentro de cada cláusula. C5 agora sai correto; o histórico do erro está documentado no docstring de `_segment_intensity` / `_clauses`.

### C6 — "tá cada vez melhor. Vamos deixar assim por enquanto." — ✅ match
- **Fonte:** áudio, 2026-12-11 00:22 -03 (veredicto da v8).
- **Intenções detectadas:** `approve_pause`, `partial_approval`.
- **Parâmetros:** `{"action": "approve_and_pause"}`. Nenhum delta de mix.
- **Correspondência real:** exata — v8 aprovada por ora, mix pausada, nenhum delta novo.
- **Erro encontrado e corrigido durante esta validação:** a ordem dos intents fazia `partial_approval` sobrescrever `approve_and_pause` por `acknowledge_progress` (a ação de pausa se perdia). Precedência de ação corrigida: `approve_and_pause` nunca é sobrescrita por `acknowledge_progress`.

### C7 — "Junte meu vocal com esse beat, aplique Auto-Tune, deixe minha voz mais encorpada, adicione reverb e delay, trap melódico com referências de Travis Scott, entregue a música pronta" — ✅ match
- **Fonte:** missão NASH AI MUSIC PRODUCER, 2026-12-10 16:43 -03.
- **Intenções detectadas:** `produce_song`, `tuning_up`, `vocal_body`, `reverb_up`, `delay_throws_up` (todas as 5 esperadas).
- **Parâmetros:** perfil `melodic-trap`, design `full`, tuning corr 0,95/filter 0,05, voz +1,5 dB, reverb base −16 dB, delay throws +2, loudness LUFS −14,0 / TP −1,0 (banda aprovada [−1,5, −1,0] dBTP), ação `produce_and_deliver`.
- **Correspondência real:** exata — comando canônico: vocal+beat, Auto-Tune, voz encorpada, reverb+delay, trap melódico, música pronta.
- **Style tags:** `travis scott` — tag de estilo apenas.
- **Erros encontrados e corrigidos durante esta validação:**
  1. Os padrões de Auto-Tune usavam hífen (`auto-tune`), mas a normalização troca hífen por espaço — nenhum padrão de Auto-Tune casava. C3 só tinha passado por acidente (via "mais marcado"). Padrões corrigidos para a forma normalizada (`auto tune`).
  2. A nota de ambiguidade de "mais efeitos/reverb" disparava para qualquer `reverb_up`, inclusive o "adicione reverb" explícito de C7. Agora só dispara quando o texto contém "mais efeito" (a formulação ambígua).

## Testes de borda (fora dos 7 comandos — sondagem, não validação)

| Entrada | Saída | Leitura |
|---|---|---|
| "mais reverb na voz" | `reverb_up` → base −16 dB, perfil `approved-v4` | ✅ mapeia |
| "voz seca, sem reverb" | nenhuma intenção; `uncovered` (3 notas) | ✅ **não** força mapeamento: "voz seca" sozinha é ambígua (em C2 era diagnóstico → mais reverb; sozinha pode ser pedido de secura). Vai para esclarecimento do dono, não para um delta inventado. |
| "aumenta o volume" | nenhuma intenção; `uncovered` | ✅ não mapeado: nenhum comando real pede volume genérico; loudness é alvo fixo (LUFS −14 / TP −1,0). |

## Não coberto (lista honesta)

Nada nos 7 comandos reais ficou sem cobertura. O que o diretor **não cobre por decisão** (hipóteses registradas em `HYPOTHESES`, inativas):

| Hipótese | Por que não entra no mapeamento ativo |
|---|---|
| "mais grave / mais 808" genérico | Nenhum comando real pede; o único pedido sobre 808 é C4 (TIRAR no compasso 4). |
| "voz seca" como pedido de secura | Ambíguo com o diagnóstico de C2; sem contexto, pede esclarecimento. |
| Variante específica "travadinha do Derek" | C4 pede "pesquisar/implementar" — é pedido de pesquisa, não parâmetro conhecido; nenhum builder "Derek" existe. |
| "mais alto / mais volume" genérico | Nenhum comando real; loudness é alvo fixo do engine. |

## Limites conhecidos

1. **Intensidade por cláusula depende da pontuação do dono.** Sem vírgula/ponto entre dois pedidos opostos na mesma frase, a cláusula vira o comando inteiro e a direção pode sangrar. C5 funcionou porque o dono pontuou. Comando sem pontuação com pedidos opostos é caso a tratar (pedir confirmação).
2. **Direção só afeta deltas de stem (dB) e contagem de throws.** Valores-alvo absolutos (corr 0,95, base −16 dB, fresh air +1,44 dB, LUFS/TP) não escalam com intensidade — são o alvo, não o delta. "Bem mais Auto-Tune" hoje dá o mesmo corr 0,95 que "mais Auto-Tune": o teto é o valor da v4, não há escala acima dele sem aprovação do dono.
3. **O perfil `approved-v4` ainda não existe em `presets.py`** (FRENTE 1, em paralelo). O diretor o cita como string-alvo; `presets.get_profile("approved-v4")` hoje levantaria `ValueError`. A integração real depende da FRENTE 1.
4. **"Testar" (C4) não tem execução automática.** O diretor marca `mode: "testar"` — a comparação A/B com o dono continua sendo decisão humana.
5. **A validação compara contra o que foi executado segundo memória/relatórios** (v5 e v6 só existem em memória — não há RELATORIO-v5/v6 lido aqui). Se a memória de v5/v6 estiver imprecisa, a correspondência de C4/C5 herda a imprecisão. C2/C3 são as mais sólidas (RELATORIO-v4.md lido).
