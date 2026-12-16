import test from "node:test";
import assert from "node:assert/strict";
import { emptyInbox, applyInboxAction } from "../src/inbox.js";
import { emptyTeamIdentity, applyTeamIdentityAction, formatTeamIdentityContext } from "../src/team-identity.js";

test("mensagem com destinatário explícito fica registrada com autoria", () => {
  const state = emptyInbox();
  const r = applyInboxAction(state, "dono", "create-message", { texto: "oi GPT", destinatario: "gpt", idempotencyKey: "k1" });
  assert.equal(r.status, 201);
  assert.equal(r.body.message.origem, "dono");
  assert.equal(r.body.message.destinatario, "gpt");
  assert.equal(r.body.message.estado, "registrada");
});

test("destinatário default é equipe (retrocompatível) e inválido é 400", () => {
  const state = emptyInbox();
  const ok = applyInboxAction(state, "muse", "create-message", { texto: "oi" });
  assert.equal(ok.body.message.destinatario, "equipe");
  const bad = applyInboxAction(state, "dono", "create-message", { texto: "oi", destinatario: "ninguem" });
  assert.equal(bad.status, 400);
});

test("idempotência não mistura destinatários", () => {
  const state = emptyInbox();
  applyInboxAction(state, "dono", "create-message", { texto: "oi", destinatario: "gpt", idempotencyKey: "k2" });
  const dup = applyInboxAction(state, "dono", "create-message", { texto: "oi", destinatario: "gpt", idempotencyKey: "k2" });
  assert.equal(dup.body.duplicated, true);
  const conflict = applyInboxAction(state, "dono", "create-message", { texto: "oi", destinatario: "claude", idempotencyKey: "k2" });
  assert.equal(conflict.status, 409);
});

test("identidade central: seed v1, só dono atualiza, versão e histórico", () => {
  const state = emptyTeamIdentity();
  const seed = applyTeamIdentityAction(state, "sistema", "get", {});
  assert.equal(seed.body.identity.version, 1);
  assert.match(seed.body.identity.texto, /Smoky/);
  const again = applyTeamIdentityAction(state, "muse", "get", {});
  assert.equal(again.changed, false);
  const denied = applyTeamIdentityAction(state, "muse", "update", { texto: "hack" });
  assert.equal(denied.status, 403);
  const upd = applyTeamIdentityAction(state, "dono", "update", { texto: "Identidade nova da equipe." });
  assert.equal(upd.body.identity.version, 2);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].version, 1);
});

test("contexto da identidade: presente cita versão, ausente declara honesto", () => {
  assert.match(formatTeamIdentityContext({ version: 3, texto: "Equipe X" }), /v3/);
  assert.match(formatTeamIdentityContext(null), /não carregada/);
});
