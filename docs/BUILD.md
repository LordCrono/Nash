# NASH — Build

> **Verificado 2026-12-09** no clone da branch
> `fix/comfyui-first-png-lcm-fast-path-v1` (head `b0a026d7`, após rebase
> sobre `cba92415`, Node v24.22.1): cada comando abaixo foi executado e
> a saída registrada. `npm install` instalou 83 pacotes; `npm test`
> passou 1105/1105; `npx wrangler dev --local` subiu e respondeu
> `/api/health` com `status: "online"`. `npm run deploy` NÃO foi
> executado (exige aprovação explícita — ver "Publicar").

## Requisitos

- Node.js 20 ou superior (`package.json`: `"engines": {"node": ">=20"}`).
- `npm` (vem com o Node).
- Wrangler — dependência de desenvolvimento (`"wrangler": "^4.135.0"`,
  instalada por `npm install`; não instalar globalmente sem motivo).

## Instalar

```sh
npm install
```

Instala as dependências declaradas em `package.json` (hoje: só `wrangler`
como `devDependency`). Sem dependências de produção.

## Rodar a suíte de testes

```sh
npm test
# Equivale a: node --test
```

- A suíte usa o executor de testes do Node (`node:test`); não há outro
  framework de testes.
- Último verde conhecido na branch `fix/comfyui-first-png-lcm-fast-path-v1`:
  **1034/1034** no head `c293d42` (CI verde, 2026-12-09 ~03:28 -03).
  **1105/1105** no head `b0a026d7` (local, pós-rebase sobre `cba92415`,
  verificado pela F7 2026-12-09 ~05:30 -03 — CI do novo head pendente).
- Regra: rodar a suíte completa ANTES e DEPOIS de cada lote de mudança;
  um lote só está pronto com a suíte verde após ele.

## Rodar o Worker local

```sh
npm run dev -- --local
# Equivale a: npx wrangler dev --local
```

- Sobe o Worker em `http://localhost:8787` (porta padrão do Wrangler).
- **Usar `--local`:** o `npm run dev` sem flag tentou o modo remoto e
  falhou neste ambiente (`Failed to start the remote proxy session` —
  exige `CLOUDFLARE_API_TOKEN` num ambiente não interativo). O modo
  local (miniflare) funciona sem token e provê os bindings
  (`NASH_MEMORY`, `LOGIN_RATE_LIMITER`, `AI`) localmente.
- Ponto de entrada: `./src/index.js` (`wrangler.jsonc`: `"main"`).
- Assets estáticos servidos de `./public` (PWA/Studio); as rotas
  `/api/*`, `/mcp` e `/.well-known/*` passam pelo Worker antes dos
  assets (`run_worker_first`).
- Compatibilidade: `compatibility_date: "2026-11-04"`.

## Publicar (deploy)

```sh
npm run deploy
# Equivale a: npx wrangler deploy
```

- **Não executar sem aprovação explícita do usuário.** Não há deploy
  automático em produção.
- O ambiente de Preview é isolado da produção; o workflow `NASH Preview`
  publica um ambiente isolado quando habilitado e executa smoke tests —
  usar sempre a URL produzida pelo run mais recente.

## Outros scripts

```sh
npm run research:benchmark
# Equivale a: node scripts/run-research-benchmark.js
```

- Sem flags, roda em **dry-run**: nenhuma chamada externa é feita
  (saída JSON com `mode: "dry-run"`). A execução real exige
  `--run --confirm-cost` e chaves de provedor (`OPENAI_API_KEY`,
  `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` ou `DEEPSEEK_API_KEY`) — só
  rodar com autorização, pois pode gerar custo.

## Configuração do Worker (`wrangler.jsonc`)

| Item | Valor |
|---|---|
| Nome | `nash` |
| Bindings de IA | `AI` (Workers AI) |
| Durable Object | `NASH_MEMORY` → classe `NashMemory` (SQLite) |
| Rate limiter | `LOGIN_RATE_LIMITER` (5 req / 60 s por chave, namespace `948372615`; no preview, `948372616`) |
| Variáveis | `NASH_NETWORK_ALLOWED_HOSTS` (hosts permitidos para `fetch` externo — ver `docs/ARQUITETURA.md` / `src/network.js`) |
| Vars de preview | `NASH_CONTROL_ENABLED: "true"`, `NASH_AUTH_ORIGIN: "https://feat-nash-unified-password-video-studio-nash.craftg131.workers.dev"` |

Segredos (senhas, tokens, chaves) **nunca** vão para `wrangler.jsonc`,
para o código ou para o chat — só em GitHub Actions Secrets /
Cloudflare Worker Secrets (ver `DEPLOYMENT.md` e `docs/INIT.md`).

## CI

- Workflow `NASH CI` executa a suíte automatizada a cada push.
- Workflow `NASH Preview` publica o ambiente isolado + smoke tests.
- Deploy de Preview é ignorado (`skipped`) nos runs de CI de testes —
  ver o status do commit na API do GitHub antes de contar qualquer %.
