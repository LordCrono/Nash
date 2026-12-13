# Adaptador faster-whisper — NASH Ω (Top 5, PR #253)

Data: 2026-12-13 · Diretório: `~/workspace/nash-arsenal-top5/work/faster-whisper/`
Ambiente: Linux x86_64, Python 3.12.3, 4 CPUs lógicas, sem GPU · Custo: **R$ 0**
(sem API paga; nenhum áudio enviado a terceiros — só áudio sintético local;
download de modelo seria download, não envio, e nem foi necessário: cache reutilizado).

## Reutilizado da validação anterior (declarado)

De `~/workspace/nash-arsenal-validacao/faster-whisper/`, copiados para cá:
`teste-fala.wav` (184 KB, 5,87 s, 16 kHz mono, TTS flite voz `slt`),
`esperado.txt` e `modelos-cache/tiny/` (75 MB) — **nenhum download novo**.
Venv **novo e próprio** neste diretório (409 MB), instalado do zero com os pins.

## Versões (pins exatos, sem divergência)

- `faster-whisper==1.2.1`
- **`av==16.0.1` — PIN OBRIGATÓRIO.** `av 19.1.0` quebra `transcribe()` com
  `TypeError: open() got an unexpected keyword argument 'metadata_errors'`
  (prova anterior). O adaptador confere os dois pins em toda chamada
  (`check_dependencies`) e levanta `DependencyError` se divergirem.
- Transitivas congeladas em `requirements.txt` (freeze completo: ctranslate2 4.9.3,
  tokenizers 0.23.3, onnxruntime 1.32.0, huggingface_hub 2.7.0, numpy 2.5.5 etc.).

## Comandos executados

```bash
mkdir -p ~/workspace/nash-arsenal-top5/work/faster-whisper
cp <validacao>/teste-fala.wav <validacao>/esperado.txt .
cp -r <validacao>/modelos-cache .
python3 -m venv venv                                        # 7,0 s
./venv/bin/pip install 'faster-whisper==1.2.1' 'av==16.0.1' # 30,6 s
./venv/bin/pip freeze > requirements.txt   # com cabeçalho do pin
./venv/bin/python -c '...json.dump(adapter.CONTRACT...)'    # contract.json
python3 test_adapter.py   # re-executa no venv local; exit 0
python3 run_job.py        # grava job_result.json; exit 0
```

## Entrega

| Arquivo | Conteúdo |
|---|---|
| `adapter.py` | Contrato uniforme (`TOOL_ID`, versão fixada, capacidades, dependências com pin `av==16.0.1` destacado, hardware CPU/int8, limites 600 s / 200 MB / modelos tiny-base-small, entrada/saída, timeout 300 s cooperativo, 9 erros tipados, custo 0). API `transcribe(path, language=None)` → `{texto, idioma_detectado, probabilidade_idioma, segmentos[{inicio_s,fim_s,texto}], duracao_audio_s, tempo_processamento_s, modelo}`. Valida URI/traversal, extensão + magic bytes, tamanho e duração (WAV prévia; demais via `info.duration`). |
| `contract.json` | Contrato serializado, gerado de `adapter.CONTRACT` (teste confere igualdade). |
| `requirements.txt` | `faster-whisper==1.2.1` + `av==16.0.1` exatos + freeze relevante. |
| `test_adapter.py` | Executável com `python3` (re-exec no venv), PASS/FAIL/NOT RUN contados, exit code. |
| `run_job.py` + `job_result.json` | Job real efêmero local executado (ver abaixo). |
| `venv/`, `modelos-cache/` | Locais, não commitar. |

## Testes — PASS=13 FAIL=0 NOT RUN=1 (total 14, 6,98 s, exit 0)

Tolerância funcional declarada: **≥70% das palavras** do esperado presentes
(normalizadas) no texto obtido.

| # | Teste | Resultado |
|---|---|---|
| 1 | versão faster-whisper==1.2.1 | PASS |
| 2 | versão av==16.0.1 (pin obrigatório) | PASS |
| 3 | contract.json consistente + custo 0 | PASS |
| 4 | funcional tiny no WAV sintético | PASS — recall **93,8%** (15/16 palavras; `jumps→jump`), áudio 5,87 s, processamento 2,07 s (inclui carga do modelo) |
| 5 | timestamps presentes e ordenados | PASS — 1 segmento 0,0–6,0 s |
| 6 | idioma detectado reportado | PASS — `en`, prob. 0,9855 (detecção automática) |
| 7 | arquivo inválido/incompatível | PASS — `UnsupportedFormatError` (magic bytes) |
| 8 | arquivo inexistente | PASS — `InvalidInputError` |
| 9 | limite de duração recusado | PASS — `DurationLimitError` (5,87 s > limite de teste 1,0 s; padrão do contrato: 600 s) |
| 10 | timeout mecanismo | PASS — `TimeoutAdapterError` com `timeout_s=0.01` (cooperativo entre segmentos; levou 1,76 s até o segmento retornar) |
| 11 | recuperação após falha | PASS — transcreveu de novo, recall 93,8%, 1,00 s |
| 12 | segurança: URI recusada | PASS — `SecurityError` (`https://…`) |
| 13 | segurança: traversal recusado | PASS — `SecurityError` (`../…`) |
| 14 | transcrição PT-BR | **NOT RUN** — sem TTS PT-BR viável localmente: ffmpeg flite só tem vozes em inglês (`awb, kal, kal16, rms, slt`, verificado com `flite=list_voices=1`); `espeak`/`espeak-ng`/`festival`/`piper` ausentes do ambiente. Não foi fingido com voz inglesa lendo português. |

Texto obtido: *"Hello Nash, this is a transcription test, the quick brown fox jump over the lazy dog."*
Esperado: *"Hello Nash. This is a transcription test. The quick brown fox jumps over the lazy dog."*

## Job real (`run_job.py`, executado, exit 0, 3,93 s de parede)

`job_result.json`: modelo `tiny`, CPU/int8, 4 CPUs lógicas, Python 3.12.3,
RSS máx. **236,6 MB**; áudio 5,87 s; processamento **3,201 s** (inclui carga do
modelo do cache local; transcrição aquecida medida nos testes: ~1,0 s);
idioma `en` (0,9855); 1 segmento 0,0–6,0 s; recall 15/16 = **0,9375**; custo R$ 0.

## Limitações

- **PT-BR NOT RUN** (motivo acima). Tiny tende a errar mais em PT-BR/ruído/vocal
  com beat; para PT-BR real, testar `base`/`small` com áudio sintético PT-BR
  gerado onde houver TTS PT-BR, ou gravação autorizada.
- Só `tiny` executado; `base`/`small` estão no contrato mas **não baixados nem testados**.
- Timeout é **cooperativo** (checado antes/entre segmentos): não interrompe a
  decodificação nativa no meio de um segmento — com `timeout_s=0.01` o erro só
  veio após 1,76 s. Interrupção dura exigiria processo filho descartável.
- 1 áudio curto, limpo, sintético, em inglês; sem WER estatístico, sem sotaque/ruído.
- Duração prévia só para WAV; outros formatos são recusados após `info.duration`
  (antes de consumir os segmentos, mas já com o modelo carregado).
- Traversal recusado por componente `..` e URI por esquema; symlink dentro de
  diretório permitido apontando para fora não é bloqueado (declarado).
- Nada rodou no iPhone; rota de uso continua sendo job efêmero (ex.: GitHub
  Actions privado) ou máquina local — sem servidor permanente R$ 0.
- `venv/` (409 MB) e `modelos-cache/` (75 MB) são locais e não devem ser commitados.
