# Adaptador librosa — NASH Ω (Top 5, PR #253)

Data: 2026-12-13. Escopo: somente `~/workspace/nash-arsenal-top5/work/librosa/`.
R$ 0, só áudio sintético local, sem rede além de `pip install`, sem git/repositório.

## Veredito

| Item | Status |
|---|---|
| Instalação venv próprio `librosa==1.0.1` | PASS (70 s incl. criação do venv; venv 500 MB) |
| Testes `test_adapter.py` | **PASS 21 / FAIL 0 / NOT_RUN 0**, exit 0, 23,54 s |
| Job efêmero `run_job.py` → `job_result.json` | PASS, exit 0 |
| Integridade do original (SHA-256 antes/depois) | PASS — idêntico nos dois WAVs |
| Áudio real (beat/vocal/MP3/estéreo/longo) | NOT RUN — só sintético WAV mono 22050 Hz |

## Regras musicais (no contrato e no código)

- **Nunca alterar o áudio original/timbres/arranjo — só relatórios.** O adaptador
  é somente leitura: não escreve no arquivo de entrada (hash provado em teste).
- **BPM e tonalidade são ESTIMATIVAS**, com método e incerteza declarados em todo
  relatório (`bpm_metodo`, `bpm_incerteza`, `tonalidade_metodo`,
  `tonalidade_incerteza`, flags `*_eh_estimativa`). Nunca afirmar exatos.
- Erro de oitava de tempo (metade/dobro, ex. 60/240 para 120) é possível e seria
  FAIL na tolerância, não PASS disfarçado.

## Arquivos entregues

- `adapter.py` — contrato uniforme (`TOOL_ID="librosa"`, versão fixada 1.0.1,
  capacidades, dependências, hardware CPU-only, limites 50 MiB / 600 s,
  entrada/saída, timeout 120 s, 8 erros tipados, custo R$ 0) e API
  `analyze(path) -> relatório` + `get_contract()`.
- `contract.json` — contrato serializado (gerado de `adapter.get_contract()`;
  teste confere igualdade), com as 7 restrições musicais explícitas.
- `requirements.txt` — `pip freeze` do venv: `librosa==1.0.1` exato +
  numpy 2.5.5, scipy 1.18.1, numba 0.68.1, llvmlite 0.50.0,
  scikit-learn 1.10.0, soundfile 0.14.0, soxr 1.2.0 etc. (25 pacotes).
- `test_adapter.py` — executável com `python3` (re-executa no venv próprio se o
  python do sistema não tiver librosa); PASS/FAIL contado, exit code.
- `run_job.py` + `job_result.json` — job real efêmero executado.
- `sintetico_120bpm_16s_22050hz.wav`, `tom_440hz_4s_22050hz.wav` — cópias dos
  sintéticos da validação (SHA-256 conferem: loop `5d7f2725…cb872`,
  tom `f74322ec…0d88d4`).
- `venv/`, `install.log`, `test.log`, `job.log`, este `RELATORIO.md`.

## Comandos executados

```bash
mkdir -p ~/workspace/nash-arsenal-top5/work/librosa
cp ~/workspace/nash-arsenal-validacao/librosa/{sintetico_120bpm_16s_22050hz,tom_440hz_4s_22050hz}.wav .
python3 -m venv venv                                   # Python 3.12.3
venv/bin/pip install --no-cache-dir "librosa==1.0.1"   # pip_exit=0, total 70 s c/ venv
venv/bin/pip freeze > requirements.txt
python3 test_adapter.py    # exit=0, PASS=21 FAIL=0, 23,54 s (24,4 s parede)
python3 run_job.py         # exit=0, grava job_result.json
```

## Resultados medidos vs conhecidos

| Medida | Conhecido | Medido | Erro | Tolerância | Status |
|---|---:|---:|---:|---:|---|
| Duração loop | 16,0 s | 16,0 s | 0,0 | ±0,05 s | PASS |
| BPM loop (beat_track) | 120 | 117,45 | −2,55 | ±5 | PASS (estimativa) |
| Beats detectados | 32 gerados | 29 | −3 | informativo | — |
| Duração tom | 4,0 s | 4,0 s | 0,0 | ±0,05 s | PASS |
| F0 tom (YIN mediana) | 440 Hz | 440,36 Hz | +0,36 | ±2 Hz | PASS (estimativa) |
| Tonalidade tom | A (440 Hz) | A menor, corr. 0,682, chroma_max=A | — | tônica A | PASS (estimativa) |
| Tonalidade loop | sem altura (kick) | C menor, corr. 0,296 | — | informativo | pouco confiável, como esperado |
| Centroide loop | — | média 254,3 Hz | — | — | extraído |
| RMS loop | — | média 0,0774 | — | — | extraído |
| Chroma/MFCC loop | — | shapes [12, 690] / [13, 690] | — | — | extraído |

## Tempos (JIT numba)

- 1ª análise do processo de teste (JIT frio real): **22,99 s** (loop 16 s completo).
- Job (processo novo, mas cache numba em disco já aquecido pelo teste):
  loop 1ª vez **6,44 s**, loop repetido no mesmo processo **0,537 s**,
  tom **0,213 s**, job total 7,21 s. BPM quente == frio (117,45).
- Leitura honesta: análise quente completa ≈ 0,5 s; o custo é o frio/JIT, que um
  job efêmero sem cache paga a cada execução (validação mediu beat_track quente
  isolado em 0,043 s).

## Cobertura dos testes (21 PASS)

Versão fixada == instalada (1.0.1); `contract.json` consistente + custo 0 +
restrições; duração/BPM do loop; estimativa declarada (método+oitava);
duração/F0/tonalidade do tom; espectrais finitos (chroma 12, MFCC 13);
arquivo inválido (texto renomeado `.wav`) → `InvalidAudioError`;
`.mp3` → `UnsupportedFormatError`; inexistente → `InputNotFoundError`;
limite de tamanho e de duração → `LimitExceededError`;
timeout 0,001 s → `AnalysisTimeoutError` sem travar (checkpoint de deadline;
SIGALRM também armado na thread principal); recuperação após falhas
(tom volta a 440,36 Hz); URI `https://` e `file://` e traversal `../` →
`InputSecurityError`; SHA-256 + tamanho + mtime dos originais inalterados.

## Limitações

- BPM/tonalidade/F0 são estimativas: 117,45 ≠ 120 exato (quantização do
  estimador); música real varia mais e pode sofrer erro de oitava.
- Tonalidade de material percussivo é difusa (loop: corr. 0,296 — não confiar);
  F0 YIN só faz sentido em som afinado monofônico (loop deu 179,24 Hz, sem
  significado musical); tom puro não tem beat (BPM 0,0, 0 beats).
- Só `.wav` local é aceito (único formato validado); URI/traversal recusados
  por desenho. Limites padrão: 50 MiB, 600 s, timeout 120 s, mono 22050 Hz.
- Python ≥3.12, deps nativas pesadas (venv 500 MB): job Python externo sob
  demanda, não runtime do Worker/PWA nem iPhone. NOT RUN: áudio real do dono,
  MP3/estéreo/longo, GitHub Actions/Colab/Kaggle, iPhone.
