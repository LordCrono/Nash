/* FASE 5 — Lote B (APK backend): status honesto do bridge APK.
 *
 * O bridge nasce OFFLINE: não há host APK provisionado neste ambiente
 * (o host Oracle Cloud — ou um runner KVM aceito como prova — é um
 * passo do dono, fora do código). O backend expõe o status REAL e
 * nunca finge um host: `available` é false, `runtime` é "sem_ambiente",
 * e abrir sessão devolve 501 honesto em vez de uma sessão fingida.
 *
 * Persistência: UMA chave nova no DO NashMemory, mesmo molde das
 * seções do Nashverse — `nash:apk-sessions:v1`:
 *   { sessions: [], version, updatedAt }
 * Sessões só passam a existir quando um runtime real for provisionado;
 * até lá a lista é vazia e honesta.
 *
 * Módulo PURO de rota (sem fetch, sem segredo): recebe o storage do DO
 * e devolve { body, status }, no molde de src/nashverse/notify.js.
 */

import { withStore, readRecord } from "./store.js";

export const APK_SESSIONS_KEY = "nash:apk-sessions:v1";

/* Sem runtime provisionado, nenhum host existe para reportar. Constante
 * documentada — não há variável de ambiente que ligue um host aqui;
 * quando o dono provisionar o host, este módulo ganha a leitura real
 * dele em vez de um flag inventado. */
export const APK_RUNTIME = "sem_ambiente";

export const APK_UNAVAILABLE_REASON =
  "Nenhum runtime APK provisionado neste ambiente. O host (Oracle Cloud " +
  "ou runner KVM aceito como prova) é um passo do dono; o backend expõe " +
  "apenas o status real, sem fingir um host.";

async function readSessions(storage) {
  const record = await withStore(storage, (store) => readRecord(store, APK_SESSIONS_KEY, null));
  const sessions = record && Array.isArray(record.sessions) ? record.sessions : [];
  return { sessions };
}

export async function getApkStatus(storage) {
  const { sessions } = await readSessions(storage);
  return {
    available: false,
    runtime: APK_RUNTIME,
    reason: APK_UNAVAILABLE_REASON,
    sessions: sessions.length,
  };
}

export async function listApkSessions(storage) {
  const { sessions } = await readSessions(storage);
  return { sessions };
}

export async function handleApkRoute(storage, { method, path, body } = {}) {
  const normalizedPath = typeof path === "string" ? path : "/api/apk/status";
  if (method === "GET" && normalizedPath === "/api/apk/status") {
    return { body: await getApkStatus(storage), status: 200 };
  }
  if (method === "GET" && normalizedPath === "/api/apk/sessions") {
    return { body: await listApkSessions(storage), status: 200 };
  }
  if (method === "POST" && normalizedPath === "/api/apk/sessions") {
    /* Sem runtime não há onde abrir a sessão: 501 honesto, nunca uma
     * sessão fingida. O corpo é ignorado — nada é persistido. */
    return { body: { error: "Nenhum runtime APK provisionado neste ambiente; não é possível abrir uma sessão." }, status: 501 };
  }
  return { body: { error: "Rota APK desconhecida." }, status: 404 };
}
