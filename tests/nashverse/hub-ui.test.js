import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import worker from "../../src/index.js";
import { NashMemory } from "../../src/memory.js";

// F5 lote D — Hub UI do Nashverse (public/nashverse.js + fiação no App.js).
// Molde de tests/duo.test.js: o módulo carrega num contexto vm com
// document mínimo e fetch injetável; as rotas passam pelo harness do
// Worker com um NashMemory real (molde de tests/nashverse/hub-routes.test.js).

const [hubSrc, appSrc, html, css, sw] = await Promise.all([
  readFile(new URL("../../public/nashverse.js", import.meta.url), "utf8"),
  readFile(new URL("../../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../../public/style.css", import.meta.url), "utf8"),
  readFile(new URL("../../public/sw.js", import.meta.url), "utf8"),
]);

function loadHub() {
  const sandbox = {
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
  vm.runInContext(hubSrc, sandbox);
  return sandbox.Nashverse;
}

function stubFetch(routes) {
  return async (path, options = {}) => {
    const route = routes[path];
    if (!route) return { ok: false, status: 404, json: async () => ({ error: "Rota não encontrada." }) };
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      json: async () => structuredClone(route.body),
    };
  };
}

const FULL_ROUTES = {
  "/api/social": { status: 200, body: [{ id: "p1", author: "nash", origin: "ai", aiGenerated: true, content: "Missão concluída: gerador validado.", category: "missions", originEventId: "e1", originMissionId: "m1", comments: [{ author: "fashionbat", content: "Boa!" }], reactions: { like: 2 }, createdAt: "2026-12-09T00:00:00.000Z" }] },
  "/api/life-room": { status: 200, body: { npcs: { nash: { id: "nash", mood: "celebrating", status: "available" } }, recentEvents: [{ id: "e1", type: "mission.completed", author: "nash", missionId: "m1", reaction: "Missão concluída!", createdAt: "2026-12-09T00:00:00.000Z" }], counts: { totalEvents: 1, missionsCompleted: 1, missionsFailed: 0, improvements: 0 }, updatedAt: "2026-12-09T00:00:00.000Z", version: 1 } },
  "/api/agents": { status: 200, body: { agents: [{ id: "nash", name: "NASH", allowlist: ["mission.run", "network.fetch"], dailyQuota: 100, enabled: true }, { id: "fashionbat", name: "FashionBat", allowlist: ["library.read"], dailyQuota: 100, enabled: true }] } },
  "/api/notify": { status: 200, body: { items: [{ id: "n1", author: "fashionbat", category: "discoveries", title: "Referências", message: "Três referências encontradas.", read: false, createdAt: "2026-12-09T00:00:00.000Z" }], version: 1, updatedAt: "2026-12-09T00:00:00.000Z" } },
  "/api/assets": { status: 200, body: { assets: [{ id: "a1", name: "nash_00001_.png", mimeType: "image/png", size: 1234 }] } },
  "/api/apk/status": { status: 404, body: { error: "Rota não encontrada." } },
  "/api/jobs": { status: 200, body: { jobs: [{ id: "j1", title: "Resumo diário", status: "completed", scheduleId: "s1", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" }], version: 1, updatedAt: "2026-12-09T00:00:00.000Z" } },
  "/api/schedules": { status: 200, body: { schedules: [{ id: "s1", title: "Resumo diário", enabled: true, status: "scheduled", nextRunAt: "2026-12-10T09:00:00.000Z", runs: 3 }], version: 1, updatedAt: "2026-12-09T00:00:00.000Z" } },
};

const EMPTY_ROUTES = {
  "/api/social": { status: 200, body: [] },
  "/api/life-room": { status: 200, body: { npcs: {}, recentEvents: [], counts: { totalEvents: 0, missionsCompleted: 0, missionsFailed: 0, improvements: 0 }, updatedAt: null, version: 0 } },
  "/api/agents": { status: 200, body: { agents: [] } },
  "/api/notify": { status: 200, body: { items: [], version: 0, updatedAt: null } },
  "/api/assets": { status: 503, body: { error: "O bucket R2 ainda não está conectado. Configure o binding NASH_R2 no Worker." } },
  "/api/apk/status": { status: 404, body: { error: "Rota não encontrada." } },
  "/api/jobs": { status: 200, body: { jobs: [], version: 0, updatedAt: null } },
  "/api/schedules": { status: 200, body: { schedules: [], version: 0, updatedAt: null } },
};

test("hub module exposes the real endpoints and no fake data", () => {
  const Nashverse = loadHub();
  for (const path of ["/api/social", "/api/life-room", "/api/agents", "/api/notify", "/api/assets", "/api/comfyui/output", "/api/app-builder/apps/", "/api/apk/status", "/api/jobs", "/api/schedules"]) {
    assert.ok(Object.values(Nashverse.ENDPOINTS).includes(path), "missing endpoint: " + path);
  }
  assert.ok(hubSrc.includes("nenhum dado simulado") || hubSrc.includes("Nenhum dado simulado") || hubSrc.includes("sem fingir"));
  assert.ok(!hubSrc.includes("Math.random"), "hub must not invent data with Math.random");
  assert.ok(!hubSrc.includes("lorem"), "hub must not ship placeholder text");
  assert.doesNotMatch(hubSrc, /localStorage|sessionStorage|indexedDB/, "hub data stays on the server, not device storage");
  /* O hub só escreve no feed e na inbox; o gerador ComfyUI é só leitura. */
  assert.equal((hubSrc.match(/method: "POST"/g) || []).length, 1, "only the feed composer POSTs");
  assert.equal((hubSrc.match(/method: "PATCH"/g) || []).length, 1, "only mark-as-read PATCHes");
  assert.ok(!hubSrc.includes("/api/comfyui/jobs\", {\n      method"), "hub never writes to ComfyUI");
});

test("hub escapes content and marks AI origin on feed posts", () => {
  const Nashverse = loadHub();
  const post = Nashverse.normalizePosts([{
    id: "p1", author: "nash", origin: "ai", aiGenerated: true, content: "<script>alert(1)</script>", category: "missions",
    originMissionId: "m1", comments: [], reactions: { like: 1 }, createdAt: "2026-12-09T00:00:00.000Z",
  }])[0];
  const rendered = Nashverse.formatPost(post);
  assert.doesNotMatch(rendered, /<script>/);
  assert.match(rendered, /&lt;script&gt;/);
  assert.match(rendered, /origem: IA/);
  assert.match(rendered, /missão m1/);
  assert.match(rendered, /like 1/);
  const userPost = Nashverse.formatPost({ ...post, author: "user", origin: "user", aiGenerated: false, originMissionId: null });
  assert.match(userPost, /origem: usuário/);
  assert.doesNotMatch(userPost, /origem: IA/);
});

test("hub profiles show Registry allowlist and daily quota, never a fake number", () => {
  const Nashverse = loadHub();
  const withQuota = Nashverse.formatAgent(Nashverse.normalizeAgents([{ id: "nash", name: "NASH", allowlist: ["mission.run"], dailyQuota: 100, enabled: true }])[0]);
  assert.match(withQuota, /mission\.run/);
  assert.match(withQuota, /100/);
  assert.match(withQuota, /ativo/);
  const noQuota = Nashverse.formatAgent(Nashverse.normalizeAgents([{ id: "scout", name: "Scout", allowlist: [], dailyQuota: null, enabled: false }])[0]);
  assert.match(noQuota, /Teto diário: <strong>—<\/strong>/);
  assert.match(noQuota, /Allowlist: —/);
  assert.match(noQuota, /desativado/);
});

test("hub loads real data from every section with stubbed fetch", async () => {
  const Nashverse = loadHub();
  const state = await Nashverse.loadHubState(stubFetch(FULL_ROUTES));
  assert.equal(state.feed.status, "ok");
  assert.equal(state.feed.items[0].content, "Missão concluída: gerador validado.");
  assert.equal(state.life.status, "ok");
  assert.equal(state.life.items[0].type, "mission.completed");
  assert.equal(state.life.counts.missionsCompleted, 1);
  assert.equal(state.agents.status, "ok");
  assert.equal(state.agents.items.length, 2);
  assert.equal(state.agents.items[0].dailyQuota, 100);
  assert.equal(state.notify.status, "ok");
  assert.equal(state.notify.items[0].title, "Referências");
  assert.equal(state.assets.status, "ok");
  assert.equal(state.assets.items[0].name, "nash_00001_.png");
  assert.equal(state.jobs.status, "ok");
  assert.equal(state.jobs.items[0].status, "completed");
  assert.equal(state.schedules.status, "ok");
  assert.equal(state.schedules.items[0].enabled, true);
});

test("hub shows honest empty states and the real R2 error, never a fake feed", async () => {
  const Nashverse = loadHub();
  const state = await Nashverse.loadHubState(stubFetch(EMPTY_ROUTES));
  for (const key of ["feed", "life", "agents", "notify", "jobs", "schedules"]) {
    assert.equal(state[key].status, "empty", key + " must be empty, not faked");
    assert.deepEqual(state[key].items, []);
  }
  assert.equal(state.assets.status, "error");
  assert.match(state.assets.error, /bucket R2 ainda não está conectado/);
  const rendered = Nashverse.buildHubHtml(state);
  assert.match(rendered, /Ainda não há publicações no feed do Nashverse\./);
  assert.match(rendered, /LIFE ROOM ainda não registrou eventos/);
  assert.match(rendered, /Nenhuma notificação na inbox\./);
  assert.match(rendered, /Nenhum agente registrado\./);
  assert.match(rendered, /Nenhuma missão na central\./);
  assert.match(rendered, /Nenhum agendamento ativo\./);
  assert.match(rendered, /bucket R2 ainda não está conectado/);
});

test("hub APK panel is honestly unavailable while lote B has not landed", async () => {
  const Nashverse = loadHub();
  const state = await Nashverse.loadHubState(stubFetch(FULL_ROUTES));
  assert.equal(state.apk.status, "unavailable");
  assert.equal(state.apk.note, Nashverse.APK_UNAVAILABLE);
  const rendered = Nashverse.buildHubHtml(state);
  assert.match(rendered, /Bridge APK indisponível/);
  assert.match(rendered, /Nenhuma sessão é simulada/);
  /* Mesmo com o resto cheio, o painel APK não bloqueia o hub. */
  assert.equal(state.feed.status, "ok");
  assert.equal(state.jobs.status, "ok");
});

test("hub renders every section into a mount root and escapes gallery filenames", async () => {
  const Nashverse = loadHub();
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  const state = await Nashverse.loadHubState(stubFetch(FULL_ROUTES));
  assert.equal(Nashverse.renderHub(root, state), true);
  for (const id of ["nashverse-feed", "nashverse-life", "nashverse-agents", "nashverse-notify", "nashverse-gallery", "nashverse-apk", "nashverse-missions"]) {
    assert.ok(root.innerHTML.includes('id="' + id + '"'), "missing hub section: " + id);
  }
  assert.match(root.innerHTML, /Missão concluída: gerador validado\./);
  assert.match(root.innerHTML, /nash_00001_\.png/);
  const figure = Nashverse.formatComfyOutput({ filename: 'a"b.png', subfolder: "", type: "output", mediaKind: "image" });
  assert.match(figure, /\/api\/comfyui\/output\?filename=a%22b\.png/);
  assert.doesNotMatch(figure, /a"b\.png/);
  const jobUrl = Nashverse.comfyOutputUrl({ filename: "nash_00001_.png", subfolder: "", type: "output" });
  assert.equal(jobUrl, "/api/comfyui/output?filename=nash_00001_.png&type=output&subfolder=");
});

test("hub gallery resolves ComfyUI job outputs through the real history route", async () => {
  const Nashverse = loadHub();
  const fetchImpl = stubFetch({
    "/api/comfyui/jobs/prompt-1": { status: 200, body: { promptId: "prompt-1", state: "completed", outputs: [{ filename: "nash_00001_.png", subfolder: "", type: "output", mediaKind: "image" }] } },
  });
  const outcome = await Nashverse.loadComfyJobOutputs(fetchImpl, "prompt-1");
  assert.equal(outcome.ok, true);
  assert.equal(outcome.outputs.length, 1);
  assert.equal(outcome.outputs[0].filename, "nash_00001_.png");
  const empty = await Nashverse.loadComfyJobOutputs(fetchImpl, "  ");
  assert.equal(empty.ok, false);
  assert.match(empty.error, /Informe o id da tarefa/);
});

test("hub composer validates before posting and marks notifications read", async () => {
  const Nashverse = loadHub();
  const bad = await Nashverse.publishPost(stubFetch({}), { author: "nash", category: "updates", content: "   " });
  assert.equal(bad.ok, false);
  const seen = [];
  const recording = async (path, options = {}) => {
    seen.push({ path, body: options.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 201, json: async () => ({ post: { id: "p9" } }) };
  };
  const posted = await Nashverse.publishPost(recording, { author: "fashionbat", category: "ideas", content: "Ideia nova" });
  assert.equal(posted.ok, true);
  assert.equal(seen[0].path, "/api/social");
  assert.equal(seen[0].body.author, "fashionbat");
  assert.equal(seen[0].body.category, "ideas");
  const read = await Nashverse.markNotificationRead(recording, "n1");
  assert.equal(read.ok, true);
  assert.equal(seen[1].path, "/api/notify/read");
  assert.equal(seen[1].body.id, "n1");
});

test("hub wiring: script tag before App.js, card + mount in App.js, cache v49, styles", () => {
  assert.ok(html.indexOf("nashverse.js?v=nashverse-v49") !== -1, "index.html must load nashverse.js");
  assert.ok(html.indexOf("nashverse.js") < html.indexOf("App.js?v=nash-duo-v47"), "nashverse.js must load before App.js");
  assert.match(appSrc, /nashverse-hub/);
  assert.match(appSrc, /Nashverse/);
  assert.match(appSrc, /nashMakeHubCard\(\{ cls: "hub-card-visual", icon: "🌌", kicker: "NASHVERSE"/);
  assert.match(appSrc, /window\.Nashverse\.initHub\(\)/);
  /* O painel Studio não é reordenado nem reescrito pelo hub. */
  assert.match(appSrc, /studio-principal/);
  assert.match(appSrc, /if \(homeHub\) app\.insertBefore\(imageStudio, homeHub\)/);
  assert.match(sw, /nash-shell-v49/);
  assert.ok(sw.includes("/nashverse.js?v=nashverse-v49"), "service worker must cache nashverse.js");
  assert.match(css, /\.nashverse-hub/);
  assert.match(css, /\.nashverse-gallery-item/);
});

/* --- Smoke de rotas: o hub lê exatamente o que as rotas reais devolvem --- */

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  AI: { async run() { return { response: "Olá! Estou funcionando." }; } },
};
const req = (path, options = {}) => new Request("https://nash.example" + path, options);

function memoryBinding() {
  const data = new Map();
  let transactionQueue = Promise.resolve();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async delete(key) { return data.delete(key); },
      async list() { return new Map([...data.entries()].map(([key, value]) => [key, structuredClone(value)])); },
      async setAlarm() {},
      async transaction(callback) {
        const previous = transactionQueue;
        let release;
        transactionQueue = new Promise(resolve => { release = resolve; });
        await previous;
        try {
          return await callback({
            get: async key => data.get(key),
            put: async (key, value) => data.set(key, structuredClone(value)),
            delete: async key => data.delete(key),
            list: async () => new Map([...data.entries()].map(([key, value]) => [key, structuredClone(value)])),
          });
        } finally { release(); }
      },
    },
  }, {});
  return {
    idFromName(name) { return name; },
    get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; },
  };
}

async function login(loginEnv = env) {
  const response = await worker.fetch(req("/api/login", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), loginEnv);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("hub smoke: seeded post, life event, notification and agents render from real routes", async () => {
  const binding = memoryBinding();
  const memoryEnv = { ...env, NASH_MEMORY: binding };
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const post = await worker.fetch(req("/api/social", {
    method: "POST", headers,
    body: JSON.stringify({ author: "nash", content: "Missão concluída: gerador validado.", category: "missions" }),
  }), memoryEnv);
  assert.equal(post.status, 201);

  const event = await worker.fetch(req("/api/life-room", {
    method: "POST", headers,
    body: JSON.stringify({ event: { type: "mission.completed", author: "nash", sourceId: "mission:seed-1", payload: { missionId: "seed-1", stepIndex: 0, stepsCompleted: 1, stepsTotal: 1 } } }),
  }), memoryEnv);
  assert.equal(event.status, 200);

  const note = await worker.fetch(req("/api/notify", {
    method: "POST", headers,
    body: JSON.stringify({ author: "fashionbat", category: "discoveries", title: "Referências", message: "Três referências encontradas." }),
  }), memoryEnv);
  assert.equal(note.status, 201);

  const feed = await (await worker.fetch(req("/api/social", { headers: { cookie } }), memoryEnv)).json();
  const life = await (await worker.fetch(req("/api/life-room", { headers: { cookie } }), memoryEnv)).json();
  const notify = await (await worker.fetch(req("/api/notify", { headers: { cookie } }), memoryEnv)).json();
  const agents = await (await worker.fetch(req("/api/agents", { headers: { cookie } }), memoryEnv)).json();
  const jobs = await (await worker.fetch(req("/api/jobs", { headers: { cookie } }), memoryEnv)).json();
  const schedules = await (await worker.fetch(req("/api/schedules", { headers: { cookie } }), memoryEnv)).json();
  const assets = await worker.fetch(req("/api/assets", { headers: { cookie } }), memoryEnv);
  const apk = await worker.fetch(req("/api/apk/status", { headers: { cookie } }), memoryEnv);

  const Nashverse = loadHub();
  const fetchImpl = stubFetch({
    "/api/social": { status: 200, body: feed },
    "/api/life-room": { status: 200, body: life },
    "/api/agents": { status: 200, body: agents },
    "/api/notify": { status: 200, body: notify },
    "/api/assets": { status: assets.status, body: await assets.json() },
    "/api/apk/status": { status: apk.status, body: await apk.json() },
    "/api/jobs": { status: 200, body: jobs },
    "/api/schedules": { status: 200, body: schedules },
  });
  const state = await Nashverse.loadHubState(fetchImpl);
  assert.equal(state.feed.status, "ok");
  assert.equal(state.feed.items[0].content, "Missão concluída: gerador validado.");
  assert.equal(state.feed.items[0].origin, "ai");
  assert.equal(state.life.status, "ok");
  assert.equal(state.life.items[0].type, "mission.completed");
  assert.equal(state.life.counts.missionsCompleted, 1);
  assert.equal(state.notify.status, "ok");
  assert.equal(state.notify.items[0].title, "Referências");
  assert.equal(state.agents.status, "ok");
  assert.deepEqual(state.agents.items.map((agent) => agent.id), ["nash", "fashionbat"]);
  assert.equal(state.jobs.status, "empty");
  assert.deepEqual(state.jobs.items, []);
  assert.equal(state.schedules.status, "empty");
  assert.equal(state.assets.status, "error");
  assert.match(state.assets.error, /bucket R2 ainda não está conectado/);
  assert.equal(state.apk.status, "unavailable");

  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  assert.equal(Nashverse.renderHub(root, state), true);
  assert.match(root.innerHTML, /Missão concluída: gerador validado\./);
  assert.match(root.innerHTML, /mission\.completed/);
  assert.match(root.innerHTML, /Referências/);
  assert.match(root.innerHTML, /Bridge APK indisponível/);
  assert.match(root.innerHTML, /Nenhuma missão na central\./);
});
