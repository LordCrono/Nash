/* FASE 5 — Lote E (autonomia backend): contador diário de chamadas de
 * modelo por assistente.
 *
 * Evidência central da Fase 6 (auditoria Nashverse §5): cada chamada de
 * modelo é contada por assistente, tetos diários pausam sem gastar chamada
 * extra, e o contador zera na virada do dia. Módulo PURO — nenhuma rota,
 * nenhuma fiação.
 *
 * Fiação (lote E, aplicado): rotas /api/autonomy/usage* montadas no DO
 * (src/memory.js, section "usage") e no Worker (src/index.js, bloco
 * Nashverse); o /api/chat passa pelo portão em runNashAgent via
 * `gateModelCall` (src/index.js), que replica esta semântica por cima
 * da rota DO — o Worker não tem storage direto. O owner no ledger é
 * campo opcional em src/durable-work-ledger.js (não preenchido no call
 * site de fundo: sem fonte confiável de autor). Pendente para outro
 * lote: o portão no background-agent (o DO tem storage, dá para usar
 * `attemptModelCall` direto lá) e o portão no caminho swarm direto
 * sem Workers AI.
 *
 * Persistência: UMA chave nova no DO NashMemory, nada de segundo
 * armazenamento — `nash:assistant-usage:v1`:
 *   { version, updatedAt, day, limits, counts, pausedAt }
 *   day      — dia UTC ("YYYY-MM-DD") a que os contadores pertencem.
 *   limits   — teto diário por assistente (editável via API no lote de
 *              fiação; os números finais são do dono — Q4 do plano F5).
 *   counts   — chamadas CONTADAS no dia corrente, por assistente.
 *   pausedAt — ISO de quando o teto foi atingido naquele dia (null se não).
 *
 * Regras honestas:
 *   - TODAS as chamadas contam, inclusive imagem (FLUX) — I1 / HUNK 4:
 *     `kind: "image"` conta 1 no teto diário do assistente, como
 *     qualquer chamada de modelo. É onde está o custo pago/GPU; imagem
 *     fora do teto era o buraco que o I1 fecha. Sem contador
 *     (storage indisponível), `attemptModelCall` RECUSA (fail-closed),
 *     nunca executa sem contar.
 *   - Conta-se a chamada CONCLUÍDA: se o modelo lançar erro, nada é
 *     incrementado (a tentativa não virou chamada útil; o erro propaga
 *     para o chamador). O teto existe para travar loops que consomem
 *     modelo de verdade, não para punir falha externa.
 *   - No teto, a recusa é uma MENSAGEM HONESTA gerada aqui, sem nenhuma
 *     chamada de modelo: `attemptModelCall` devolve { allowed: false,
 *     message } sem invocar o `callModel` passado.
 *   - Virada de dia (UTC): qualquer leitura/escrita com `day` diferente
 *     do registrado zera os contadores e limpa `pausedAt`, preservando
 *     os tetos configurados.
 *   - Atomicidade: toda leitura-modificação-escrita acontece dentro de
 *     UMA transação do storage (`withStore`, molde nashverse/store.js —
 *     o DO real serializa transações). Para o incremento junto ao
 *     registro de tool-run, a fiação usa `recordModelCallInStore` dentro
 *     da MESMA transação do tool-run, nunca uma transação separada.
 *   - Assistentes válidos: os do Duo ("nash", "fashionbat"), mesmos de
 *     DUO_MISSION_AUTHORS. Desconhecido é recusado, nunca contado.
 */

import { withStore, readRecord, writeRecord, isoNow } from "../nashverse/store.js";
import { DUO_MISSION_AUTHORS } from "../mission-sequencer.js";

export const ASSISTANT_USAGE_KEY = "nash:assistant-usage:v1";

/* Tetos diários default (conservadores). O gate de eficiência do Duo é
 * uma chamada de modelo por mensagem; 100/dia para o NASH cobre uso
 * intenso no chat + jobs de fundo, 60/dia para a FashionBat cobre as
 * intervenções dela (ela só fala quando agrega valor). Os números finais
 * são do dono (Q4) e mudam via API no lote de fiação — nunca em código
 * sem revisão. */
export const DEFAULT_DAILY_LIMITS = Object.freeze({ nash: 100, fashionbat: 60 });

export const ASSISTANT_DISPLAY_NAMES = Object.freeze({
  nash: "NASH",
  fashionbat: "FashionBat",
});

export function isAssistant(value) {
  return DUO_MISSION_AUTHORS.includes(value);
}

/* I1 / HUNK 4: toda chamada de modelo conta, inclusive imagem (FLUX).
 * O kind só existe para proveniência; nenhum kind escapa do teto. */
export function shouldCountModelCall(kind) {
  return true;
}

function dayOf(now) {
  return isoNow(now).slice(0, 10);
}

function validLimit(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

function emptyUsageRecord(day) {
  return {
    day,
    limits: { ...DEFAULT_DAILY_LIMITS },
    counts: { nash: 0, fashionbat: 0 },
    pausedAt: { nash: null, fashionbat: null },
    version: 0,
    updatedAt: null,
  };
}

/* Normaliza um registro lido (legado/incompleto nunca quebra a leitura)
 * e aplica a virada de dia: dia diferente zera contadores e pausedAt,
 * preservando os tetos configurados. Puro — não escreve nada. */
export function normalizeUsageRecord(raw, now) {
  const day = dayOf(now);
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const limits = { ...DEFAULT_DAILY_LIMITS };
  if (record.limits && typeof record.limits === "object" && !Array.isArray(record.limits)) {
    for (const assistant of DUO_MISSION_AUTHORS) {
      if (validLimit(record.limits[assistant])) limits[assistant] = record.limits[assistant];
    }
  }
  const counts = { nash: 0, fashionbat: 0 };
  const pausedAt = { nash: null, fashionbat: null };
  const sameDay = typeof record.day === "string" && record.day === day;
  if (sameDay) {
    for (const assistant of DUO_MISSION_AUTHORS) {
      const count = record.counts?.[assistant];
      if (Number.isSafeInteger(count) && count >= 0) counts[assistant] = count;
      const paused = record.pausedAt?.[assistant];
      if (typeof paused === "string" && paused) pausedAt[assistant] = paused;
    }
  }
  return {
    day,
    limits,
    counts,
    pausedAt,
    version: Number.isSafeInteger(record.version) && sameDay ? record.version : 0,
    updatedAt: typeof record.updatedAt === "string" && sameDay ? record.updatedAt : null,
  };
}

function usageView(record) {
  const counts = {};
  const remaining = {};
  const paused = {};
  for (const assistant of DUO_MISSION_AUTHORS) {
    counts[assistant] = record.counts[assistant];
    remaining[assistant] = Math.max(0, record.limits[assistant] - record.counts[assistant]);
    paused[assistant] = record.counts[assistant] >= record.limits[assistant];
  }
  return {
    day: record.day,
    limits: { ...record.limits },
    counts,
    remaining,
    paused,
    pausedAt: { ...record.pausedAt },
    version: record.version,
    updatedAt: record.updatedAt,
  };
}

function assistantView(view, assistant) {
  return {
    day: view.day,
    assistant,
    count: view.counts[assistant],
    limit: view.limits[assistant],
    remaining: view.remaining[assistant],
    paused: view.paused[assistant],
    pausedAt: view.pausedAt[assistant],
  };
}

/* Mensagem honesta de pausa: diz o que aconteceu, quanto foi usado, que
 * nenhuma chamada extra foi feita e quando o contador zera. Não referencia
 * rota que ainda não existe. Gerada localmente, sem modelo. */
export function buildPausedMessage(assistant, view) {
  const who = ASSISTANT_DISPLAY_NAMES[assistant] || assistant;
  const item = assistantView(view, assistant);
  return (
    `Pausa automática: ${who} atingiu o teto diário de ${item.limit} chamadas de modelo ` +
    `(${item.count}/${item.limit} hoje, ${item.day}). Nenhuma chamada extra foi feita — ` +
    `esta resposta não consumiu modelo. O contador zera à meia-noite (UTC) e ${who} ` +
    `volta sozinha. O teto pode ser ajustado pelo dono.`
  );
}

/* Checagem de saldo SEM escrever e SEM incrementar, sobre um store já
 * aberto (dentro de transação ou não). A fiação chama isto ANTES de
 * invocar o modelo. */
export async function checkLimitInStore(store, assistant, { now } = {}) {
  if (!isAssistant(assistant)) {
    return { allowed: false, error: `Assistente desconhecido: ${assistant}.` };
  }
  const record = normalizeUsageRecord(await readRecord(store, ASSISTANT_USAGE_KEY, null), now);
  const view = usageView(record);
  const item = assistantView(view, assistant);
  return {
    allowed: !item.paused,
    ...item,
    message: item.paused ? buildPausedMessage(assistant, view) : null,
  };
}

/* Incremento atômico sobre um store já aberto. A fiação chama isto DENTRO
 * da mesma transação que registra o tool-run — nunca separado. Recusa
 * incrementar além do teto (defesa em profundidade: nem a chamada direta
 * ultrapassa o limite). */
export async function recordModelCallInStore(store, assistant, { now, kind } = {}) {
  if (!isAssistant(assistant)) {
    return { counted: false, error: `Assistente desconhecido: ${assistant}.` };
  }
  const record = normalizeUsageRecord(await readRecord(store, ASSISTANT_USAGE_KEY, null), now);
  const view = usageView(record);
  const item = assistantView(view, assistant);
  if (item.paused) {
    return {
      counted: false,
      reason: "limit_reached",
      ...item,
      message: buildPausedMessage(assistant, view),
    };
  }
  const next = {
    ...record,
    counts: { ...record.counts, [assistant]: record.counts[assistant] + 1 },
    pausedAt: { ...record.pausedAt },
  };
  if (next.counts[assistant] >= next.limits[assistant]) {
    next.pausedAt[assistant] = isoNow(now);
  }
  const saved = await writeRecord(store, ASSISTANT_USAGE_KEY, next);
  const savedView = usageView(saved);
  return { counted: true, ...assistantView(savedView, assistant) };
}

/* Envelopes transacionais (molde nashverse): abrem a transação e delegam
 * às variantes InStore. */
export async function recordModelCall(storage, assistant, options = {}) {
  return withStore(storage, (store) => recordModelCallInStore(store, assistant, options));
}

export async function checkUsage(storage, assistant, options = {}) {
  return withStore(storage, (store) => checkLimitInStore(store, assistant, options));
}

export async function getUsage(storage, { now } = {}) {
  const record = await withStore(storage, (store) => readRecord(store, ASSISTANT_USAGE_KEY, null));
  return usageView(normalizeUsageRecord(record, now));
}

/* Edição dos tetos (base da futura rota POST /api/autonomy/usage — só
 * dono, no lote de fiação). Valida tudo antes de escrever; contadores do
 * dia corrente são preservados. Um teto novo ABAIXO do uso atual pausa o
 * assistente imediatamente (paused deriva de count >= limit). */
export async function setDailyLimits(storage, limits, { now } = {}) {
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) {
    return { updated: false, error: "Tetos inválidos." };
  }
  for (const [assistant, value] of Object.entries(limits)) {
    if (!isAssistant(assistant)) return { updated: false, error: `Assistente desconhecido: ${assistant}.` };
    if (!validLimit(value)) return { updated: false, error: `Teto inválido para ${assistant}: ${value}.` };
  }
  if (Object.keys(limits).length === 0) return { updated: false, error: "Nenhum teto informado." };
  return withStore(storage, async (store) => {
    const record = normalizeUsageRecord(await readRecord(store, ASSISTANT_USAGE_KEY, null), now);
    const next = { ...record, limits: { ...record.limits, ...limits } };
    const saved = await writeRecord(store, ASSISTANT_USAGE_KEY, next);
    return { updated: true, ...usageView(saved) };
  });
}

/* Portão completo para o chamador de modelo (futura fiação em /api/chat e
 * no loop de agente): checa o teto ANTES de invocar o modelo; no teto,
 * devolve a mensagem honesta sem invocar `callModel` nenhuma vez; fora do
 * teto, invoca o modelo UMA vez e conta a chamada concluída. Imagem
 * (kind "image") conta como qualquer chamada (I1 / HUNK 4). Storage
 * indisponível (check ou record lançando) → RECUSA fail-closed, sem
 * invocar o modelo (check) — o módulo nunca executa sem contar.
 * `callModel` é uma
 * função () => Promise<qualquer coisa>; o resultado volta intacto em
 * `result`. Erro do modelo propaga e NÃO é contado. */
export async function attemptModelCall(storage, assistant, callModel, { now, kind } = {}) {
  if (typeof callModel !== "function") {
    return { allowed: false, counted: false, error: "callModel inválido." };
  }
  if (!isAssistant(assistant)) {
    return { allowed: false, counted: false, error: `Assistente desconhecido: ${assistant}.` };
  }
  let check;
  try {
    check = await checkUsage(storage, assistant, { now });
  } catch {
    return { allowed: false, counted: false, error: "Contador de uso indisponível." };
  }
  if (!check.allowed) {
    return { allowed: false, counted: false, reason: "limit_reached", message: check.message, ...check };
  }
  const result = await callModel();
  let recorded;
  try {
    recorded = await recordModelCall(storage, assistant, { now, kind });
  } catch {
    return { allowed: true, counted: false, reason: "usage_record_failed", result };
  }
  return { allowed: true, counted: recorded.counted === true, result, ...recorded };
}
