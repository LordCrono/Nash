# NASH Preview — execução isolada

## Escopo
O workflow `.github/workflows/nash-preview.yml` publica somente o ambiente de Preview configurado para a branch `feat/nash-evolver-foundation`. Esta rotina não faz merge de pull request e não publica na produção.

## Gatilhos
O workflow pode ser iniciado manualmente pelo GitHub Actions ou por um push na branch de desenvolvimento. O job só executa quando a variável de repositório `NASH_PREVIEW_ENABLED` está definida exatamente como `true` (minúsculo).

## Configuração necessária
Secrets exigidos pelo workflow: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `NASH_LOGIN_PASSWORD`. Os valores devem permanecer exclusivamente nos GitHub Actions Secrets; nunca registrar valores neste documento, em commits ou logs.

## Verificação
Um evento de push cria uma execução do workflow, mas isso não prova que o deploy terminou. Confirmar no GitHub Actions que o job foi executado e terminou com sucesso; `skipped`, `failure` ou `cancelled` não significam Preview publicado.
