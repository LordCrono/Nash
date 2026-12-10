// App Builder — servir o aplicativo salvo como asset.
//
// O arquivo é salvo pelo library.writetext como texto (text/plain, nome
// *.html) porque o armazenamento de texto não aceita text/html. A rota
// /api/app-builder/apps/:id lê o asset, revalida o conteúdo com
// validateHtmlDocument e só então o serve como text/html — um conteúdo que não
// passe na validação nunca é servido como página.
//
// Autenticação NÃO vive aqui: a montagem em src/index.js deve aplicar as
// mesmas guardas da rota /api/assets (configured + validSession + sameOrigin
// para escrita). Ver README.md e o snippet de montagem no relatório.
//
// A montagem é uma linha em src/index.js — este módulo não edita index.js:
//   import { handleAppBuilderRequest } from "./app-builder/serve.js";
//   const appBuilderResponse = await handleAppBuilderRequest(request, env);
//   if (appBuilderResponse) return appBuilderResponse;

import { readAssetText } from "../assets.js";
import { validateHtmlDocument } from "./validate.js";

export const APP_BUILDER_ROUTE_PREFIX = "/api/app-builder/apps/";

export function appBuilderAssetUrl(assetId) {
  return APP_BUILDER_ROUTE_PREFIX + assetId;
}

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'";

// Serve um aplicativo construído. Retorna { response } ou { error, status }.
export async function serveBuiltApp(env, assetId) {
  if (!env || !env.NASH_R2 || typeof env.NASH_R2.get !== "function") {
    return { error: "O armazenamento R2 não está conectado.", status: 503 };
  }
  const stored = await readAssetText(env.NASH_R2, assetId);
  if (stored.error) {
    return { error: stored.error, status: stored.status || 404 };
  }
  if (typeof stored.name !== "string" || !stored.name.toLowerCase().endsWith(".html")) {
    return { error: "Aplicativo não encontrado.", status: 404 };
  }
  const validation = validateHtmlDocument(stored.content);
  if (!validation.valid) {
    return { error: "O conteúdo armazenado não passou na validação do App Builder.", status: 502 };
  }
  return {
    response: new Response(stored.content, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": CSP,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(stored.name),
      },
    }),
  };
}

// Roteador mínimo para a montagem em src/index.js. Retorna null quando o
// caminho não é do App Builder (o index.js segue para as outras rotas).
export async function handleAppBuilderRequest(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(APP_BUILDER_ROUTE_PREFIX)) return null;
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Método não permitido." }), {
      status: 405,
      headers: { "content-type": "application/json" },
    });
  }
  const assetId = url.pathname.slice(APP_BUILDER_ROUTE_PREFIX.length);
  if (!assetId || assetId.includes("/")) {
    return new Response(JSON.stringify({ error: "Identificador de arquivo inválido." }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const served = await serveBuiltApp(env, assetId);
  if (served.response) return served.response;
  return new Response(JSON.stringify({ error: served.error }), {
    status: served.status || 404,
    headers: { "content-type": "application/json" },
  });
}
