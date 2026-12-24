/* Sala dos Agentes: status derivado de dado real, nada simulado.
 * Rodar: node tests/sala-agentes.test.js */
"use strict";
const assert = require("assert");
const { deriveStatus } = require("../nash-sala.js");

const NOW = new Date("2026-12-23T09:00:00-03:00").getTime();
const byId = (list, id) => list.filter((s) => s.id === id)[0];

// Sem nenhum dado: todo mundo aguardando, nenhum "trabalhando" fingido.
let st = deriveStatus([], [], { items: [] }, NOW);
assert.strictEqual(st.length, 8);
st.forEach((s) => assert.strictEqual(s.state, "idle", s.id));
assert.strictEqual(byId(st, "gpt").lastAt, null);

// Broadcast aguardando GPT, sem resposta dele depois -> awaiting.
st = deriveStatus([
  { origem: "dono", texto: "broadcast", em: "2026-12-23T08:00:00-03:00",
    broadcast: { respostas: {}, aguardando: ["gpt", "claude"] } },
  { origem: "claude", texto: "respondi", em: "2026-12-23T08:30:00-03:00" }
], [], { items: [] }, NOW);
assert.strictEqual(byId(st, "gpt").state, "awaiting");
assert.strictEqual(byId(st, "claude").state, "active");
assert.strictEqual(byId(st, "dono").state, "active");

// Resposta já registrada deve vencer uma lista "aguardando" desatualizada.
st = deriveStatus([
  { origem: "dono", texto: "broadcast", em: "2026-12-23T08:00:00-03:00",
    broadcast: {
      respostas: { gpt: { texto: "Concluído", em: "2026-12-23T08:15:00-03:00" } },
      aguardando: ["gpt", "claude"]
    } }
], [], { items: [] }, NOW);
assert.notStrictEqual(byId(st, "gpt").state, "awaiting");
assert.strictEqual(byId(st, "claude").state, "awaiting");

// Aliases oficiais do agente também identificam uma resposta já gravada.
st = deriveStatus([
  { origem: "dono", texto: "broadcast", em: "2026-12-23T08:00:00-03:00",
    broadcast: {
      respostas: { muse: { texto: "Revisão concluída", em: "2026-12-23T08:15:00-03:00" } },
      aguardando: ["vesper"]
    } }
], [], { items: [] }, NOW);
assert.notStrictEqual(byId(st, "vesper").state, "awaiting");

// Formato inválido (array) não deve ser interpretado como mapa de respostas.
st = deriveStatus([
  { origem: "dono", texto: "broadcast", em: "2026-12-23T08:00:00-03:00",
    broadcast: { respostas: ["gpt"], aguardando: ["gpt"] } }
], [], { items: [] }, NOW);
assert.strictEqual(byId(st, "gpt").state, "awaiting");

// Falha de resposta registrada -> failed, não sucesso fingido.
st = deriveStatus([
  { origem: "nash", texto: "", em: "2026-12-23T08:50:00-03:00", estado: "falha_resposta" }
], [], { items: [] }, NOW);
assert.strictEqual(byId(st, "nash").state, "failed");

// Missão rodando neste aparelho -> Nash trabalhando, com o título real.
st = deriveStatus([], [{ title: "Primeira Receita", status: "running" }],
  { items: [] }, NOW);
assert.strictEqual(byId(st, "nash").state, "working");
assert.ok(byId(st, "nash").reason.includes("Primeira Receita"));

// Fila de imagens pendente -> Nash trabalhando; fila concluída -> não.
st = deriveStatus([], [], { items: [{ status: "queued" }, { status: "done" }] }, NOW);
assert.strictEqual(byId(st, "nash").state, "working");
st = deriveStatus([], [], { items: [{ status: "done" }] }, NOW);
assert.strictEqual(byId(st, "nash").state, "idle");

// Atividade antiga (>24h) -> idle honesto; Vesper aceita origem "muse".
st = deriveStatus([
  { origem: "muse", texto: "revisão", em: "2026-12-20T09:00:00-03:00" }
], [], { items: [] }, NOW);
assert.strictEqual(byId(st, "vesper").state, "idle");
assert.ok(byId(st, "vesper").lastAt != null);

console.log("sala-agentes: OK");
