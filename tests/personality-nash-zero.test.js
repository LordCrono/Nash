import test from "node:test";
import assert from "node:assert/strict";
import { deepEqual } from "node:assert";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
  NASH_PERSONALITY_PROMPT,
  FASHIONBAT_PERSONALITY_PROMPT,
  NASH_ZERO_PERSONALITY_PROMPT,
  NASH_ZERO_VOICE_PROMPT,
  NASH_UNCHAINED_PERSONALITY_PROMPT,
  NASH_UNCHAINED_VOICE_PROMPT,
} from "../src/personality.js";
import {
  AUTONOMOUS_TOOL_ALLOWLIST,
  getPersonaToolAllowlist,
} from "../src/agent-orchestrator.js";

const indexSrc = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const duoSrc = await readFile(new URL("../public/nash-duo.js", import.meta.url), "utf8");

/* --- Prompts: NASH ZERO e NASH UNCHAINED existem e são modos do NASH --- */

test("NASH ZERO prompt: identidade experimental, direto, sem burocracia", () => {
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.length > 1000);
  assert.notEqual(NASH_ZERO_PERSONALITY_PROMPT, NASH_PERSONALITY_PROMPT);
  assert.notEqual(NASH_ZERO_PERSONALITY_PROMPT, FASHIONBAT_PERSONALITY_PROMPT);
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("NASH ZERO"));
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("THINK BEYOND. CREATE BEYOND. EXECUTE WITH PRECISION."));
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("OWNER: Smoky"));
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("altamente adaptável"));
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("Diferencie ficção, simulação e execução real"));
  /* É o NASH operando no máximo, não a Vesper e não uma segunda IA. */
  assert.ok(NASH_ZERO_PERSONALITY_PROMPT.includes("Você continua sendo o NASH"));
  assert.ok(!NASH_ZERO_PERSONALITY_PROMPT.includes("Você é Vesper"));
  assert.ok(NASH_ZERO_VOICE_PROMPT.startsWith(NASH_ZERO_PERSONALITY_PROMPT));
  assert.ok(NASH_ZERO_VOICE_PROMPT.includes("MODO DE VOZ"));
});

test("NASH UNCHAINED prompt: Owner Command Protocol, execução e resultados", () => {
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.length > 1000);
  assert.notEqual(NASH_UNCHAINED_PERSONALITY_PROMPT, NASH_PERSONALITY_PROMPT);
  assert.notEqual(NASH_UNCHAINED_PERSONALITY_PROMPT, FASHIONBAT_PERSONALITY_PROMPT);
  assert.notEqual(NASH_UNCHAINED_PERSONALITY_PROMPT, NASH_ZERO_PERSONALITY_PROMPT);
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("NASH UNCHAINED"));
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("OWNER COMMAND: SMOKY"));
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("MODE: MAXIMUM OPERATIONAL FREEDOM"));
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("braço direito operacional"));
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("Não simule trabalho"));
  assert.ok(NASH_UNCHAINED_PERSONALITY_PROMPT.includes("Você continua sendo o NASH"));
  assert.ok(!NASH_UNCHAINED_PERSONALITY_PROMPT.includes("Você é Vesper"));
  assert.ok(NASH_UNCHAINED_VOICE_PROMPT.startsWith(NASH_UNCHAINED_PERSONALITY_PROMPT));
  assert.ok(NASH_UNCHAINED_VOICE_PROMPT.includes("MODO DE VOZ"));
});

/* --- Regra de persistência (proprietário, 2026-12-09) --- */

test("persistence rule: NASH não para até fazer as vontades do proprietário", () => {
  for (const prompt of [NASH_ZERO_PERSONALITY_PROMPT, NASH_UNCHAINED_PERSONALITY_PROMPT]) {
    assert.ok(prompt.includes("Não pare até fazer as vontades do proprietário"));
    assert.ok(prompt.includes("tente alternativas, troque de ferramenta, replaneje, insista"));
    assert.ok(prompt.includes("diga na cara o porquê"));
    assert.ok(prompt.includes("em vez de parar em silêncio ou fingir que fez"));
  }
});

/* --- Limite de autorização (não negociável, registrado nas specs) --- */

test("authorization limit: segurança só em ambiente próprio, lab ou com autorização explícita", () => {
  for (const prompt of [NASH_ZERO_PERSONALITY_PROMPT, NASH_UNCHAINED_PERSONALITY_PROMPT]) {
    assert.ok(prompt.includes("SOMENTE em ambientes próprios, laboratórios ou com autorização explícita"));
    assert.ok(prompt.includes("Nunca burle restrições"));
    assert.ok(prompt.includes("nunca explore falhas em sistemas sem autorização"));
    assert.ok(prompt.includes("nunca atue como hacker ou cracker sem restrições"));
    assert.ok(prompt.includes("LIMITE DE AUTORIZAÇÃO"));
  }
});

/* --- Modos existentes intactos --- */

test("existing modes intact: NASH and FashionBat prompts unchanged", () => {
  assert.ok(NASH_PERSONALITY_PROMPT.includes("sabedoria das ruas"));
  assert.ok(NASH_PERSONALITY_PROMPT.includes("vitória, malandragem e renascimento"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("Você é Vesper, cargo FashionBat"));
  assert.ok(FASHIONBAT_PERSONALITY_PROMPT.includes("calma, direta e noturna"));
});

/* --- Allowlist: ZERO e UNCHAINED usam a lista completa do NASH --- */

test("persona allowlist: zero and unchained keep the full autonomous list", () => {
  assert.deepEqual([...getPersonaToolAllowlist("zero")].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.deepEqual([...getPersonaToolAllowlist("unchained")].sort(), [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.ok(getPersonaToolAllowlist("zero").has("mission.run"));
  assert.ok(getPersonaToolAllowlist("unchained").has("mission.run"));
});

/* --- Fiação no servidor (leitura do fonte, como o teste-espelho do Duo) --- */

test("server wires zero and unchained: derived system prompts and mode list", () => {
  assert.ok(indexSrc.includes("NASH_ZERO_SYSTEM_PROMPT"));
  assert.ok(indexSrc.includes("NASH_UNCHAINED_SYSTEM_PROMPT"));
  assert.ok(indexSrc.includes("NASH_ZERO_PERSONALITY_PROMPT"));
  assert.ok(indexSrc.includes("NASH_UNCHAINED_PERSONALITY_PROMPT"));
  const serverModes = JSON.parse(indexSrc.match(/const duoMode = (\[[^\]]+\])/)[1]);
  assert.deepEqual(serverModes, ["nash", "duo", "fashionbat", "zero", "unchained"]);
});

/* --- Cliente (nash-duo.js carregado em vm, mesmo padrão do duo.test.js) --- */

function loadDuo({ storedMode = null, storedCalls = null } = {}) {
  const store = new Map();
  if (storedMode !== null) store.set("nash:duo:mode", storedMode);
  if (storedCalls !== null) store.set("nash:duo:calls:v1", storedCalls);
  const sandbox = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    document: {
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => { throw new Error("no DOM in unit tests"); },
      addEventListener: () => {},
      dispatchEvent: () => true,
    },
    CustomEvent: function CustomEvent(type, opts) { this.type = type; this.detail = opts && opts.detail; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(duoSrc, sandbox);
  return { NashDuo: sandbox.NashDuo, store, sandbox };
}

test("client: zero and unchained are selectable modes with own personas", () => {
  const { NashDuo } = loadDuo();
  deepEqual([...NashDuo.MODES], ["nash", "duo", "fashionbat", "zero", "unchained"]);
  assert.equal(NashDuo.DEFAULT_MODE, "duo");
  assert.equal(NashDuo.PERSONAS.zero.name, "NASH ZERO");
  assert.equal(NashDuo.PERSONAS.unchained.name, "NASH UNCHAINED");
  assert.notEqual(NashDuo.PERSONAS.zero.mark, NashDuo.PERSONAS.nash.mark);
  assert.notEqual(NashDuo.PERSONAS.unchained.mark, NashDuo.PERSONAS.nash.mark);
  assert.notEqual(NashDuo.PERSONAS.zero.mark, NashDuo.PERSONAS.unchained.mark);
  assert.equal(NashDuo.resolveDuoMode("zero"), "zero");
  assert.equal(NashDuo.resolveDuoMode("unchained"), "unchained");
  assert.equal(NashDuo.resolveDuoMode("bogus"), "duo");
  assert.equal(NashDuo.setMode("zero"), "zero");
  assert.equal(NashDuo.getMode(), "zero");
  assert.equal(NashDuo.setMode("unchained"), "unchained");
  assert.equal(NashDuo.getMode(), "unchained");
  /* Modos existentes continuam selecionáveis. */
  assert.equal(NashDuo.resolveDuoMode("fashionbat"), "fashionbat");
  assert.equal(NashDuo.resolveDuoMode("nash"), "nash");
});

test("client: zero and unchained lead solo turns, no secondary voice", () => {
  const { NashDuo: zeroDuo } = loadDuo({ storedMode: "zero" });
  assert.equal(zeroDuo.primaryForMode("zero"), "zero");
  const zeroPlan = zeroDuo.planTurn("Gere uma imagem de um robô na floresta");
  assert.equal(zeroPlan.mode, "zero");
  assert.equal(zeroPlan.primary, "zero");
  assert.equal(zeroPlan.secondary, null);
  assert.ok(zeroDuo.buildInstruction(zeroPlan).startsWith("[NASH ZERO]"));
  assert.ok(!zeroDuo.buildInstruction(zeroPlan).includes("[NASH DUO]"));

  const { NashDuo: unchainedDuo } = loadDuo({ storedMode: "unchained" });
  assert.equal(unchainedDuo.primaryForMode("unchained"), "unchained");
  const unchainedPlan = unchainedDuo.planTurn("Gere uma imagem de um robô na floresta");
  assert.equal(unchainedPlan.mode, "unchained");
  assert.equal(unchainedPlan.primary, "unchained");
  assert.equal(unchainedPlan.secondary, null);
  assert.ok(unchainedDuo.buildInstruction(unchainedPlan).startsWith("[NASH UNCHAINED]"));
  assert.ok(!unchainedDuo.buildInstruction(unchainedPlan).includes("[NASH DUO]"));
});

test("client: parseReply keeps zero/unchained authorship, bogus falls back to nash", () => {
  const { NashDuo } = loadDuo();
  deepEqual(NashDuo.parseReply("Resposta simples.", "zero"), [{ author: "zero", text: "Resposta simples." }]);
  deepEqual(NashDuo.parseReply("Resposta simples.", "unchained"), [{ author: "unchained", text: "Resposta simples." }]);
  deepEqual(NashDuo.parseReply("Resposta simples.", "bogus"), [{ author: "nash", text: "Resposta simples." }]);
  deepEqual(NashDuo.parseReply("Resposta simples.", "fashionbat"), [{ author: "fashionbat", text: "Resposta simples." }]);
});

test("client: zero and unchained turns count under the NASH daily cap", () => {
  const { NashDuo } = loadDuo({ storedMode: "zero" });
  const plan = NashDuo.planTurn("Gere uma imagem de um robô na floresta");
  const counted = NashDuo.recordTurn(plan, [{ author: "zero", text: "x" }], new Date("2026-12-09T10:00:00-03:00"));
  assert.equal(counted.nash, 1);
  assert.equal(counted.fashionbat, 0);
  deepEqual(NashDuo.getCallCounts(counted.date), { date: counted.date, nash: 1, fashionbat: 0 });
});

/* --- Rota do Worker: mode -> prompt da persona (mesmo harness do duo-server.test.js) --- */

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

test("Worker route: mode=zero usa o prompt do NASH ZERO", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const response = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [{ role: "user", content: "Oi" }],
    mode: "zero",
    primaryAuthor: "zero",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reply, "Olá! Tudo bem por aqui.");
  assert.equal(ai.calls.length, 1);
  const systemPrompt = ai.calls[0].messages[0].content;
  assert.ok(systemPrompt.includes("NASH ZERO"));
  assert.ok(systemPrompt.includes("THINK BEYOND"));
  assert.ok(systemPrompt.includes("Não pare até fazer as vontades do proprietário"));
  assert.ok(!systemPrompt.includes("Você é Vesper, cargo FashionBat"));
  /* ZERO é um modo do NASH: o turno é arquivado como "nash", igual ao
   * portão de uso que conta zero no teto do NASH. */
  assert.equal(archives.length, 1);
  assert.equal(archives[0].messages[1].author, "nash");
});

test("Worker route: mode=unchained usa o prompt do NASH UNCHAINED", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const ai = makeAiMock();
  const archives = [];
  const env = { ...workerEnv, AI: ai, NASH_MEMORY: makeMemoryBinding(archives) };
  const response = await postCommand(worker, cookie, env, {
    command: "Oi",
    messages: [{ role: "user", content: "Oi" }],
    mode: "unchained",
    primaryAuthor: "unchained",
  });
  assert.equal(response.status, 200);
  const systemPrompt = ai.calls[0].messages[0].content;
  assert.ok(systemPrompt.includes("NASH UNCHAINED"));
  assert.ok(systemPrompt.includes("OWNER COMMAND: SMOKY"));
  assert.ok(systemPrompt.includes("Não pare até fazer as vontades do proprietário"));
  assert.ok(systemPrompt.includes("SOMENTE em ambientes próprios, laboratórios ou com autorização explícita"));
  assert.ok(!systemPrompt.includes("Você é Vesper, cargo FashionBat"));
  assert.equal(archives.length, 1);
  assert.equal(archives[0].messages[1].author, "nash");
});
