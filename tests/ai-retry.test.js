import test from "node:test";
import assert from "node:assert/strict";
import { runAiWithRetry, isTransientAiError, redactDiagnostic, isQuotaExhaustedError, deterministicMissionConfirmation } from "../src/ai-retry.js";
import { applyInboxAction } from "../src/inbox.js";

const noSleep = async () => {};

test("busy transitório: retry até sucesso", async () => {
  let calls = 0;
  const result = await runAiWithRetry(async () => {
    calls++;
    if (calls < 3) throw new Error("Model is busy, capacity exceeded");
    return "ok";
  }, { sleep: noSleep, random: () => 0 });
  assert.equal(result, "ok");
  assert.equal(calls, 3);
});

test("429/5xx/timeout são transitórios; 4xx não", async () => {
  assert.equal(isTransientAiError(Object.assign(new Error("x"), { status: 429 })), true);
  assert.equal(isTransientAiError(Object.assign(new Error("x"), { status: 503 })), true);
  assert.equal(isTransientAiError(new Error("request timeout")), true);
  assert.equal(isTransientAiError(new Error("Workers AI não retornou texto.")), true);
  assert.equal(isTransientAiError(Object.assign(new Error("bad request"), { status: 400 })), false);
  let calls = 0;
  await assert.rejects(runAiWithRetry(async () => {
    calls++;
    throw Object.assign(new Error("bad request"), { status: 400 });
  }, { sleep: noSleep }));
  assert.equal(calls, 1);
});

test("4006 cota diária esgotada não é transitório: sem retry", async () => {
  const quotaMsg = "4006: you have used up your daily free allocation of 10,000 neurons";
  assert.equal(isTransientAiError(new Error(quotaMsg)), false);
  assert.equal(isTransientAiError(Object.assign(new Error("rate limit"), { code: 4006 })), false);
  let calls = 0;
  await assert.rejects(runAiWithRetry(async () => {
    calls++;
    throw new Error(quotaMsg);
  }, { sleep: noSleep }), /4006/);
  assert.equal(calls, 1);
});

test("esgota tentativas e propaga o último erro", async () => {
  let calls = 0;
  await assert.rejects(
    runAiWithRetry(async () => { calls++; throw new Error("overloaded"); }, { sleep: noSleep, random: () => 0 }),
    /overloaded/,
  );
  assert.equal(calls, 3);
});

test("diagnostic redigido e curto", () => {
  const out = redactDiagnostic(new Error("falha\n com   espaços " + "x".repeat(300)), s => s.replace(/x+/g, "[redigido]"));
  assert.ok(out.length <= 180);
  assert.ok(!out.includes("xxxx"));
});

test("falha_resposta pode ser reprocessada sem duplicar resposta", () => {
  const state = { missions: [], messages: [] };
  const created = applyInboxAction(state, "gpt", "create-message", { texto: "oi", idempotencyKey: "k1" });
  const id = created.body.message.id;
  applyInboxAction(state, "nash", "complete-message", { id, error: "motor indisponível. Diagnóstico: busy" });
  assert.equal(state.messages[0].estado, "falha_resposta");
  const done = applyInboxAction(state, "nash", "complete-message", { id, replyText: "resposta real", model: "m" });
  assert.equal(done.body.message.estado, "respondida");
  assert.equal(state.messages.filter(m => m.origem === "nash").length, 1);
  const again = applyInboxAction(state, "nash", "complete-message", { id, replyText: "outra" });
  assert.equal(again.body.duplicated, true);
  assert.equal(state.messages.filter(m => m.origem === "nash").length, 1);
});

test("confirmação de missão que falhou pode ser refeita; com texto, não duplica", () => {
  const state = { missions: [], messages: [] };
  const created = applyInboxAction(state, "gpt", "create-mission", { titulo: "t", descricao: "d", idempotencyKey: "m1" });
  const id = created.body.mission.id;
  applyInboxAction(state, "nash", "mission-reply", { id, erro: "busy" });
  assert.equal(state.missions[0].respostaNash.texto, null);
  applyInboxAction(state, "nash", "mission-reply", { id, texto: "confirmado", modelo: "m" });
  assert.equal(state.missions[0].respostaNash.texto, "confirmado");
  const again = applyInboxAction(state, "nash", "mission-reply", { id, texto: "outro" });
  assert.equal(again.body.duplicated, true);
  assert.equal(state.missions[0].respostaNash.texto, "confirmado");
});

test("4006: confirmação determinística do sistema, sem fingir resposta do Nash", () => {
  assert.equal(isQuotaExhaustedError(new Error("4006: you have used up your daily free allocation of 10,000 neurons")), true);
  assert.equal(isQuotaExhaustedError(Object.assign(new Error("x"), { code: 4006 })), true);
  assert.equal(isQuotaExhaustedError(new Error("Model is busy")), false);
  const state = { missions: [], messages: [] };
  const created = applyInboxAction(state, "gpt", "create-mission", { titulo: "t", descricao: "d", idempotencyKey: "q1" });
  const mission = created.body.mission;
  const texto = deterministicMissionConfirmation(mission);
  assert.match(texto, /Missão recebida/);
  assert.ok(texto.includes(mission.id));
  assert.ok(texto.includes("QUEUED"));
  assert.match(texto, /Confirmação automática do sistema/);
  const done = applyInboxAction(state, "nash", "mission-reply", { id: mission.id, texto, origem: "sistema", modelo: "ignorado" });
  assert.equal(done.body.mission.respostaNash.origem, "sistema");
  assert.equal(done.body.mission.respostaNash.modelo, null);
  assert.equal(done.body.mission.estado, "QUEUED");
  const ev = done.body.mission.eventos.at(-1);
  assert.equal(ev.ator, "sistema");
  assert.equal(ev.tipo, "confirmacao_sistema");
  const again = applyInboxAction(state, "nash", "mission-reply", { id: mission.id, texto: "outro", origem: "sistema" });
  assert.equal(again.body.duplicated, true);
});
