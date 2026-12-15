import test from "node:test";
import assert from "node:assert/strict";
import { COUNCIL_AGENTS, runCouncil, selectCouncilAgents } from "../src/conselho.js";
import { applyInboxAction, emptyInbox } from "../src/inbox.js";

test("conselho: agentes reais do catálogo, seleção com teto econômico", () => {
  assert.ok(COUNCIL_AGENTS.length >= 5);
  for (const a of COUNCIL_AGENTS) assert.match(a.modelo, /^@cf\//);
  assert.equal(selectCouncilAgents(undefined).agents.length, 4);
  assert.match(selectCouncilAgents(["conselho-inexistente"]).error, /desconhecido/);
  assert.match(selectCouncilAgents(COUNCIL_AGENTS.map(a => a.id)).error, /no máximo 5/);
});

test("conselho: cada modelo opina com autoria e falha vira registro honesto", async () => {
  const { agents } = selectCouncilAgents(["conselho-glm", "conselho-llama"]);
  const opinions = await runCouncil({
    pergunta: "Qual o próximo passo?",
    agents,
    callModel: async modelo => {
      if (modelo.includes("llama")) throw new Error("modelo indisponível");
      return { response: "Priorize o motor." };
    },
  });
  assert.equal(opinions[0].ok, true);
  assert.equal(opinions[0].agente, "conselho-glm");
  assert.ok(opinions[0].neuronsEstimados > 0);
  assert.equal(opinions[1].ok, false);
  assert.match(opinions[1].erro, /indisponível/);
});

test("conselho: opinião grava na inbox com origem própria e não executa missão", () => {
  const state = emptyInbox();
  const saved = applyInboxAction(state, "nash", "council-opinion", {
    agente: "conselho-qwen", modelo: "@cf/qwen/qwen3.8-27b", texto: "Opinião.", ok: true,
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.message.origem, "conselho-qwen");
  const claim = applyInboxAction(state, "conselho-qwen", "claim-mission", { id: "x" });
  assert.equal(claim.status, 403);
  const forged = applyInboxAction(state, "muse", "council-opinion", {
    agente: "conselho-qwen", texto: "forjado",
  });
  assert.equal(forged.status, 403);
});
