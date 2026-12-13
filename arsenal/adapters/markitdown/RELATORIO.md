# Adaptador MarkItDown — NASH Ω (Top 5, PR #253) — Relatório

Data: 2026-12-13 · Diretório: `~/workspace/nash-arsenal-top5/work/markitdown/`
R$ 0 · somente arquivos sintéticos locais · rede só no `pip install` ·
nenhum clone de repositório tocado, nenhum `git` rodado.

## O que foi feito

| Arquivo | Conteúdo |
|---|---|
| `adapter.py` | Adaptador próprio, contrato uniforme em código (`contract()`), API `convert(path) -> {markdown, formato, bytes, duracao_s}` e classe `MarkItDownAdapter(max_bytes, timeout_s, base_dir)` |
| `contract.json` | Contrato serializado (gerado de `adapter.contract()` com evidências reais): identificação, versão, capacidades, dependências, hardware, limites, entrada/saída, timeout, erros, custo 0, evidências |
| `requirements.txt` | `markitdown[pdf,docx]==0.1.10` + freeze exato das 27 dependências instaladas |
| `test_adapter.py` | 16 testes executáveis sem pytest (asserts, PASS/FAIL contado, exit code) |
| `run_job.py` + `job_result.json` | Job efêmero local executado: gera HTML sintético, converte, confere marcadores, grava resultado com tempos |
| `venv/` | Ambiente próprio (276 MiB em disco) |

### Decisões de rota (segurança/custo)

- Só `convert_local` sobre arquivo local; **plugins desligados**
  (`enable_plugins=False`); **nenhum cliente Azure/LLM** é passado —
  extras pagos fora da rota.
- Allowlist estrita: `.html`/`.htm` → html, `.docx` → docx, `.pdf` → pdf.
- Recusas tipadas: URI de qualquer esquema (`http:`, `file:`, …),
  path traversal (qualquer componente `..`), caminho fora de `base_dir`
  quando configurado, extensão fora da allowlist, arquivo
  inexistente/vazio/acima de `max_bytes` (padrão 10 MiB, configurável).
- **Validação de assinatura** do conteúdo contra a extensão (PDF exige
  `%PDF-` + `%%EOF`; DOCX exige ZIP com `word/document.xml`; HTML exige
  marcação). Motivo real, observado em teste: sem isso, texto renomeado
  para `.docx`/`.pdf` caía no conversor genérico do MarkItDown e
  "convertia" lixo como se fosse válido.
- Timeout padrão 30 s, configurável: `SIGALRM`/`setitimer` na thread
  principal (interrompe de fato); fora dela, `ThreadPoolExecutor` com
  espera limitada (limitação abaixo).
- Erros tipados com `code` estável: `invalid_file`,
  `unsupported_format`, `limit_exceeded`, `timeout`, `security_refused`.
- Markdown vazio (nada extraível) → `InvalidFileError`.

## Comandos e tempos reais

```bash
cd ~/workspace/nash-arsenal-top5/work/markitdown
python3 -m venv venv                                   # 9,083 s (Python 3.12.3)
venv/bin/pip install 'markitdown[pdf,docx]==0.1.10'    # 32,938 s (wheels em cache)
python3 test_adapter.py                                # re-executa no venv local
python3 run_job.py
```

Versão instalada conferida por metadata: **markitdown 0.1.10** (exata,
sem divergência). Dependências diretas relevantes do freeze:
`mammoth==1.13.1`, `pdfplumber==0.11.11`, `pdfminer.six==20260107`,
`magika==1.0.3`, `onnxruntime==1.32.0`, `beautifulsoup4==4.15.0`,
`markdownify==1.2.4` (lista completa em `requirements.txt`).

> Correção de premissa: o extra `[pdf,docx]` da 0.1.10 **não** traz
> `python-docx` nem `reportlab` (traz `mammoth`/`pdfplumber`). Por isso
> DOCX e PDF sintéticos são gerados manualmente nos testes (ZIP/OOXML
> mínimo e PDF 1.4 mínimo com xref calculado), sem dependência extra.

## Resultados

### Testes — evolução honesta até o verde

1ª rodada: **14 PASS, 2 FAIL** (DOCX/PDF corrompidos convertiam via
conversor genérico) → validação de assinatura adicionada.
2ª rodada: **15 PASS, 1 FAIL** (PDF corrompido começava com `%PDF-`) →
exigência de `%%EOF` adicionada.
Rodada final (`python3 test_adapter.py`, exit 0):

```
PASS instalacao_versao            markitdown==0.1.10 capacidades=[html,docx,pdf] custo=0
PASS funcional_html               marcadores 3/3 bytes=193 duracao_s=0.139825
PASS funcional_docx               marcadores 3/3 bytes=940 duracao_s=0.170808
PASS funcional_pdf                marcadores 3/3 bytes=658 duracao_s=0.102393
PASS arquivo_invalido_docx        InvalidFileError (assinatura)
PASS arquivo_invalido_pdf         InvalidFileError (assinatura)
PASS arquivo_inexistente          InvalidFileError
PASS limite_tamanho_recusado      LimitExceededError (193 > 16 bytes)
PASS seguranca_uri_http_recusada  SecurityError
PASS seguranca_uri_file_recusada  SecurityError
PASS seguranca_extensao_fora_allowlist  UnsupportedFormatError (.txt)
PASS seguranca_traversal_recusado SecurityError (.. e fora de base_dir)
PASS timeout_forcado              ConversionTimeoutError (0,0005 s, interrompido em 0,001 s)
PASS recuperacao_apos_falha       marcadores 3/3 após inválido+timeout
PASS contract_json_confere
PASS requirements_confere
RESULTADO: 16 PASS, 0 FAIL, 0 NOT RUN (total 16 testes, 0,544 s; real 1,620 s)
```

Primeira conversão do processo (fria, import magika/onnxruntime):
0,89–1,48 s nas rodadas anteriores; conversões seguintes do mesmo
processo: ~0,10–0,22 s para os sintéticos pequenos.

### Job real efêmero (`python3 run_job.py`, exit 0)

`job_result.json`: status **PASS**, marcadores **3/3**
(`NASHJOBTITULO1357`, `NASHJOBPARAGRAFO1357`, `NASHJOBITEM1357`),
entrada HTML sintética de 210 bytes, conversão 0,181852 s,
job total 0,183506 s, custo R$ 0. (1ª execução, processo frio:
conversão 0,652439 s, também PASS 3/3.)

### NOT RUN

Nenhum item da entrega ficou NOT RUN: HTML, DOCX e PDF sintéticos foram
gerados e convertidos de verdade, com marcadores comparados.

## Limitações honestas

- **Sintéticos mínimos**: sem tabelas, imagens, estilos complexos,
  cabeçalho/rodapé, PDF escaneado ou documentos reais grandes. Fidelidade
  em documento real não foi medida aqui (validação prévia: 11/11).
- **Sem OCR**: com Azure/LLM desligados, PDF só-imagem não extrai texto
  e cai em `InvalidFileError` (markdown vazio) — comportamento declarado.
- **Timeout fora da thread principal** não mata a thread trabalhadora
  (limite do Python); quem chama recebe o erro, o trabalho pode seguir
  em segundo plano. Em código nativo, o `SIGALRM` só é tratado ao voltar
  ao bytecode Python.
- **Traversal**: qualquer `..` é recusado, mesmo legítimo — quem chama
  passa caminho limpo. Sem `base_dir`, caminho absoluto local é aceito
  (responsabilidade de quem chama); com `base_dir`, o caminho resolvido
  (symlinks inclusive) precisa ficar dentro da base.
- **Assinatura HTML é fraca** (só exige `<` nos primeiros 4 KiB);
  HTML malformado pode converter parcialmente — é o comportamento do
  MarkItDown, não validado além dos marcadores.
- **Instância nova por conversão**: simples e isolado, mas paga o custo
  de inicialização a cada chamada (~0,1–0,2 s quente nos sintéticos).
- **Peso**: venv de 276 MiB (onnxruntime/magika/numpy). Não é algo que
  rode no iPhone nem em host gratuito pequeno sem avaliação — rota
  pensada para execução local/servidor da NASH.
- Limite padrão de 10 MiB não foi exercitado com arquivo grande real;
  só a recusa por limite (configurado pequeno) foi provada.
