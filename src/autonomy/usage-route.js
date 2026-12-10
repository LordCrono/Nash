/* FASE 5 — Lote E (autonomia backend): rota DO do contador de uso.
 *
 * Handler puro sobre `src/autonomy/usage.js`, no molde de
 * `handleNotifyRoute` (src/nashverse/notify.js): o mount no Worker só
 * traduz Request/Response; toda a lógica e todos os testes passam por
 * esta função. `storage` é o adaptador de storage do DO (ctx.storage).
 * Retorna { status, body }.
 *
 * Rotas (base do futuro painel de custo e do portão do Duo):
 *   GET  /api/autonomy/usage          — visão completa do dia (tetos,
 *                                        contagens, restantes, pausas)
 *   GET  /api/autonomy/usage/check    — saldo de um assistente
 *                                        (?assistant=nash|fashionbat)
 *   POST /api/autonomy/usage/check    — idem, corpo { assistant }
 *   POST /api/autonomy/usage/record   — registra UMA chamada concluída
 *                                        { assistant, kind? }; no teto
 *                                        devolve counted:false sem erro
 *                                        (a recusa é resultado, não
 *                                        falha — 200, como o
 *                                        category_disabled do Notify)
 *   PUT  /api/autonomy/usage/limits   — edita os tetos { limits }
 *                                        (base da futura rota de dono)
 *
 * MOUNT (lote de fiação — APLICADO: src/memory.js aceita section
 * "usage" em handleNashverseRoute; src/index.js inclui os caminhos
 * /api/autonomy/usage* no bloco de forward do Nashverse e mapeia
 * section = "usage"; mesmos guardas: configured + validSession +
 * sameOrigin nas escritas + rate limit nas escritas):
 *
 *   src/memory.js — handleNashverseRoute: aceitar section "usage":
 *     if (section !== "notify" && section !== "life" &&
 *         section !== "social" && section !== "usage") { ... 404 }
 *     if (section === "usage") {
 *       const { handleUsageRoute } = await import("./autonomy/usage-route.js");
 *       const outcome = await handleUsageRoute(storage, {
 *         method: typeof payload.method === "string" ? payload.method : "GET",
 *         path: typeof payload.path === "string" ? payload.path : "/api/autonomy/usage",
 *         body: payload.body ?? null,
 *       });
 *       return json(outcome.body, outcome.status);
 *     }
 *
 *   src/index.js — bloco de forward do Nashverse: incluir os caminhos
 *   /api/autonomy/usage* na condição e mapear
 *   `else if (url.pathname.startsWith("/api/autonomy/usage")) section = "usage";`
 *
 * PONTO DE REGISTRO DA CHAMADA (fiação do Duo — APLICADO no lote de
 * fiação): o /api/chat chama o modelo em runNashAgent (src/index.js,
 * persona = duoPersona); o portão é `gateModelCall` (src/index.js), que
 * replica a semântica de `attemptModelCall` por cima desta rota DO:
 * antes do modelo, POST check no DO; depois da chamada concluída, POST
 * record no DO com o author da resposta. Em modo swarm, uma invocação
 * de generate conta como UMA (aproximação documentada em index.js).
 */

import { checkUsage, getUsage, isAssistant, recordModelCall, setDailyLimits } from "./usage.js";

export async function handleUsageRoute(storage, { method, path, body = null, now } = {}) {
  const normalized = typeof path === "string" ? path.replace(/\/+$/, "") || "/" : "/";
  if (normalized === "/api/autonomy/usage") {
    if (method === "GET") return { status: 200, body: await getUsage(storage, { now }) };
    return { status: 405, body: { error: "Método não permitido." } };
  }
  if (normalized === "/api/autonomy/usage/check") {
    if (method !== "GET" && method !== "POST") {
      return { status: 405, body: { error: "Método não permitido." } };
    }
    const assistant = body?.assistant;
    if (!isAssistant(assistant)) {
      return { status: 400, body: { error: `Assistente desconhecido: ${assistant}.` } };
    }
    return { status: 200, body: await checkUsage(storage, assistant, { now }) };
  }
  if (normalized === "/api/autonomy/usage/record") {
    if (method !== "POST") return { status: 405, body: { error: "Método não permitido." } };
    const outcome = await recordModelCall(storage, body?.assistant, { now, kind: body?.kind });
    if (outcome.error) return { status: 400, body: { error: outcome.error } };
    return { status: 200, body: outcome };
  }
  if (normalized === "/api/autonomy/usage/limits") {
    if (method !== "PUT" && method !== "PATCH") {
      return { status: 405, body: { error: "Método não permitido." } };
    }
    const outcome = await setDailyLimits(storage, body?.limits, { now });
    if (!outcome.updated) return { status: 400, body: { error: outcome.error } };
    return { status: 200, body: outcome };
  }
  return { status: 404, body: { error: "Rota não encontrada." } };
}
