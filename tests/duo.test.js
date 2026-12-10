import test from "node:test";
import assert from "node:assert/strict";
import { deepEqual } from "node:assert";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const [duoSrc, appSrc, html, css, sw] = await Promise.all([
  readFile(new URL("../public/nash-duo.js", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/style.css", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

/* Carrega nash-duo.js num contexto com localStorage + document mínimos.
 * As funções puras (classificação, plano, parse) não precisam de DOM; o
 * seletor de modo usa os stubs e nunca quebra sem DOM real. */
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

test("DUO defines two personas with distinct roles and no fake humanity", () => {
  const { NashDuo } = loadDuo();
  assert.equal(NashDuo.PERSONAS.nash.name, "NASH");
  assert.equal(NashDuo.PERSONAS.fashionbat.name, "FashionBat");
  assert.notEqual(NashDuo.PERSONAS.nash.mark, NashDuo.PERSONAS.fashionbat.mark);
  assert.ok(NashDuo.PERSONAS.nash.responsibilities.includes("Coordenar missões"));
  assert.ok(NashDuo.PERSONAS.nash.responsibilities.includes("Auditoria e validação"));
  assert.ok(NashDuo.PERSONAS.fashionbat.responsibilities.includes("Criatividade e brainstorming"));
  assert.ok(NashDuo.PERSONAS.fashionbat.responsibilities.includes("Revisão das respostas do NASH"));
  assert.ok(NashDuo.PERSONAS.fashionbat.responsibilities.includes("Apoio em projetos, música, imagens, vídeos e tarefas gerais"));
  /* Honestidade: uma só conexão de modelo, um só runtime de ferramentas. */
  assert.ok(duoSrc.includes("não há segundo modelo"));
  assert.ok(duoSrc.includes("UM runtime"));
  assert.ok(duoSrc.includes("Nada aqui abre conexão de rede"));
});

test("five chat modes exist and Duo is the default", () => {
  const { NashDuo } = loadDuo();
  deepEqual([...NashDuo.MODES], ["nash", "duo", "fashionbat", "zero", "unchained"]);
  assert.equal(NashDuo.DEFAULT_MODE, "duo");
  assert.equal(NashDuo.getMode(), "duo");
  assert.equal(NashDuo.resolveDuoMode("fashionbat"), "fashionbat");
  assert.equal(NashDuo.resolveDuoMode("bogus"), "duo");
  assert.equal(NashDuo.resolveDuoMode(undefined), "duo");
});

test("mode persists in localStorage and invalid values fall back to Duo", () => {
  const { NashDuo, store } = loadDuo();
  assert.equal(NashDuo.setMode("fashionbat"), "fashionbat");
  assert.equal(NashDuo.getMode(), "fashionbat");
  assert.equal(store.get("nash:duo:mode"), "fashionbat");
  assert.equal(NashDuo.setMode("bogus"), "duo");
  assert.equal(NashDuo.getMode(), "duo");
  const { NashDuo: fresh } = loadDuo({ storedMode: "bogus" });
  assert.equal(fresh.getMode(), "duo");
  const { NashDuo: solo } = loadDuo({ storedMode: "nash" });
  assert.equal(solo.getMode(), "nash");
});

test("intent classification routes execution to NASH and conversation to FashionBat", () => {
  const { NashDuo } = loadDuo();
  const cases = [
    ["Escreva o código para somar dois números", "code"],
    ["Gere uma imagem de um robô na floresta", "execution"],
    ["Me dê ideias de nome para meu projeto", "creative"],
    ["O que achou do meu plano?", "review"],
    ["Organize minhas tarefas de hoje", "organization"],
    ["Explique o que é fotossíntese de um jeito simples", "conversation"],
    ["Crie uma missão para lançar meu app do zero, passo a passo", "mission"],
  ];
  for (const [text, intent] of cases) {
    assert.equal(NashDuo.classifyIntent(text), intent, text);
  }
});

test("efficiency rule: second persona speaks only when she adds value", () => {
  const { NashDuo } = loadDuo();
  /* Duo + execução pura: FashionBat só entra quando acrescentar valor. */
  const exec = NashDuo.planTurn("Gere uma imagem de um robô na floresta");
  assert.equal(exec.mode, "duo");
  assert.equal(exec.intent, "execution");
  assert.equal(exec.primary, "nash");
  assert.equal(exec.secondary, "fashionbat");
  assert.equal(exec.secondCondition, "when-adds-value");
  /* Duo + missão: FashionBat participa do fluxo (análise + revisão). */
  const mission = NashDuo.planTurn("Crie uma missão para lançar meu app do zero, passo a passo");
  assert.equal(mission.intent, "mission");
  assert.equal(mission.primary, "nash");
  assert.equal(mission.secondary, "fashionbat");
  assert.equal(mission.secondCondition, "flow");
  /* Duo + criatividade: FashionBat lidera; NASH só com profundidade técnica. */
  const creative = NashDuo.planTurn("Me dê ideias de nome para meu projeto");
  assert.equal(creative.primary, "fashionbat");
  assert.equal(creative.secondary, "nash");
  assert.equal(creative.secondCondition, "when-adds-value");
  /* Modos solo: não há segunda persona — o modo solo é o caminho de desligar. */
  NashDuo.setMode("nash");
  const soloNash = NashDuo.planTurn("Me dê ideias de nome para meu projeto");
  assert.equal(soloNash.primary, "nash");
  assert.equal(soloNash.secondary, null);
  NashDuo.setMode("fashionbat");
  const soloFashion = NashDuo.planTurn("Escreva o código para somar dois números");
  assert.equal(soloFashion.primary, "fashionbat");
  assert.equal(soloFashion.secondary, null);
});

test("efficiency gate: one model call per turn, second voice never forces a second inference", () => {
  const { NashDuo } = loadDuo();
  assert.equal(NashDuo.MAX_MODEL_CALLS_PER_TURN, 1);
  const mission = NashDuo.planTurn("Crie uma missão para lançar meu app do zero, passo a passo");
  assert.equal(NashDuo.efficiencyGate(mission), true);
  const exec = NashDuo.planTurn("Gere uma imagem de um robô na floresta");
  assert.equal(NashDuo.efficiencyGate(exec), true);
  NashDuo.setMode("nash");
  assert.equal(NashDuo.efficiencyGate(NashDuo.planTurn("Gere uma imagem")), false);
  assert.equal(NashDuo.efficiencyGate(null), false);
  assert.equal(NashDuo.efficiencyGate({ secondary: null }), false);
  /* Guarda estática: o App.js só chama /api/command duas vezes quando o
   * usuário confirma a inferência paga (402) — nunca por causa do Duo. */
  const fetchCount = appSrc.split('fetch("/api/command"').length - 1;
  assert.equal(fetchCount, 2);
  const firstFetch = appSrc.indexOf('fetch("/api/command"');
  const secondFetch = appSrc.indexOf('fetch("/api/command"', firstFetch + 1);
  const between = appSrc.slice(firstFetch, secondFetch);
  assert.ok(between.includes('response.status === 402'));
  assert.ok(between.includes("paid_inference_consent"));
});

test("instruction carries ASCII markers and the efficiency rule in Duo; solo NASH adds nothing", () => {
  const { NashDuo } = loadDuo();
  const duo = NashDuo.planTurn("Gere uma imagem de um robô na floresta");
  assert.ok(duo.instruction.includes("[NASH]"));
  assert.ok(duo.instruction.includes("[FASHIONBAT]"));
  assert.ok(duo.instruction.includes("só fala quando acrescenta valor"));
  assert.ok(duo.instruction.includes("UMA chamada"));
  const mission = NashDuo.planTurn("Crie uma missão para lançar meu app do zero, passo a passo");
  assert.ok(mission.instruction.includes("FLUXO DE MISSÃO"));
  NashDuo.setMode("nash");
  assert.equal(NashDuo.planTurn("Gere uma imagem").instruction, "");
  NashDuo.setMode("fashionbat");
  assert.ok(NashDuo.planTurn("Oi").instruction.includes("FashionBat"));
});

test("buildCommand keeps the user message intact and appends the instruction only", () => {
  const { NashDuo } = loadDuo();
  NashDuo.setMode("nash");
  const solo = NashDuo.planTurn("Oi");
  assert.equal(NashDuo.buildCommand("Oi", solo), "Oi");
  NashDuo.setMode("duo");
  const duo = NashDuo.planTurn("Oi");
  const built = NashDuo.buildCommand("Oi", duo);
  assert.ok(built.startsWith("Oi\n\n"));
  assert.ok(built.includes("[NASH DUO]"));
});

test("parseReply splits persona sections and falls back without markers", () => {
  const { NashDuo } = loadDuo();
  const both = NashDuo.parseReply("[NASH] Plano pronto: 3 passos. [FASHIONBAT] Adorei! Só trocaria o passo 2 por algo mais simples.");
  deepEqual(both, [
    { author: "nash", text: "Plano pronto: 3 passos." },
    { author: "fashionbat", text: "Adorei! Só trocaria o passo 2 por algo mais simples." },
  ]);
  const single = NashDuo.parseReply("Resposta simples.", "fashionbat");
  deepEqual(single, [{ author: "fashionbat", text: "Resposta simples." }]);
  const beforeMarker = NashDuo.parseReply("Começo sem marcador. [FASHIONBAT] Depois dela.", "nash");
  deepEqual(beforeMarker, [
    { author: "nash", text: "Começo sem marcador." },
    { author: "fashionbat", text: "Depois dela." },
  ]);
  /* Só marcadores vazios: nada se perde — volta a resposta original. */
  const empty = NashDuo.parseReply("[NASH] [FASHIONBAT]", "nash");
  assert.equal(empty.length, 1);
  assert.equal(empty[0].text, "[NASH] [FASHIONBAT]");
  assert.equal(NashDuo.stripMarkers("[NASH] Oi [FASHIONBAT] Olá"), "Oi Olá");
});

test("mission flow has five stages in the specified order with owners", () => {
  const { NashDuo } = loadDuo();
  deepEqual(NashDuo.MISSION_STAGES.map((stage) => stage.id), ["objective", "analysis", "execution", "review", "final"]);
  deepEqual(NashDuo.MISSION_STAGES.map((stage) => stage.owner), ["nash", "fashionbat", "nash", "fashionbat", "nash"]);
  assert.ok(NashDuo.MISSION_STAGES[1].label.includes("FashionBat analisa"));
  assert.ok(NashDuo.MISSION_STAGES[3].label.includes("FashionBat revisa"));
});

test("per-persona allowlist: FashionBat is a strict subset, NASH keeps the full list", () => {
  const { NashDuo } = loadDuo();
  const nash = NashDuo.getPersonaToolAllowlist("nash");
  const fashionbat = NashDuo.getPersonaToolAllowlist("fashionbat");
  assert.equal(nash.length, 21);
  assert.equal(fashionbat.length, 11);
  for (const tool of fashionbat) assert.ok(nash.includes(tool), tool + " must be in the NASH list");
  for (const excluded of ["mission.run", "mission.resume", "code.sandbox", "library.writetext", "library.edittext", "library.converttext", "tasks.manage", "core.plan", "singularity.plan", "delta.plan"]) {
    assert.equal(NashDuo.toolAllowedFor("fashionbat", excluded), false, "FashionBat must not run " + excluded);
    assert.equal(NashDuo.toolAllowedFor("nash", excluded), true, "NASH keeps " + excluded);
  }
  for (const kept of ["delta.audit", "library.read", "google.gmail.search", "network.fetch", "comfyui.status"]) {
    assert.equal(NashDuo.toolAllowedFor("fashionbat", kept), true, "FashionBat keeps " + kept);
  }
  assert.equal(NashDuo.toolAllowedFor("bogus-persona", "mission.run"), true);
  /* A lista devolvida é cópia: mexer nela não contamina o módulo. */
  const copy = NashDuo.getPersonaToolAllowlist("fashionbat");
  copy.push("mission.run");
  assert.equal(NashDuo.toolAllowedFor("fashionbat", "mission.run"), false);
});

test("call counting: primary always counts, secondary only when she really spoke", () => {
  const { NashDuo } = loadDuo();
  deepEqual(NashDuo.getTodayCallCounts(), { date: NashDuo.getTodayCallCounts().date, nash: 0, fashionbat: 0 });
  const day = new Date("2026-12-06T12:00:00");
  const duo = NashDuo.planTurn("Gere uma imagem de um robô");
  const counted = NashDuo.recordTurn(duo, [{ author: "nash", text: "x" }, { author: "fashionbat", text: "y" }], day);
  deepEqual(counted, { date: "2026-12-06", nash: 1, fashionbat: 1 });
  /* Segunda vez no mesmo dia, só o NASH falou: FashionBat não conta. */
  NashDuo.recordTurn(duo, [{ author: "nash", text: "só eu" }], day);
  deepEqual(NashDuo.getCallCounts("2026-12-06"), { date: "2026-12-06", nash: 2, fashionbat: 1 });
  /* Modo solo: só a primaria conta. */
  NashDuo.setMode("fashionbat");
  const solo = NashDuo.planTurn("Oi");
  NashDuo.recordTurn(solo, [{ author: "fashionbat", text: "oi" }], day);
  deepEqual(NashDuo.getCallCounts("2026-12-06"), { date: "2026-12-06", nash: 2, fashionbat: 2 });
  assert.equal(NashDuo.recordTurn(null, []), null);
  deepEqual(NashDuo.getCallCounts("2099-01-01"), { date: "2099-01-01", nash: 0, fashionbat: 0 });
});

test("call counting survives corrupt storage and prunes to 30 days", () => {
  const { NashDuo } = loadDuo({ storedCalls: "isto não é JSON {" });
  deepEqual(NashDuo.getCallCounts("2026-12-06"), { date: "2026-12-06", nash: 0, fashionbat: 0 });
  /* 31 dias registrados, só os 30 mais recentes guardados. */
  const probe = loadDuo();
  for (let day = 1; day <= 31; day++) {
    probe.NashDuo.recordTurn(probe.NashDuo.planTurn("Oi"), [{ author: "nash", text: "x" }], new Date(2026, 0, day, 12));
  }
  const saved = JSON.parse(probe.store.get("nash:duo:calls:v1"));
  assert.equal(Object.keys(saved).length, 30);
  assert.equal(saved["2026-01-01"], undefined);
  assert.equal(saved["2026-01-31"].nash, 1);
});

test("the Duo module never opens a model connection or touches tools", () => {
  for (const forbidden of ["fetch(", "XMLHttpRequest", "WebSocket", "NashRouter", "apiKey", "Authorization", "EventSource"]) {
    assert.ok(!duoSrc.includes(forbidden), "nash-duo.js must not contain " + forbidden);
  }
});

test("App.js wires the Duo into the chat flow and keeps the generator intact", () => {
  assert.ok(appSrc.includes("window.NashDuo"));
  assert.ok(appSrc.includes("planTurn"));
  assert.ok(appSrc.includes("parseReply"));
  assert.ok(appSrc.includes("stripMarkers"));
  assert.ok(appSrc.includes("recordTurn"));
  assert.ok(appSrc.includes("fashionbat-message"));
  assert.ok(appSrc.includes("message-author"));
  assert.ok(appSrc.includes("duoPlan"));
  assert.ok(appSrc.includes("mode:"));
  assert.ok(appSrc.includes("primaryAuthor"));
  /* O fluxo do gerador ComfyUI não foi tocado: identificadores intactos. */
  assert.ok(appSrc.includes("submitComfyOrCompute"));
  assert.ok(appSrc.includes("monitorComfyJob"));
  assert.ok(appSrc.includes("addComfyOutput"));
  /* A autoria não vaza para o servidor pelo histórico: o payload manda role/content. */
  assert.ok(appSrc.includes("messages: history.slice(-10).map(({ role, content }) => ({ role, content }))"));
});

test("Duo UI is present: script tag, FashionBat style, toggle and v47 cache", () => {
  const duoScript = html.indexOf("nash-duo.js");
  const appScript = html.indexOf("App.js?v=nash-duo-v47");
  assert.ok(duoScript !== -1, "index.html must load nash-duo.js");
  assert.ok(duoScript < appScript, "nash-duo.js must load before App.js");
  assert.ok(html.includes("nash-duo.js?v=nash-duo-v47"));
  assert.ok(css.includes(".fashionbat-message"));
  assert.ok(css.includes(".message-author"));
  assert.ok(css.includes(".nash-duo-toggle"));
  assert.ok(css.includes(".nash-duo-toggle-button"));
  assert.ok(sw.includes("/nash-duo.js?v=nash-duo-v47"));
  assert.ok(sw.includes("nash-shell-v49"));
  assert.ok(html.includes("style.css?v=nash-duo-v47"));
  for (const file of [duoSrc, appSrc, html, css, sw]) {
    assert.ok(!file.includes("nash-studio-unified-v46"), "no v46 token may remain");
    assert.ok(!file.includes("nash-shell-v46"), "no v46 cache name may remain");
  }
});
