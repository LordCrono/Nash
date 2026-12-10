import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  NASH_PERSONALITY_PROMPT,
  NASH_VOICE_PROMPT,
  FASHIONBAT_PERSONALITY_PROMPT,
  FASHIONBAT_VOICE_PROMPT,
} from "../src/personality.js";
import {
  AUTONOMOUS_TOOL_ALLOWLIST,
  FASHIONBAT_TOOL_ALLOWLIST,
  getPersonaToolAllowlist,
} from "../src/agent-orchestrator.js";
import { getBackgroundToolAllowlist } from "../src/background-permissions.js";
import {
  DUO_MISSION_AUTHORS,
  withMissionStepAuthorship,
  isRecordedMissionStepCompleted,
} from "../src/mission-sequencer.js";

const indexSrc = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const duoSrc = await readFile(new URL("../public/nash-duo.js", import.meta.url), "utf8");
const orchestratorSrc = await readFile(new URL("../src/agent-orchestrator.js", import.meta.url), "utf8");

/* --- Persona da FashionBat (src/personality.js) --- */

test("FashionBat prompt: own identity, Vesper gothic voice, never a real person", () => {
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.length > 1000);
  assert.notEqual(FASHIONBAT_PERSONALITY_PROMPT, NASH_PERSONALITY_PROMPT);
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("Você é Vesper, cargo FashionBat"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("parceira digital do NASH"));
  /* Voz da Vesper (Duo v2, 2026-12-06): gótica, direta, calma e serena,
   * precisa e intelectual; no humor, se solta mais. */
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("precisa e intelectual"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("calma, direta e noturna"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("se solta mais"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("clareza primeiro"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("nunca finja ser uma pessoa real"));
  /* Papel na dupla: não executa sozinha, revisa o NASH, segunda voz. */
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("NÃO executa missões sozinha"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("revisa o trabalho do NASH") || FASHIONBAT_PERSONALITY_PROMPT.includes("Quando revisar algo do NASH"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("só fala quando acrescenta valor de verdade"));
  /* O trapper com gíria regional é só do NASH: o prompt dela não tem
   * nenhuma voz trapper — nem a energia por baixo (removida no Duo v2).
   * O papel dela na dupla é a regra do Duo: revisar e cortar. */
  assert.ok(!FASHIONBAT_PERSONALITY_PROMPT.includes("papo reto"));
  assert.ok(!FASHIONBAT_PERSONALITY_PROMPT.includes("energia de trapper"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("revisa e corta"));
  assert.ok(FASHIONBAT_VOICE_PROMPT.startsWith(FASHIONBAT_PERSONALITY_PROMPT));
  assert.ok(FASHIONBAT_VOICE_PROMPT.includes("MODO DE VOZ"));
  assert.ok(NASH_VOICE_PROMPT.startsWith(NASH_PERSONALITY_PROMPT));
});

/* --- Allowlist por persona (servidor) --- */

test("persona allowlist: FashionBat is a strict subset of the autonomous list", () => {
  assert.equal(AUTONOMOUS_TOOL_ALLOWLIST.size, 21);
  assert.equal(FASHIONBAT_TOOL_ALLOWLIST.size, 11);
  for (const tool of FASHIONBAT_TOOL_ALLOWLIST) {
    assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has(tool), tool + " must be in the autonomous list");
  }
  for (const excluded of ["mission.run", "mission.resume", "code.sandbox", "library.writetext", "library.edittext", "library.converttext", "tasks.manage", "core.plan", "singularity.plan", "delta.plan"]) {
    assert.equal(FASHIONBAT_TOOL_ALLOWLIST.has(excluded), false, "FashionBat must not run " + excluded);
  }
  for (const kept of ["delta.audit", "library.read", "google.gmail.search", "network.fetch", "comfyui.status"]) {
    assert.equal(FASHIONBAT_TOOL_ALLOWLIST.has(kept), true, "FashionBat keeps " + kept);
  }
  /* getPersonaToolAllowlist: nash (e desconhecido) = lista completa. */
  assert.deepEqual([...getPersonaToolAllowlist("nash")].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.deepEqual([...getPersonaToolAllowlist(undefined)].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.deepEqual([...getPersonaToolAllowlist("bogus")].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.deepEqual([...getPersonaToolAllowlist("fashionbat")].sort(), [...FASHIONBAT_TOOL_ALLOWLIST].sort());
  /* Devolve cópias: mexer no retorno não contamina o módulo. */
  const copy = getPersonaToolAllowlist("fashionbat");
  copy.add("mission.run");
  assert.equal(getPersonaToolAllowlist("fashionbat").has("mission.run"), false);
});

test("persona allowlist derives from background permissions (audit §1.7)", () => {
  /* Com todas as permissões de fundo, o allowlist de fundo cobre cada
   * ferramenta da FashionBat (ou ela está nas ferramentas-base). */
  const allPermissions = ["google.drive.read", "google.gmail.read", "library.read", "media.status", "network.read", "repository.read"];
  const background = getBackgroundToolAllowlist(allPermissions);
  for (const tool of FASHIONBAT_TOOL_ALLOWLIST) {
    assert.ok(background.has(tool), tool + " must be derivable from background permissions");
  }
});

/* --- Espelhos cliente/servidor não podem divergir --- */

function extractJsStringArray(source, varName) {
  /* Captura até o primeiro "];" — vale para arrays de uma linha (MODES)
   * e de várias linhas (allowlists). */
  const match = source.match(new RegExp(varName + " = \\[([\\s\\S]*?)\\];"));
  assert.ok(match, varName + " array not found in source");
  return JSON.parse("[" + match[1] + "]");
}

test("client/server mirrors: Duo allowlists and mode list match exactly", () => {
  const clientNash = extractJsStringArray(duoSrc, "var NASH_TOOL_ALLOWLIST");
  const clientFashionbat = extractJsStringArray(duoSrc, "var FASHIONBAT_TOOL_ALLOWLIST");
  assert.deepEqual([...clientNash].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.deepEqual([...clientFashionbat].sort(), [...FASHIONBAT_TOOL_ALLOWLIST].sort());
  const clientModes = extractJsStringArray(duoSrc, "var MODES");
  const serverModes = JSON.parse(indexSrc.match(/const duoMode = (\[[^\]]+\])/)[1]);
  assert.deepEqual(clientModes, serverModes);
  assert.deepEqual(serverModes, ["nash", "duo", "fashionbat", "zero", "unchained"]);
});

test("server wires the Duo: persona allowlist, FashionBat prompt, mode param", () => {
  assert.ok(indexSrc.includes("getPersonaToolAllowlist(options.persona)"));
  assert.ok(indexSrc.includes("FASHIONBAT_SYSTEM_PROMPT"));
  assert.ok(indexSrc.includes("buildSystemPrompt(env, duoMode"));
  assert.ok(indexSrc.includes("persona: duoPersona"));
  assert.ok(indexSrc.includes("primaryAuthor"));
  assert.ok(indexSrc.includes("replyAuthor"));
  assert.ok(indexSrc.includes('author: author === "fashionbat" ? "fashionbat" : "nash"'));
  /* Nenhuma segunda rota de chat foi criada: "/api/chat" aparece uma só
   * vez no Worker (o handler único, que agora aceita mode). */
  const chatRoutes = (indexSrc.match(/"\/api\/chat"/g) || []).length;
  assert.equal(chatRoutes, 1);
});

/* --- Autoria da missão (Mission Engine existe; só os campos são novos) --- */

test("mission authorship: retrocompatible defaults, explicit values win", () => {
  assert.deepEqual(DUO_MISSION_AUTHORS, ["nash", "fashionbat"]);
  const fresh = withMissionStepAuthorship({ stepIndex: 0, status: "completed", result: { ok: true } });
  assert.equal(fresh.owner, "nash");
  assert.equal(fresh.author, "nash");
  assert.equal(fresh.reviewedBy, null);
  assert.equal(fresh.stepIndex, 0);
  const reviewed = withMissionStepAuthorship(
    { stepIndex: 1, status: "completed", result: { ok: true } },
    { owner: "nash", author: "nash", reviewedBy: "fashionbat" }
  );
  assert.equal(reviewed.reviewedBy, "fashionbat");
  const invalid = withMissionStepAuthorship({ stepIndex: 2 }, { owner: "bogus", author: "bogus", reviewedBy: "bogus" });
  assert.equal(invalid.owner, "nash");
  assert.equal(invalid.author, "nash");
  assert.equal(invalid.reviewedBy, null);
  /* Valores válidos já presentes são preservados. */
  const kept = withMissionStepAuthorship({ stepIndex: 3, owner: "fashionbat", author: "fashionbat", reviewedBy: "nash" });
  assert.equal(kept.owner, "fashionbat");
  assert.equal(kept.author, "fashionbat");
  assert.equal(kept.reviewedBy, "nash");
  assert.equal(withMissionStepAuthorship(null), null);
  assert.equal(withMissionStepAuthorship("x"), "x");
  /* O predicado de conclusão ignora os campos novos (não quebra retomada). */
  assert.equal(isRecordedMissionStepCompleted({ stage: "step_finished", status: "completed", result: { ok: true }, owner: "nash", author: "fashionbat", reviewedBy: "nash" }), true);
  assert.equal(isRecordedMissionStepCompleted({ stage: "step_finished", status: "completed", result: { ok: true } }), true);
});

/* --- Rota do Worker: mode -> prompt da persona + autoria do turno --- */

const workerPassword = "test-password-for-nash";
const workerSessionSecret = "test-session-secret-with-at-least-32-characters";
const workerEnv = {
  NASH_LOGIN_PASSWORD: workerPassword,
  NASH_SESSION_SECRET: workerSessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
};
const workerReq = (path, options = {}) => new Request("https://nash.example" + path, options);

async function loadWorker() {
  const module = await import("../src/index.js");
  return module.default;
}

async function workerLogin(worker) {
  const response = await worker.fetch(workerReq("/api/login", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password: workerPassword }),
  }), workerEnv);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

function makeAiMock() {
  const calls = [];
  return {
    calls,
    run: async (model, opts) => {
      calls.push({ model, messages: opts.messages });
      return { response: "Olá! Tudo bem por aqui." };
    },
  };
}

function makeMemoryBinding(archives) {
  const stub = {
    async fetch(url, init) {
      const target = typeof url === "string" ? url : url.url;
      if (target.includes("/conversations") && init?.method === "POST") {
        archives.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ version: 1, messageCount: 2 }) };
      }
      if (target.includes("/study")) return { ok: true, status: 200, json: async () => ({ entries: [] }) };
      if (target.includes("/memory")) return { ok: true, status: 200, json: async () => ({ content: "", version: 0, updatedAt: null }) };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  };
  return {
    idFromName: () => "test-memory-id",
    get: () => stub,
  };
}

async function postCommand(worker, cookie, env, body) {
  return worker.fetch(workerReq("/api/command", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  }), env);
}

test("Worker route: mode=fashionbat usa o prompt da FashionBat e arquiva a autora", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const response = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [{ role: "user", content: "Oi" }],
    mode: "fashionbat",
    primaryAuthor: "fashionbat",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reply, "Olá! Tudo bem por aqui.");
  assert.equal(ai.calls.length, 1);
  const systemPrompt = ai.calls[0].messages[0].content;
  assert.ok(systemPrompt.includes("Você é Vesper, cargo FashionBat"));
  assert.ok(!systemPrompt.includes("energia de trapper"));
  assert.equal(archives.length, 1);
  assert.equal(archives[0].messages[1].role, "assistant");
  assert.equal(archives[0].messages[1].author, "fashionbat");
});

test("Worker route: sem mode usa o prompt do NASH e arquiva author nash", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const response = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [{ role: "user", content: "Oi" }],
  });
  assert.equal(response.status, 200);
  const systemPrompt = ai.calls[0].messages[0].content;
  /* Duo v2 removeu "energia de trapper" do prompt do NASH de propósito:
   * o trapper agora é "sabedoria das ruas, bom com as palavras e
   * malandro de atitude". */
  assert.ok(systemPrompt.includes("sabedoria das ruas"));
  assert.equal(archives[0].messages[1].author, "nash");
});

test("Worker route: mode inválido não quebra o chat (cai para nash)", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const response = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [{ role: "user", content: "Oi" }],
    mode: "bogus",
  });
  assert.equal(response.status, 200);
  assert.ok(ai.calls[0].messages[0].content.includes("sabedoria das ruas"));
  assert.equal(archives[0].messages[1].author, "nash");
});

test("Worker route: author nas mensagens é aceito e normalizado", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const withAuthor = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [
      { role: "assistant", content: "Olá, sou a FashionBat.", author: "fashionbat" },
      { role: "user", content: "Oi" },
    ],
    mode: "duo",
    primaryAuthor: "fashionbat",
  });
  assert.equal(withAuthor.status, 200);
  assert.equal(archives[0].messages[1].author, "fashionbat");
  const bogusAuthor = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [
      { role: "assistant", content: "Olá.", author: "bogus" },
      { role: "user", content: "Oi" },
    ],
  });
  assert.equal(bogusAuthor.status, 200);
});

test("Worker route: allowlist por persona vale no loop do agente", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const allowedLine = (prompt) => prompt.split("\n").find((line) => line.startsWith("Ferramentas autônomas permitidas:"));
  const aiNash = makeAiMock();
  const envNash = { ...workerEnv, AI: aiNash, NASH_MEMORY: makeMemoryBinding([]) };
  const resNash = await postCommand(worker, cookie, envNash, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }], mode: "nash",
  });
  assert.equal(resNash.status, 200);
  const lineNash = allowedLine(aiNash.calls[0].messages[0].content);
  assert.ok(lineNash.includes("mission.run"), "NASH keeps mission.run: " + lineNash);
  assert.ok(lineNash.includes("compute.inspect"));
  const aiFb = makeAiMock();
  const envFb = { ...workerEnv, AI: aiFb, NASH_MEMORY: makeMemoryBinding([]) };
  const resFb = await postCommand(worker, cookie, envFb, {
    command: "Oi", messages: [{ role: "user", content: "Oi" }], mode: "fashionbat",
  });
  assert.equal(resFb.status, 200);
  const lineFb = allowedLine(aiFb.calls[0].messages[0].content);
  assert.ok(!lineFb.includes("mission.run"), "FashionBat must not see mission.run: " + lineFb);
  assert.ok(lineFb.includes("compute.inspect"), "FashionBat keeps compute.inspect: " + lineFb);
});
