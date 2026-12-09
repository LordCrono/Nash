/* NASHVERSE — Trigger Evaluator (Fase 5, Lote F) — validado no clone
 * (branch fix/comfyui-first-png-lcm-fast-path-v1, suíte 1011/1011).
 *
 * UM avaliador servindo NPC Life, Notify e Social — nunca três avaliadores.
 * Ele lê fontes REAIS (etapas de missão confirmadas pelo mission-sequencer,
 * melhorias com PR real, posts reais do feed) e emite eventos do sistema
 * através de applySystemEvent() + uma notificação via createNotification().
 * Nada aqui inventa evento: sem fonte real, nada é emitido.
 *
 * Reutilização (nenhuma lógica duplicada):
 *   - npc-life.js: buildMissionEvent / buildMissionFailureEvent (o sequencer
 *     é a autoridade — uma conclusão que ele não confirma nunca vira
 *     evento), applySystemEvent (validação + teto diário + persistência),
 *     MAX_LIFE_EVENTS_PER_DAY.
 *   - notify.js: createNotification (prefs, dedupe, rate limit).
 *   - social.js: só a forma do post (id/author/content/category) — o
 *     avaliador não reescreve o feed, apenas observa posts novos.
 *   - store.js: readRecord / isoNow (leitura do log da LIFE ROOM).
 *
 * Teto diário: o avaliador conta os eventos de hoje no log da LIFE ROOM
 * ANTES de emitir e nunca emite além de MAX_LIFE_EVENTS_PER_DAY (50/dia).
 * Candidatos além do teto voltam em `skipped` com reason "daily_cap" —
 * recusados, nunca silenciosamente descartados nem transformados em
 * reação falsa.
 *
 * Dedupe: um sourceId já presente no log nunca é emitido de novo, então
 * reavaliar as mesmas fontes é idempotente.
 *
 * SEM FIAÇÃO: este módulo não é chamado por ninguém ainda. A fiação
 * (chamada a partir de alarm() + painel) é lote seguinte e NÃO está aqui.
 */

import { isRecordedMissionStepCompleted } from "../mission-sequencer.js";
import {
  applySystemEvent,
  buildMissionEvent,
  buildMissionFailureEvent,
  LIFE_EVENTS_KEY,
  MAX_LIFE_EVENTS_PER_DAY,
} from "./npc-life.js";
import { createNotification, NOTIFY_CATEGORIES } from "./notify.js";
import { readRecord, isoNow } from "./store.js";

export const EVALUATOR_CURSOR_NOTE =
  "Sem chave própria: o dedupe usa o log da LIFE ROOM (sourceId).";

/* Categoria da notificação por tipo de evento. "ideas" não existe no
 * Notify — cai em "updates". */
function notifyCategoryFor(event, source) {
  if (event.type.startsWith("mission.")) return "missions";
  if (event.type.startsWith("improvement.")) return "projects";
  if (event.type === "social.post_created") {
    const category = source?.category;
    return NOTIFY_CATEGORIES.includes(category) ? category : "updates";
  }
  return "updates";
}

function notifyTextFor(event) {
  const payload = event.payload || {};
  switch (event.type) {
    case "mission.completed":
      return {
        title: `Missão ${payload.missionId} concluída`,
        message: `${payload.stepsCompleted}/${payload.stepsTotal} etapas com evidência.`,
      };
    case "mission.step_completed":
      return {
        title: `Etapa ${payload.stepIndex + 1} da missão ${payload.missionId} concluída`,
        message: `${payload.stepsCompleted}/${payload.stepsTotal} etapas com evidência.`,
      };
    case "mission.failed":
      return {
        title: `Missão ${payload.missionId} travou`,
        message: `Etapa ${payload.stepIndex + 1}: ${payload.reason || "falha"}.`,
      };
    case "improvement.opened":
      return {
        title: `PR #${payload.prNumber} aberto`,
        message: String(payload.title || "").slice(0, 200),
      };
    case "improvement.merged":
      return {
        title: `PR #${payload.prNumber} fundido`,
        message: String(payload.title || "").slice(0, 200),
      };
    case "social.post_created":
      return {
        title: "Nova publicação no feed",
        message: String(payload.title || "").slice(0, 200),
      };
    default:
      return { title: `Evento ${event.type}`, message: payload.missionId || payload.title || "" };
  }
}

/* Constrói o evento de uma melhoria real (PR aberto/fundido). Puro, para
 * teste direto. Retorna { event } ou { error }. */
export function buildImprovementEvent({ prNumber, title, merged = false, author = "nash", now } = {}) {
  if (!Number.isInteger(prNumber) || prNumber <= 0) return { error: "prNumber inválido." };
  if (typeof title !== "string" || !title.trim()) return { error: "Título da melhoria vazio." };
  if (author !== "nash" && author !== "fashionbat") return { error: `Autor inválido: ${author}.` };
  return {
    event: {
      type: merged ? "improvement.merged" : "improvement.opened",
      author,
      sourceId: `improvement:${prNumber}:${merged ? "merged" : "opened"}`,
      payload: { prNumber, title: title.trim() },
      createdAt: isoNow(now),
    },
  };
}

/* Constrói o evento de um post real do feed. Só autores NPC (nash /
 * fashionbat) viram evento da LIFE ROOM — post do usuário não é reação
 * de NPC e é recusado aqui, não no applySystemEvent. Retorna { event }
 * ou { error }. */
export function buildSocialPostEvent({ id, author, content, category = "updates", now } = {}) {
  if (typeof id !== "string" || !id.trim()) return { error: "Post sem id." };
  if (author !== "nash" && author !== "fashionbat") {
    return { error: `Autor ${author} não é NPC; post do usuário não gera evento.` };
  }
  if (typeof content !== "string" || !content.trim()) return { error: "Conteúdo do post vazio." };
  return {
    event: {
      type: "social.post_created",
      author,
      sourceId: `post:${id}`,
      payload: { title: content.trim().slice(0, 200), category },
      createdAt: isoNow(now),
    },
  };
}

/* Constrói o evento de uma missão a partir do estado REAL do sequencer.
 * completedIndex omitido = última etapa registrada como concluída.
 * Retorna { event } ou { error } (o erro carrega o motivo real). */
export function buildMissionTriggerEvent({ missionId, author = "nash", steps, completedIndex = null, now } = {}) {
  if (!Array.isArray(steps)) return { error: "Etapas da missão ausentes." };
  let index = completedIndex;
  if (index === null || index === undefined) {
    index = -1;
    for (let i = 0; i < steps.length; i += 1) {
      if (isRecordedMissionStepCompleted(steps[i])) index = i;
    }
  }
  if (index < 0) {
    const failure = buildMissionFailureEvent(steps, { missionId, author, now });
    if (failure.event) return failure;
    return { error: "Nenhuma etapa concluída nem bloqueada no mission module; nenhum evento emitido." };
  }
  return buildMissionEvent(steps, { missionId, completedIndex: index, author, now });
}

/* Avalia as fontes e emite eventos reais — no máximo até o teto diário.
 *
 * sources: {
 *   missions: [{ missionId, author, steps, completedIndex? }],
 *   improvements: [{ prNumber, title, merged, author }],
 *   posts: [{ id, author, content, category }],
 * }
 * Cada fonte é um registro REAL lido pelo chamador (fiação futura em
 * alarm()): o avaliador nunca lê a rede, nunca gera dado simulado.
 *
 * Retorna { evaluated, emitted, skipped, notifications }.
 *   emitted: [{ event, reaction, notification }] — notification é o retorno
 *     de createNotification(); se a notificação falhar (categoria
 *     desativada, duplicata, rate limit), o evento continua emitido e o
 *     motivo fica registrado em notification.reason.
 *   skipped: [{ sourceId, type, reason }] — sem fonte real, já emitido,
 *     ou além do teto diário ("daily_cap"). */
export async function evaluateTriggers(storage, sources = {}, { now } = {}) {
  const day = isoNow(now).slice(0, 10);
  const lifeRecord = await readRecord(storage, LIFE_EVENTS_KEY, { events: [] });
  const seenSourceIds = new Set((lifeRecord.events || []).map((event) => event.sourceId));
  const todayCount = (lifeRecord.events || []).filter(
    (event) => typeof event.createdAt === "string" && event.createdAt.slice(0, 10) === day,
  ).length;
  const remaining = Math.max(0, MAX_LIFE_EVENTS_PER_DAY - todayCount);

  const candidates = [];
  const skipped = [];
  const pushCandidate = (built, sourceId, type) => {
    if (built.error) {
      skipped.push({ sourceId: sourceId || null, type: type || null, reason: built.error });
      return;
    }
    candidates.push(built.event);
  };

  for (const mission of Array.isArray(sources.missions) ? sources.missions : []) {
    const built = buildMissionTriggerEvent({ ...mission, now });
    pushCandidate(built, mission?.missionId ? `mission:${mission.missionId}` : null, "mission");
  }
  for (const improvement of Array.isArray(sources.improvements) ? sources.improvements : []) {
    const built = buildImprovementEvent({ ...improvement, now });
    pushCandidate(built, Number.isInteger(improvement?.prNumber) ? `improvement:${improvement.prNumber}` : null, "improvement");
  }
  for (const post of Array.isArray(sources.posts) ? sources.posts : []) {
    const built = buildSocialPostEvent({ ...post, now });
    pushCandidate(built, typeof post?.id === "string" ? `post:${post.id}` : null, "social.post_created");
  }

  const evaluated = candidates.length + skipped.length;
  const emitted = [];
  let slots = remaining;

  for (const event of candidates) {
    if (seenSourceIds.has(event.sourceId)) {
      skipped.push({ sourceId: event.sourceId, type: event.type, reason: "already_emitted" });
      continue;
    }
    if (slots <= 0) {
      skipped.push({ sourceId: event.sourceId, type: event.type, reason: "daily_cap" });
      continue;
    }
    const applied = await applySystemEvent(storage, event, { now });
    if (!applied.accepted) {
      skipped.push({ sourceId: event.sourceId, type: event.type, reason: applied.reason });
      continue;
    }
    seenSourceIds.add(event.sourceId);
    slots -= 1;
    const text = notifyTextFor(applied.event);
    const notification = await createNotification(storage, {
      author: applied.event.author,
      category: notifyCategoryFor(applied.event, event.payload),
      title: text.title,
      message: text.message,
      originEventId: applied.event.id,
      now,
    });
    emitted.push({ event: applied.event, reaction: applied.reaction, notification });
  }

  return {
    evaluated,
    emitted,
    skipped,
    notifications: {
      delivered: emitted.filter((item) => item.notification?.delivered).length,
      failed: emitted.filter((item) => !item.notification?.delivered).length,
    },
  };
}
