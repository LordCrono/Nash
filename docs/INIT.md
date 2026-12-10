# NASH — Inicialização (boot)

> **Verificado 2026-12-09** no clone da branch
> `fix/comfyui-first-png-lcm-fast-path-v1` (head `b0a026d7`, após rebase
> sobre `cba92415`): o Worker subiu com `npx wrangler dev --local`,
> `/api/health` respondeu `status: "online"`, e o fluxo de login por
> senha com `.dev.vars` local devolveu `{"authenticated":true}` + cookie
> `nash_session`, confirmado por `/api/session`. Os valores de health
> abaixo são a saída real local (sem segredos externos — os campos
> ComfyUI são `false` no local; no preview, com os segredos, são
> `true`).

## Ordem de boot

1. **Cloudflare entrega o request ao Worker** (`src/index.js`, export
   default `fetch`).
2. **Metadados / MCP primeiro:** `/.well-known/oauth-protected-resource`
   e `/mcp` são atendidos antes de qualquer outra rota.
3. **Assets ou API:** o que não começa com `/api/` vai para os assets
   (`./public`) — exceto se o Worker responder antes. Tudo sob `/api/`
   passa pelo roteador do Worker (`run_worker_first`).
4. **Guarda global de origem:** request `/api/*` com `Origin` diferente
   do host → `403` (antes das rotas).
5. **Auth por rota:** `/api/auth/*` vai para o proxy Neon Auth.
6. **`/api/health`:** sem auth; devolve o estado dos bindings
   (ver "Health check" abaixo).
7. **Rotas protegidas:** cada uma aplica, nesta ordem, `configured(env)`
   (→ `503` se o ambiente não está configurado), `validSession` (→ `401`
   sem sessão), `sameOrigin` para escritas (→ `403`), rate limit
   (→ `429`).
8. **Montagem dos módulos (ordem no arquivo, `src/index.js:2900-3024`):**
   warm-up do container F4 → App Builder → Beats → Nashverse (forward
   para o Durable Object).
9. **Chat/comando/plano:** `/api/chat`, `/api/command`, `/api/core/plan`
   (→ `404` para qualquer outro `/api/*`).
10. **Durable Object (`src/memory.js`, classe `NashMemory`):** criado sob
    demanda pelo binding `NASH_MEMORY`; o estado vive no SQLite do DO e
    sobrevive à recriação da instância. O alarme do DO (`alarm()`) move a
    fila de tarefas duráveis e dispara a evolução autônoma quando
    habilitada.

## Variáveis obrigatórias

| Variável / binding | Onde | Obrigatório para |
|---|---|---|
| `NASH_SESSION_SECRET` (segredo) | Worker secret | sessões (`validSession`, cookie `nash_session`, 8 h) |
| `LOGIN_RATE_LIMITER` (binding) | `wrangler.jsonc` (`ratelimits`) | `configured()` — sem ele, tudo responde `503` |
| `NASH_MEMORY` (binding DO) | `wrangler.jsonc` (`durable_objects`) | memória, fila, Nashverse, ledger |
| `AI` (binding) | `wrangler.jsonc` (`ai`) | chat, Workers AI, FLUX |
| `NASH_NETWORK_ALLOWED_HOSTS` (var) | `wrangler.jsonc` (`vars`) | `fetch` externo autorizado |
| `COMFYUI_BASE_URL` + `COMFYUI_API_TOKEN` + `COMFYUI_CHECKPOINT` (segredos) | Worker secrets | geração ComfyUI no Studio (F3) |
| `COMFYUI_PROFILE` (var/segredo) | Worker config | perfil do workflow (`sd15-lcm` ou `standard`) |
| `RESEND_API_KEY` + `NASH_OWNER_EMAIL` + `NASH_FROM_EMAIL` (segredos) | Worker secrets | recuperação de senha por e-mail (`recoveryConfigured` no health) |
| `NASH_R2` (binding) | Worker config | biblioteca de assets / App Builder (sem ele, `503` "R2 não conectado") |
| `NASH_CONTROL_ENABLED` (var, preview) | `wrangler.jsonc` (`previews.vars`) | canal de comando no preview |

Como obter/criar cada segredo: ver `DEPLOYMENT.md` (token Cloudflare +
GitHub Actions Secrets) e `docs/PREVIEW_AUTOMATION.md` (preview isolado).
**Regra permanente:** segredo só via fluxo seguro; nunca em código,
chat ou arquivo commitado.

## Health check

```sh
curl -s "$BASE/api/health"
```

Resposta (200, sem auth):

```json
{
  "status": "online",
  "aiConfigured": true,
  "authConfigured": true,
  "memoryConfigured": true,
  "recoveryConfigured": false,
  "comfyuiConfigured": false,
  "comfyuiCheckpointConfigured": false,
  "huggingfaceZeroGpuConfigured": false,
  "huggingfaceZeroGpuAuthenticated": false,
  "kaggleRunnerConfigured": false
}
```

Saída real de `npx wrangler dev --local` sem segredos externos
(2026-12-09). No preview, com os segredos configurados, os campos
`comfyuiConfigured` / `comfyuiCheckpointConfigured` são `true`
(verificado ao vivo 2026-12-09 ~03:32 -03).

Cada campo é um booleano "o binding/segredo existe e tem formato válido"
— não prova que o serviço externo responde. `comfyuiConfigured: true`
significa base + token (≥ 16 chars) presentes; o health do ComfyUI em si
é verificado por rota própria na geração.

## Subir local (desenvolvimento)

```sh
npm install
npm run dev -- --local   # npx wrangler dev --local → http://localhost:8787
```

Sem `--local`, o `wrangler dev` tenta o modo remoto e falha sem
`CLOUDFLARE_API_TOKEN` (ver `docs/BUILD.md`).

1. Confirmar o health: `curl -s http://localhost:8787/api/health`
   deve devolver `status: "online"`.
2. **Sessão local (para as rotas protegidas):** criar `.dev.vars` no
   repo — **nunca commitar** — com senha DE TESTE, local:

   ```sh
   # .dev.vars — só local
   NASH_SESSION_SECRET=<segredo-aleatorio-local-com-32+-chars>
   NASH_LOGIN_PASSWORD=<senha-de-teste-local-com-12+-chars>
   ```

   ```sh
   curl -s -c /tmp/nash-cookies.txt -X POST http://localhost:8787/api/login \
     -H 'Content-Type: application/json' \
     -H 'Origin: http://localhost:8787' \
     -d '{"password":"<senha-de-teste-local>"}'
   # Esperado: {"authenticated":true} + Set-Cookie: nash_session=...
   ```

   O header `Origin` é obrigatório: sem ele o login responde `403`
   `{"error":"Origem não autorizada."}` (a rota exige mesma origem —
   verificado 2026-12-09). Sem `.dev.vars`, a mesma rota responde
   `503` "O login por senha foi substituído pelo código de acesso por
   e-mail."

   No preview o login por senha responde `503` — lá o fluxo é o código
   de acesso por e-mail, feito no navegador.
3. Confirmar a sessão: `curl -s -b /tmp/nash-cookies.txt
   http://localhost:8787/api/session` → `{"authenticated":true}`.
4. **Atenção:** `configured()` exige o rate limiter com `limit`
   chamável. No modo local o Wrangler provê o binding (miniflare) —
   verificado: login e sessão funcionaram sem `--remote`. Sem o
   binding, as rotas protegidas respondem `503` "Autenticação ainda
   não está configurada". Sem `NASH_SESSION_SECRET`, só o login por
   senha responde `503`; as rotas protegidas continuam funcionando
   pela via Neon Auth (que exige apenas o DO + o limiter).

## Smoke test (fumaça)

Após subir, rodar o roteiro completo em
`~/workspace/nash90s/f7-live-check.md` (§8 — 32 verificações dos mounts
+ health/auth/chat/filas). Registrar o placar real (`__ / 32`); se algum
passo falhar, corrigir a CAUSA no código e re-rodar — nunca enfraquecer
o teste.

## O que NÃO fazer no boot

- Não subir o Worker sem `NASH_SESSION_SECRET` e esperar que o login
  por senha funcione (responde `503`); sem o binding do rate limiter,
  as rotas protegidas respondem `503`.
- Não gerar PNG no Studio sem o compute da F3 ligado (ver o roteiro,
  §6).
- Não commitar `.dev.vars`, `.env` ou qualquer arquivo com segredo.
- Não declarar o boot "ok" sem o health `online` + sessão válida +
  suíte verde.
