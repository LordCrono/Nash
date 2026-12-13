# Adaptadores Top 5 — integração controlada (2026-12-13)

Quatro ferramentas aprovadas na Validação Real Top 5, agora dentro do
módulo `arsenal/` como jobs efêmeros locais R$ 0 (sem cartão, sem API paga,
sem dados privados — só sintéticos nos testes). Nenhuma roda em Cloudflare
Workers Free ou no iPhone; rota operacional é job local/Colab/Actions
disparado pelo Nash (Actions/Colab: NOT RUN nesta etapa).

| Ferramenta | Versão fixada | Operação | Status no catálogo |
|---|---|---|---|
| MarkItDown | 0.1.10 (`markitdown[pdf,docx]`, Azure/LLM fora) | `convert` | VALIDATED |
| DuckDB | 2.0.1 | `analyze` | VALIDATED |
| librosa | 1.0.1 | `analyze` | IMPLEMENTED (áudio real do dono pendente) |
| faster-whisper | 1.2.1 + **`av==16.0.1` obrigatório** | `transcribe` | IMPLEMENTED (PT-BR pendente) |
| Demucs | — | — | AUDITED/BLOCKED comercial (licença dos pesos) — sem adaptador |

## Como funciona

- `top5.js` cria os `BaseAdapter`s e registra no Orchestrator real
  (`registerTop5Adapters`, chamado pelo composition root `../index.js`).
- `gate.js` + `authorized-tools.json`: só ferramenta autorizada, em status
  aprovado e na versão fixada executa. Demucs, DISCOVERED, AUDITED não
  aprovada e versão divergente são recusados.
- O Orchestrator ainda filtra `candidates()` para VALIDATED/ACTIVE com rota
  gratuita verificada, sem cartão e licença conhecida — por isso librosa e
  faster-whisper (IMPLEMENTED) ainda não executam via Orchestrator.
- Cada ferramenta tem `adapter.py` (contrato em `contract.json`),
  `cli.py` (JSON stdin→stdout), `requirements.txt` com pins exatos,
  `test_adapter.py`, `run_job.py` e `RELATORIO.md`.

## Ambiente por ferramenta (venv isolado)

```bash
cd arsenal/adapters/<ferramenta>
python3 -m venv venv && venv/bin/pip install -r requirements.txt
venv/bin/python test_adapter.py   # testes do adaptador
venv/bin/python run_job.py        # job sintético real
```

O adaptador JS usa `venv/bin/python` local, ou
`NASH_TOP5_PYTHON_<ID>` (ex.: `NASH_TOP5_PYTHON_FASTER_WHISPER`), ou
`python3` do sistema — sem as dependências pinadas o job falha com erro
tipado, nunca finge sucesso.

## Limites honestos

- DuckDB é motor analítico efêmero: não substitui Supabase, Durable
  Objects nem a memória operacional.
- librosa só gera relatório (áudio original intacto); BPM/tonalidade/F0
  são estimativas com método e incerteza declarados.
- faster-whisper PT-BR e modelos base/small: NOT RUN.
- Nenhuma é ACTIVE: falta rota operacional comprovada além do job local.
