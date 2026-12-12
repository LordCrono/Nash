# RELATÓRIO — NL Music Director (FASE B / FRENTE 3)

**Data:** 2026-12-11 (madrugada, -03).
**Missão:** tradutor de comando pt-BR → parâmetros técnicos do Rapid Mix Engine.
**Custo:** R$ 0. **Status:** ✅ ENTREGUE — módulo + validação + docs + registro.
**Regras cumpridas:** nenhum arquivo existente do engine tocado (presets.py, vocal_design.py, rapid_mix.py, treat_vocal.py intactos); nenhuma imagem/vídeo gerado; nenhum merge/deploy; nenhum comando inventado — validação só com os 7 comandos reais do dono.

## Entregas

| Arquivo | Conteúdo |
|---|---|
| `~/workspace/nash-music-studio/rapid-mix-engine/engine/nl_director.py` | Módulo novo (543 linhas): normalização, dicionário de intenções com fonte, extrator de intensidade por cláusula, mapeamento para parâmetros do engine, `translate()` / `validate()` / CLI (`--command`, `--validate`). |
| `~/workspace/nash-creative-industry/phases/fase-b/nl-director/VALIDACAO-NL-DIRECTOR.md` | Tabela comando → saída → correspondência real, erros, ambiguidades, não cobertos, limites. |
| `~/workspace/nash-creative-industry/phases/fase-b/nl-director/validacao-7-comandos.json` | Saída bruta de `nl_director.py --validate` (reproduzível). |
| `~/workspace/nash-creative-industry/phases/fase-b/nl-director/RELATORIO-NL-DIRECTOR.md` | Este relatório. |
| `learning/registry.jsonl` (Rapid Mix Engine) | Entrada nova (append-only) com o NL Director e os 7 comandos validados. |

## O que o módulo faz

1. **Normalização** — minúsculas + sem acento para matching; o original é preservado na saída.
2. **Dicionário de intenções (14 ativas)** — cada uma com padrões em pt-BR, a fonte (qual comando real a justifica) e o mapeamento para parâmetros do engine: `authorize_beat_mix`, `stem_hihat_clap_up`, `stem_open_hat_down`, `reverb_up`, `delay_throws_up`, `tuning_up`, `fresh_air`, `vocal_body`, `arrangement_808_bar4`, `vocal_automation`, `stutter`, `creative_effects`, `approve_pause`, `partial_approval`, `produce_song`.
3. **Extrator de intensidade por cláusula** — "mais" = 1,0×; "um pouco mais" = 0,5×; "muito/bem mais" = 2,0×; "muito" = 1,5×; "abaixar/menos/tirar" = direção −1. A intensidade é lida **dentro de cada cláusula** (ver § Achados — foi onde a validação pegou o erro mais grave).
4. **Mapeamento para parâmetros do engine** — perfil, design, tuning (corr/filter), reverb (base/threshold), delay throws (contagem/frequência/posição), fresh air (dB/banda), balanço (ganho vocal), deltas de stem (hi-hat/clap/open hat/808), arranjo (808 compasso 4, modo testar), vocal design (stutter/automação), autorização de mix do beat, ação (produzir/entregar, aprovar/pausar), loudness (LUFS −14 / TP −1,0, banda aprovada [−1,5, −1,0] dBTP).
5. **Hipóteses inativas (4)** — intenções sem fonte em comando real são marcadas "hipótese, não validada" e **não** entram no mapeamento ativo: "mais grave/808" genérico, "voz seca" como pedido de secura, variante "travadinha do Derek", "mais alto/volume" genérico.
6. **Tags de estilo** — nomes de artistas/coletivos citados (Felipe Ret, Menor Toddy, Jovem Dex, Tz da Coronel, Travis Scott, Recayd Mob/Derek) viram apenas tag de estilo (características gerais de produção). Nunca imitação de identidade vocal, nunca reprodução de gravação protegida.

## Resultado da validação (7 comandos reais)

| | |
|---|---|
| match | 4 (C1, C3, C6, C7) |
| partial | 3 (C2, C4, C5) |
| miss | 0 |
| não coberto | 0 |

Os 3 `partial` são ressalvas honestas, não falhas escondidas: C2 ("mais efeitos/reverb" ambíguo — base ou throws); C4 (a "travadinha do Derek" não tem builder provado — mapeada para stutter genérico M7 com ressalva); C5 (open hat × hi-hat com deltas opostos no mesmo comando + delegação aberta "a critério da produção"). Detalhe por comando em `VALIDACAO-NL-DIRECTOR.md`.

## Achados principais

1. **Intensidade global inverte deltas — o erro mais grave, pego pela validação.** A primeira versão lia intensidade/direção do comando inteiro: em C5, "abaixar" (open hats) + "um pouco mais" (hi-hat/clap) geravam hi-hat −1,0 dB e open hat +1,0 dB — exatamente o contrário do pedido. A segunda versão (janela de ±60 caracteres) sangrava entre cláusulas do mesmo jeito. A versão final divide em cláusulas **antes** da normalização (a normalização apaga a pontuação) e lê cada pedido dentro da sua cláusula. C5 agora: hi-hat/clap +1,0 dB, open hat −3,0 dB, throws +2.
2. **Padrões com hífen não casam após normalização.** `auto-tune` vira `auto tune` — nenhum padrão de Auto-Tune casava, e C3 só passou por acidente (via "mais marcado"). Corrigido para a forma normalizada.
3. **Precedência de ação.** `partial_approval` sobrescrevia `approve_and_pause` em C6 e a pausa se perdia. Corrigido: aprovar-e-pausar nunca é sobrescrito por reconhecer-progresso.
4. **"Voz seca" é armadilha.** Em C2 era diagnóstico ("voz soando seca" → mais reverb); sozinha, pode ser pedido de secura. O diretor não mapeia — devolve como `uncovered` pedindo esclarecimento ao dono. Testado: "voz seca, sem reverb" → nenhuma intenção, 3 notas de não cobertura.
5. **Ambiguidade tem que ser condicional, não genérica.** A nota de "mais efeitos/reverb" disparava até para o "adicione reverb" explícito de C7. Agora só dispara na formulação ambígua ("mais efeito").
6. **O alvo v4 está no módulo como especificação, não como código executável.** `V4_TARGET` (reverb −16 dB, 8 throws, 3 reverb throws, fresh air +1,44 dB, corr 0,95/filter 0,05, master sem HP, LUFS −14,03 / TP −1,00) é citado como string-alvo; o perfil `approved-v4` depende da FRENTE 1.

## Ponto de integração (ESPECIFICAÇÃO — não implementado, rapid_mix.py é da FRENTE 1)

Proposta de chamada (a implementar pela FRENTE 1 ou em frente posterior, **com aprovação**):

```
rapid_mix.py --vocal <wav> --beat <wav> --command "mais reverb na voz" --out <dir> --name <nome>
```

- **Nova flag:** `--command "<texto pt-BR>"` (string livre, opcional).
- **Fluxo:** no estágio `strategy` (antes de `presets.get_profile`), o orquestrador chama `nl_director.translate(args.command)` e obtém `params`. O `params` vira **overrides** sobre o perfil/design resolvidos normalmente.
- **Ordem de precedência (decidida aqui, a validar com o dono):**
  1. `--profile` / `--design` **explícitos** vencem o comando (o operador que passa flag sabe o que quer; o comando NL é sugestão).
  2. Parâmetros do comando vencem os **defaults** do perfil (ex.: comando pede `tuning corr 0,95` → override do corr do perfil, mesmo com `--profile approved`).
  3. `action: approve_and_pause` **não executa mix nenhuma** — o orquestrador deve recusar-se a rodar e responder "versão atual aprovada, mix pausada" (C6). É guarda, não parâmetro.
  4. `beat_mix_allowed: false` (default, antes de C1) → o engine não aplica deltas ao beat; `true` → permite deltas por stem. Hoje o engine não tem essa trava — a flag é proposta, não existe.
  5. `profile: "approved-v4"` no `params` só resolve quando a FRENTE 1 entregar o perfil em `presets.py`; até lá, o orquestrador deve **falhar com mensagem clara** ("perfil approved-v4 ainda não existe") em vez de cair silenciosamente para `approved`.
- **Saída:** o `strategy.json` / `RELATORIO.md` da run deve registrar `nl_command` (original), `nl_intents` e `nl_ambiguities` — para auditoria do que o comando pediu vs. o que foi executado.
- **Não implementado nesta frente por decisão de escopo:** nenhuma linha de `rapid_mix.py` foi tocada.

## Limites e próximos passos

1. **Intensidade depende da pontuação do dono.** Sem vírgula/ponto entre pedidos opostos na mesma frase, a cláusula vira o comando inteiro. Próximo passo: pedir confirmação quando dois deltas opostos caírem na mesma cláusula sem pontuação.
2. **"Bem mais Auto-Tune" não tem escala acima do teto v4.** Valores-alvo absolutos (corr 0,95 etc.) não escalam com intensidade — subir acima do alvo v4 precisa de decisão do dono, não de multiplicador.
3. **"Testar" (C4) não tem execução automática.** `mode: "testar"` marca A/B para decisão humana.
4. **Validação de C4/C5 depende de memória** (v5/v6 sem relatório lido aqui); C2/C3 são as mais sólidas (RELATORIO-v4.md).
5. **Próxima frente natural:** implementar a flag `--command` em `rapid_mix.py` (FRENTE 1 ou frente posterior) + teste fim-a-fim com um comando real novo do dono, medindo se os parâmetros aplicados batem com a saída do diretor.
