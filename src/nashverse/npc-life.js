/* NASHVERSE — NPC Life Engine (Fase 2).
 *
 * Event engine + LIFE ROOM state. The engine subscribes to REAL system
 * events only — it never invents dialogue, never runs random sequences, and
 * never generates a reaction without an event behind it (auditoria
 * Nashverse §1.2). Events arrive from the existing systems, read-only:
 *
 *   - mission.step_completed / mission.completed / mission.failed — derived
 *     from the real mission module (src/mission-sequencer.js): the caller
 *     completes a step through getNextMissionStep / isRecordedMissionStep-
 *     Completed / canAdvanceMission and hands the resulting step state here;
 *     buildMissionEvent() refuses to emit a completion the sequencer does
 *     not confirm.
 *   - improvement.opened / improvement.merged — a PR opened/merged by the
 *     evolver/agent (recorded with its real PR number + URL).
 *   - notification.created / social.post_created — emitted by the Notify and
 *     Social modules of this same package when they persist a record.
 *
 * State lives in ONE new key in the single NashMemory DO:
 * nash:life-events:v1 — { events: [...], npcs: {...}, version, updatedAt }.
 * The LIFE ROOM is a VIEW over that state (getLifeRoomState), never a
 * simulated chat. NPC mood/status is derived deterministically from the
 * event log (last event + counters), so the same log always yields the same
 * room. Economy: at most MAX_LIFE_EVENTS_PER_DAY events are accepted per
 * day; beyond the cap the event is refused, never silently dropped into a
 * fake reaction.
 *
 * No model call happens here: the reaction text is a deterministic template
 * naming the real event (what happened, which mission/PR/job). A model-
 * generated line is a later step and must be recorded with its author.
 */

import {
  getNextMissionStep,
  isRecordedMissionStepCompleted,
  canAdvanceMission,
} from "../mission-sequencer.js";
import { DUO_MISSION_AUTHORS, withMissionStepAuthorship } from "../mission-sequencer.js";
import { withStore, readRecord, writeRecord, isoNow, newId } from "./store.js";

export const LIFE_EVENTS_KEY = "nash:life-events:v1";
export const MAX_LIFE_EVENTS = 100;
export const MAX_LIFE_EVENTS_PER_DAY = 50;

export const NPC_EVENT_TYPES = [
  "mission.step_completed",
  "mission.completed",
  "mission.failed",
  "improvement.opened",
  "improvement.merged",
  "notification.created",
  "social.post_created",
];

/* The two Duo personas are the NPCs of the LIFE ROOM. Reuses the Duo
 * author schema (default "nash", same as messages/notes). */
export const NPC_IDS = ["nash", "fashionbat"];

export function isNpcAuthor(value) {
  return NPC_IDS.includes(value);
}

function emptyLifeRecord() {
  return {
    events: [],
    npcs: {
      nash: { id: "nash", mood: "idle", status: "available", lastEventId: null, lastActivityAt: null, completed: 0, failed: 0, improvements: 0 },
      fashionbat: { id: "fashionbat", mood: "idle", status: "available", lastEventId: null, lastActivityAt: null, completed: 0, failed: 0, improvements: 0 },
    },
    version: 0,
    updatedAt: null,
  };
}

/* Deterministic reaction text: names the real event, never invents content
 * the event does not carry. The author is the NPC that reacts. */
export function deriveNpcReaction(event) {
  const who = event.author === "fashionbat" ? "FashionBat" : "NASH";
  switch (event.type) {
    case "mission.step_completed":
      return `${who}: etapa ${event.payload.stepIndex + 1} da missão ${event.payload.missionId} concluída com evidência.`;
    case "mission.completed":
      return `${who}: missão ${event.payload.missionId} concluída — ${event.payload.stepsCompleted} etapas com evidência.`;
    case "mission.failed":
      return `${who}: missão ${event.payload.missionId} travou na etapa ${event.payload.stepIndex + 1} (${event.payload.reason}).`;
    case "improvement.opened":
      return `${who}: melhoria aberta — PR #${event.payload.prNumber} (${event.payload.title}).`;
    case "improvement.merged":
      return `${who}: PR #${event.payload.prNumber} fundido (${event.payload.title}).`;
    case "notification.created":
      return `${who}: aviso registrado — ${event.payload.title}.`;
    case "social.post_created":
      return `${who}: publicou no feed — ${event.payload.title}.`;
    default:
      return `${who}: evento ${event.type} registrado.`;
  }
}

/* Mood is a pure function of the event log: same log, same room. */
function moodFor(npc, lastEvent) {
  if (!lastEvent) return "idle";
  if (lastEvent.type === "mission.completed" || lastEvent.type === "improvement.merged") return "celebrating";
  if (lastEvent.type === "mission.failed") return "recovering";
  if (lastEvent.type === "mission.step_completed") return "working";
  if (lastEvent.type === "improvement.opened") return "reviewing";
  return "idle";
}

function statusFor(npc, lastEvent) {
  if (!lastEvent) return "available";
  if (lastEvent.type === "mission.failed") return "diagnosing";
  if (lastEvent.type === "mission.step_completed") return "executing";
  return "available";
}

function recomputeNpcs(record) {
  const npcs = emptyLifeRecord().npcs;
  for (const event of record.events) {
    const npc = npcs[event.author];
    if (!npc) continue;
    npc.lastEventId = event.id;
    npc.lastActivityAt = event.createdAt;
    if (event.type === "mission.step_completed" || event.type === "mission.completed") npc.completed += 1;
    if (event.type === "mission.failed") npc.failed += 1;
    if (event.type === "improvement.opened" || event.type === "improvement.merged") npc.improvements += 1;
  }
  for (const id of NPC_IDS) {
    const lastEvent = [...record.events].reverse().find((event) => event.author === id) || null;
    npcs[id].mood = moodFor(npcs[id], lastEvent);
    npcs[id].status = statusFor(npcs[id], lastEvent);
  }
  return npcs;
}

export function validateSystemEvent(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return "Evento inválido.";
  if (!NPC_EVENT_TYPES.includes(event.type)) return `Tipo de evento desconhecido: ${event.type}.`;
  if (!isNpcAuthor(event.author)) return `Autor inválido: ${event.author}.`;
  if (typeof event.sourceId !== "string" || !event.sourceId.trim()) return "Evento sem origem (sourceId).";
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) return "Evento sem payload.";
  return null;
}

/* Build a mission event from REAL mission-sequencer state. `steps` is the
 * mission's step array after the executor ran; `completedIndex` is the step
 * that just finished. The sequencer is authoritative: if
 * isRecordedMissionStepCompleted() says the step is not completed, no
 * completion event is emitted. Returns { event } or { error }. */
export function buildMissionEvent(steps, { missionId, completedIndex, author = "nash", reason = null, now } = {}) {
  if (typeof missionId !== "string" || !missionId.trim()) return { error: "missionId inválido." };
  if (!isNpcAuthor(author)) return { error: `Autor inválido: ${author}.` };
  if (!Array.isArray(steps) || !Number.isInteger(completedIndex) || completedIndex < 0 || completedIndex >= steps.length) {
    return { error: "Etapa inválida." };
  }
  const record = steps[completedIndex];
  if (!isRecordedMissionStepCompleted(record)) {
    return { error: "A etapa não está registrada como concluída pelo mission module; nenhum evento emitido." };
  }
  const evidenceVerified = true;
  const advanced = canAdvanceMission(steps, completedIndex, evidenceVerified);
  const next = getNextMissionStep(steps);
  const isLastStep = completedIndex === steps.length - 1;
  const allDone = next.status === "completed";
  const type = allDone || (isLastStep && advanced) ? "mission.completed" : "mission.step_completed";
  const stepsCompleted = steps.filter((step) => isRecordedMissionStepCompleted(step)).length;
  return {
    event: {
      id: newId(),
      type,
      author,
      sourceId: `mission:${missionId}`,
      payload: {
        missionId,
        stepIndex: completedIndex,
        stepsCompleted,
        stepsTotal: steps.length,
        nextIndex: next.nextIndex ?? null,
        reason,
      },
      createdAt: isoNow(now),
    },
  };
}

/* Build a mission failure event from real sequencer state: the current step
 * must be blocked/failed per getNextMissionStep, otherwise no event. */
export function buildMissionFailureEvent(steps, { missionId, author = "nash", reason = "falha", now } = {}) {
  if (typeof missionId !== "string" || !missionId.trim()) return { error: "missionId inválido." };
  if (!isNpcAuthor(author)) return { error: `Autor inválido: ${author}.` };
  const next = getNextMissionStep(steps);
  if (next.status !== "blocked" && next.status !== "failed") {
    return { error: "Nenhuma etapa bloqueada ou com falha no mission module; nenhum evento emitido." };
  }
  return {
    event: {
      id: newId(),
      type: "mission.failed",
      author,
      sourceId: `mission:${missionId}`,
      payload: { missionId, stepIndex: next.nextIndex, stepsTotal: steps.length, reason },
      createdAt: isoNow(now),
    },
  };
}

/* Apply one real system event: validate, append to the log, recompute NPC
 * state deterministically, persist. Returns { accepted, event, reaction,
 * state } or { accepted: false, reason }. */
export async function applySystemEvent(storage, event, { now } = {}) {
  const error = validateSystemEvent(event);
  if (error) return { accepted: false, reason: error };
  const createdAt = event.createdAt || isoNow(now);
  const stamped = { ...event, id: event.id || newId(), createdAt, reaction: deriveNpcReaction({ ...event, createdAt }) };
  return withStore(storage, async (store) => {
    const record = await readRecord(store, LIFE_EVENTS_KEY, emptyLifeRecord());
    const day = createdAt.slice(0, 10);
    const todayCount = record.events.filter((item) => item.createdAt.slice(0, 10) === day).length;
    if (todayCount >= MAX_LIFE_EVENTS_PER_DAY) {
      return { accepted: false, reason: `Teto diário de eventos da LIFE ROOM atingido (${MAX_LIFE_EVENTS_PER_DAY}/dia).` };
    }
    const events = [...record.events, stamped].slice(-MAX_LIFE_EVENTS);
    const next = { ...record, events, npcs: recomputeNpcs({ ...record, events }) };
    const saved = await writeRecord(store, LIFE_EVENTS_KEY, next);
    return { accepted: true, event: stamped, reaction: stamped.reaction, state: saved };
  });
}

/* LIFE ROOM view: NPC state + recent events, all derived from the real log.
 * `author` on every event/reaction identifies who acted — the same Duo
 * author schema used by messages and notes. */
export async function getLifeRoomState(storage, { limit = 20 } = {}) {
  const record = await readRecord(storage, LIFE_EVENTS_KEY, emptyLifeRecord());
  const events = [...record.events].reverse().slice(0, Math.max(1, Math.min(limit, MAX_LIFE_EVENTS)));
  return {
    npcs: record.npcs,
    recentEvents: events,
    counts: {
      totalEvents: record.events.length,
      missionsCompleted: record.events.filter((e) => e.type === "mission.completed").length,
      missionsFailed: record.events.filter((e) => e.type === "mission.failed").length,
      improvements: record.events.filter((e) => e.type.startsWith("improvement.")).length,
    },
    updatedAt: record.updatedAt,
    version: record.version,
  };
}

/* Re-export of the Duo authorship helper, so NPC Life records mission steps
 * with the same author fields as the Mission Engine (owner/author/reviewedBy). */
export { DUO_MISSION_AUTHORS, withMissionStepAuthorship };
