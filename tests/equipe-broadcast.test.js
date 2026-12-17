import test from "node:test";
import assert from "node:assert/strict";
import { emptyInbox, applyInboxAction, BROADCAST_AGENTS } from "../src/inbox.js";

test("broadcast equipe: registra aguardando agentes provados, sem o autor", () => {
  const state = emptyInbox();
  const r = applyInboxAction(state, "dono", "create-message", { texto: "info pra equipe", destinatario: "equipe" });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.message.broadcast.aguardando, BROADCAST_AGENTS);
  assert.deepEqual(r.body.message.broadcast.respostas, {});
  const direct = applyInboxAction(state, "dono", "create-message", { texto: "oi", destinatario: "gpt" });
  assert.equal(direct.body.message.broadcast, undefined);
});

test("resposta vinculada sai do aguardando e é idempotente por agente", () => {
  const state = emptyInbox();
  const msg = applyInboxAction(state, "dono", "create-message", { texto: "info", destinatario: "equipe" }).body.message;
  const reply = applyInboxAction(state, "gemini", "reply-message", { id: msg.id, texto: "recebido, minha análise..." });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.reply.origem, "gemini");
  assert.equal(reply.body.reply.respostaA, msg.id);
  assert.equal(reply.body.message.broadcast.aguardando.includes("gemini"), false);
  assert.equal(reply.body.message.broadcast.respostas.gemini, reply.body.reply.id);
  const again = applyInboxAction(state, "gemini", "reply-message", { id: msg.id, texto: "outra" });
  assert.equal(again.body.duplicated, true);
  assert.equal(again.body.reply.id, reply.body.reply.id);
});

test("pendentesPara lista só o que o agente deve responder", () => {
  const state = emptyInbox();
  const msg = applyInboxAction(state, "dono", "create-message", { texto: "info", destinatario: "equipe" }).body.message;
  applyInboxAction(state, "dono", "create-message", { texto: "direta claude", destinatario: "claude" });
  let pend = applyInboxAction(state, "claude", "list-messages", { pendentesPara: "claude" }).body.messages;
  assert.equal(pend.length, 2);
  applyInboxAction(state, "claude", "reply-message", { id: msg.id, texto: "ok" });
  pend = applyInboxAction(state, "claude", "list-messages", { pendentesPara: "claude" }).body.messages;
  assert.equal(pend.length, 1);
  assert.equal(pend[0].destinatario, "claude");
});

test("quem não é destinatário nem equipe não responde; dono não finge agente", () => {
  const state = emptyInbox();
  const msg = applyInboxAction(state, "dono", "create-message", { texto: "oi gpt", destinatario: "gpt" }).body.message;
  assert.equal(applyInboxAction(state, "claude", "reply-message", { id: msg.id, texto: "x" }).status, 403);
  assert.equal(applyInboxAction(state, "dono", "reply-message", { id: msg.id, texto: "x" }).status, 403);
  const ok = applyInboxAction(state, "gpt", "reply-message", { id: msg.id, texto: "resposta" });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.message.estado, "respondida");
});
