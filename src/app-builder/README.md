# App Builder — MVP (NASH90s, objetivo 5)

Descrição em linguagem natural → um arquivo HTML completo e standalone →
validação → salvamento → servido como asset. Sem custo, sem rede externa,
sem reimplementar o que já existe.

## Fluxo

```
prompt
  → generateApp()            src/app-builder/generator.js
  → validateHtmlDocument()   src/app-builder/validate.js (local)
  → validateAppInSandbox()   src/app-builder/validate.js → code.sandbox
  → library.writetext        src/tool-runtime.js dispatchTool → putTextAsset
  → readAssetText()          read-back: o salvo precisa ser idêntico ao gerado
  → GET /api/app-builder/apps/:id   src/app-builder/serve.js
```

Orquestração: `buildAndSaveApp(env, prompt)` em `pipeline.js`. Cada estágio
que falha retorna `{ ok: false, stage, error }` — nunca há sucesso parcial.

## O que é reusado (não duplicado)

- **code.sandbox** — `runIsolatedJavaScript(env, code)` de `src/sandbox.js`
  (Cloudflare Dynamic Worker, rede desligada). O App Builder envia um snippet
  compacto de validação com o HTML embutido como literal JSON; nada do
  aplicativo gerado executa no Worker principal.
- **library.writetext** — `dispatchTool({ toolId: "library.writetext", ... })`
  de `src/tool-runtime.js`, que valida e chama `putTextAsset` de
  `src/assets.js`. Limites herdados: MIME de texto (`text/plain` aqui, pois
  `text/html` não é aceito pelo armazenamento de texto) e **4.000 bytes**.
  Por isso os modelos do gerador são compactos e `generateApp` recusa saídas
  acima de 4 KB em vez de truncar.
- **Leitura** — `readAssetText` de `src/assets.js`, para o read-back e para
  servir.

## Geração (v1)

Determinística e local: detecção de intenção por palavras-chave
(todo/contador/notas/calculadora/página genérica) + modelos compactos
embutidos. Não chama modelo nenhum e não gasta nada. Geração por LLM é um
passo futuro e exigiria aprovação para qualquer inferência paga.

## Servir

O arquivo é salvo como `text/plain` com nome `*.html`. A rota
`GET /api/app-builder/apps/:id` lê o asset, **revalida** o conteúdo e só
então o serve como `text/html; charset=utf-8`, com CSP restritiva
(`default-src 'none'`, só inline script/style, sem conexão externa) e
`X-Content-Type-Options: nosniff`. Conteúdo que não passa na validação nunca
é servido como página.

## Montagem (follow-up — NÃO editar `src/index.js` neste front)

Em `src/index.js`, junto das outras rotas `/api/*`, antes do fallback:

```js
import { handleAppBuilderRequest } from "./app-builder/serve.js";
// ... dentro do fetch(), antes do fallback de assets/estáticos:
const appBuilderResponse = await handleAppBuilderRequest(request, env);
if (appBuilderResponse) return appBuilderResponse;
```

Com as mesmas guardas da rota `/api/assets`: `configured(env)`,
`validSession(request, env.NASH_SESSION_SECRET, env)` (401 sem sessão) e
`sameOrigin` — a autenticação pertence ao `index.js`, não a este módulo.

## Testes

`tests/app-builder/app-builder.test.js` — geração, validação local, validação
na sandbox (com um LOADER falso que executa de verdade o snippet enviado),
round-trip de salvamento via `library.writetext`, rota de asset e o
end-to-end completo com um aplicativo real (todo list).
