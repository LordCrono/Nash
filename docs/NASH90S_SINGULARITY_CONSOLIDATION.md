# NASH90s — Consolidação Singular

Status: em andamento  
Branch de trabalho: `integration/nash90s-singularity-consolidation-v1`  
Base inicial: PR #198, commit `6eab4b2056a29eb579a09378b256ffd58aa7269b`  
Data do checkpoint: 2026-12-04

## Limites autorizados

- Implementar e consolidar somente nesta branch.
- Preservar `main`, PRs e checkpoints de origem.
- Não fazer merge, deploy, alterar secrets, habilitar billing ou iniciar GPU/Kaggle sem autorização específica.
- Não declarar recursos concluídos sem teste reproduzível e evidência de execução real.

## Primeiro checkpoint

- [x] Branch de consolidação criada a partir do HEAD confirmado da PR #198.
- [x] `.github/workflows/nash-ci.yml` atualizado para executar em push nesta branch.
- [x] `.github/workflows/nash-tests.yml` atualizado para executar em push nesta branch.
- [x] Conteúdo dos dois workflows relido na branch e presença do filtro confirmada.
- [ ] Execuções CI/Testes para os commits desta branch ainda não apareceram na consulta de Actions.
- [ ] Reexecutar e diagnosticar a suíte completa; não presumir aprovação.
- [ ] Comparar e portar seletivamente correções do Work Ledger da PR #166 e PRs #225–#228.
- [ ] Reconciliar alterações intencionais de `main` antes de propor integração.
- [ ] Validar o fluxo real Studio → runner gratuito autorizado → ComfyUI → PNG recuperada.
- [ ] Só após PNG comprovada, avançar para vídeo MP4.

## Regra de evidência

Código presente, testes estáticos, mocks e checks de CI são evidências distintas. A primeira PNG só será considerada concluída quando um artefato PNG real for gerado pelo fluxo do NASH, recuperado e validado no Studio. O mesmo princípio vale para MP4.

## Histórico de commits desta branch

- `9708a1470cd20794de6f1432d9dd2c5bd65b96ad` — habilita NASH CI em push nesta branch.
- `79b4bd6db78b12343336d97696d1b08d34a21fa6` — habilita NASH Tests em push nesta branch.

Nenhuma alteração foi feita em `main`; nenhum merge, deploy, alteração de credenciais, uso de GPU ou consumo de créditos ocorreu neste checkpoint.
