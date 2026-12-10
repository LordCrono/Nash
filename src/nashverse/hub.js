/* NASHVERSE — Hub (Fase 6, K-07).
 *
 * O hub agrega o estado dos seis módulos do Nashverse (K-01–K-06) em uma
 * única chamada. O hub NÃO persiste nada próprio: não há chave de hub no
 * storage — ele só lê de cada módulo e delega qualquer escrita ao módulo
 * dono (nenhuma rota de escrita é criada aqui). Cada submódulo é injetado
 * (parâmetro `modules`), então trocar qualquer um por um stub que satisfaça
 * seu contrato não muda a agregação; se um submódulo falha, o erro é
 * propagado com o nome do submódulo, sem mascarar.
 *
 * Fiação: GET /api/hub no bloco Nashverse de src/index.js (section "hub")
 * → handleNashverseRoute em src/memory.js → handleHubRoute aqui.
 */

import { listAgents } from "./registry.js";
import { listNotifications } from "./notify.js";
import { listPosts } from "./social.js";
import { getLifeRoomState } from "./npc-life.js";
import { listDecisions, getUserPrefs } from "./shared.js";

export const HUB_PATH = "/api/hub";

/* Módulos reais por padrão; injetáveis para o teste de troca (K-07). */
export const DEFAULT_HUB_MODULES = {
  registry: listAgents,
  notify: listNotifications,
  social: listPosts,
  life: getLifeRoomState,
  sharedDecisions: listDecisions,
  sharedPrefs: getUserPrefs,
};

const SECTION_ORDER = [
  ["agents", "registry"],
  ["notifications", "notify"],
  ["posts", "social"],
  ["lifeRoom", "life"],
  ["decisions", "sharedDecisions"],
  ["prefs", "sharedPrefs"],
];

/* Agrega o estado dos seis módulos em uma única chamada. Cada função de
 * módulo recebe (storage, { now }) — a mesma assinatura dos módulos reais.
 * Erro de um submódulo é propagado com o nome dele, sem mascarar. */
export async function getHubState(storage, { now, modules = DEFAULT_HUB_MODULES } = {}) {
  const state = {};
  for (const [section, moduleName] of SECTION_ORDER) {
    const read = modules[moduleName];
    if (typeof read !== "function") {
      throw new Error(`Hub: submódulo ausente: ${moduleName}.`);
    }
    try {
      state[section] = await read(storage, { now });
    } catch (error) {
      throw new Error(`Hub: falha em ${moduleName}: ${error?.message || error}`);
    }
  }
  return state;
}

/* Rota pura de leitura para /api/hub. Returns { status, body }. */
export async function handleHubRoute(storage, { method, path, now, modules } = {}) {
  const normalized = typeof path === "string" ? path.replace(/\/+$/, "") || "/" : "/";
  if (normalized !== HUB_PATH) return { status: 404, body: { error: "Rota não encontrada." } };
  if (method !== "GET") return { status: 405, body: { error: "Método não permitido." } };
  const state = await getHubState(storage, { now, modules });
  return { status: 200, body: state };
}
