import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";

/* OPERAÇÃO TWO — inbox da casa + identidade Muse.
 * Contrato: dono (sessão existente) e muse (token próprio, escopos
 * limitados) falam pela inbox persistida no DO; anônimo 401 sempre
 * (inclusive com NASH_PUBLIC_PREVIEW), idempotência não duplica,
 * claim é atômico, muse não conclui missão, mensagem da muse gera
 * resposta do Nash gravada (IA mockada aqui). */

const PWA_ORIGIN = "https://lordcrono.github.io";
const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const museToken = "test-muse-token-with-at-least-32-characters-long";

function createMemoryBinding() {
  const data = new Map();
  let queue = Promise.resolve();
  const storage = {
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, structuredClone(value)); },
    async delete(key) { data.delete(key); },
    async list(options = {}) {
      return new Map([...data.entries()]
        .filter(([key]) => !options.prefix || key.startsWith(options.prefix))
        .map(([key, value]) => [key, structuredClone(value)]));
    },
    async setAlarm() {},
    async deleteAlarm() {},
    async transaction(callback) {
      const previous = queue;
      let release;
      queue = new Promise(resolve => { release = resolve; });
      await previous;
      try {
        return await callback({
          get: async key => data.get(key),
          put: async (key, value) => data.set(key, structuredClone(value)),
          delete: async key => data.delete(key),
        });
      } finally { release(); }
    },
  };
  const memory = new NashMemory({ storage }, {});
  return {
    idFromName(name) { return name; },
    get() {
      return {
        fetch: (input, init) => memory.fetch(
          typeof input === "string" ? new Request(input, init) : input),
      };
    },
  };
}

function makeEnv(extra = {}) {
  return {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: sessionSecret,
    NASH_MUSE_TOKEN: museToken,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    AI: { async run() { return { response: "Recebido, parceira. A casa está de pé." }; } },
    NASH_MEMORY: createMemoryBinding(),
    ...extra,
  };
}

const req = (path, options = {}) => new Request("https://nash.example" + path, options);
const asMuse = (extra = {}) => ({ authorization: "Bearer " + museToken, ...extra });
const jsonHeaders = (extra = {}) => ({ "content-type": "application/json", ...extra });

async function loginOwner(env) {
  const response = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: jsonHeaders({ origin: PWA_ORIGIN }),
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

async function createMission(env, headers, body) {
  return worker.fetch(req("/api/inbox/missions", {
    method: "POST", headers: jsonHeaders(headers), body: JSON.stringify(body),
  }), env);
}

test("TWO: anônimo é 401 na inbox, inclusive com preview pública", async () => {
  const env = makeEnv({ NASH_PUBLIC_PREVIEW: "true" });
  for (const path of ["/api/inbox/missions", "/api/inbox/messages"]) {
    const response = await worker.fetch(req(path), env);
    assert.equal(response.status, 401, path);
  }
  const wrong = await worker.fetch(req("/api/inbox/missions", {
    headers: { authorization: "Bearer token-errado-com-mais-de-32-caracteres" },
  }), env);
  assert.equal(wrong.status, 401);
});

test("TWO: idempotência não duplica missão; mesma chave com outro conteúdo é 409", async () => {
  const env = makeEnv();
  const body = { titulo: "Provar a inbox", descricao: "Criar e consultar.", idempotencyKey: "muse:teste:1" };
  const first = await createMission(env, asMuse(), body);
  assert.equal(first.status, 201);
  const created = (await first.json()).mission;
  assert.equal(created.estado, "QUEUED");
  assert.equal(created.origem, "muse");
  assert.deepEqual(created.eventos.map(e => e.tipo), ["criada", "enfileirada"]);

  const again = await createMission(env, asMuse(), body);
  assert.equal(again.status, 200);
  const duplicated = await again.json();
  assert.equal(duplicated.duplicated, true);
  assert.equal(duplicated.mission.id, created.id);

  const conflict = await createMission(env, asMuse(), { ...body, titulo: "Outra coisa" });
  assert.equal(conflict.status, 409);

  const list = await worker.fetch(req("/api/inbox/missions", { headers: asMuse() }), env);
  assert.equal((await list.json()).missions.length, 1);
});

test("TWO: claim atômico, resultado vai para REVIEW e muse não conclui", async () => {
  const env = makeEnv();
  const created = (await (await createMission(env, asMuse(), {
    titulo: "Executar", descricao: "Fazer e postar resultado.", idempotencyKey: "muse:teste:2",
  })).json()).mission;

  const claim = await worker.fetch(req(`/api/inbox/missions/${created.id}/claim`, {
    method: "POST", headers: jsonHeaders(asMuse()), body: "{}",
  }), env);
  assert.equal(claim.status, 200);
  assert.equal((await claim.json()).mission.estado, "RUNNING");

  const secondClaim = await worker.fetch(req(`/api/inbox/missions/${created.id}/claim`, {
    method: "POST", headers: jsonHeaders(asMuse()), body: "{}",
  }), env);
  assert.equal(secondClaim.status, 409);

  const result = await worker.fetch(req(`/api/inbox/missions/${created.id}/result`, {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({ resumo: "Feito com evidência.", evidencias: ["teste 1/1"] }),
  }), env);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).mission.estado, "REVIEW");

  const conclude = await worker.fetch(req(`/api/inbox/missions/${created.id}/transition`, {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({ para: "COMPLETED" }),
  }), env);
  assert.equal(conclude.status, 403);

  const ownerToken = await loginOwner(env);
  const approved = await worker.fetch(req(`/api/inbox/missions/${created.id}/transition`, {
    method: "POST",
    headers: jsonHeaders({ origin: PWA_ORIGIN, authorization: "Bearer " + ownerToken }),
    body: JSON.stringify({ para: "COMPLETED" }),
  }), env);
  assert.equal(approved.status, 200);
  assert.equal(approved.headers.get("access-control-allow-origin"), PWA_ORIGIN);
  assert.equal((await approved.json()).mission.estado, "COMPLETED");
});

test("TWO: transição inválida recusa e limites de tamanho são impostos", async () => {
  const env = makeEnv();
  const created = (await (await createMission(env, asMuse(), {
    titulo: "Estados", descricao: "Transições.", idempotencyKey: "muse:teste:3",
  })).json()).mission;
  const invalid = await worker.fetch(req(`/api/inbox/missions/${created.id}/transition`, {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({ para: "COMPLETED" }),
  }), env);
  assert.equal(invalid.status, 403); // muse nem tenta concluir

  const ownerToken = await loginOwner(env);
  const ownerHeaders = { authorization: "Bearer " + ownerToken };
  const invalidOwner = await worker.fetch(req(`/api/inbox/missions/${created.id}/transition`, {
    method: "POST", headers: jsonHeaders(ownerHeaders),
    body: JSON.stringify({ para: "COMPLETED" }),
  }), env);
  assert.equal(invalidOwner.status, 409); // QUEUED → COMPLETED não existe

  const tooBig = await createMission(env, asMuse(), {
    titulo: "x".repeat(161), descricao: "ok", idempotencyKey: "muse:teste:4",
  });
  assert.equal(tooBig.status, 400);
  const noKey = await createMission(env, asMuse(), { titulo: "Sem chave", descricao: "ok" });
  assert.equal(noKey.status, 400);
  const bigMessage = await worker.fetch(req("/api/inbox/messages", {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({ texto: "x".repeat(4001) }),
  }), env);
  assert.equal(bigMessage.status, 400);
});

test("TWO: mensagem da muse gera resposta do Nash gravada na inbox", async () => {
  const env = makeEnv();
  const response = await worker.fetch(req("/api/inbox/messages", {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({
      texto: "Nash, aqui é a Vesper. Confirma que recebeu?",
      idempotencyKey: "muse:oi:1",
    }),
  }), env);
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.message.origem, "muse");
  assert.equal(body.message.estado, "respondida");
  assert.equal(body.reply.origem, "nash");
  assert.match(body.reply.texto, /Recebido, parceira/);
  assert.equal(body.message.respostaId, body.reply.id);

  const list = await worker.fetch(req("/api/inbox/messages", { headers: asMuse() }), env);
  const messages = (await list.json()).messages;
  assert.equal(messages.length, 2);
  assert.deepEqual(messages.map(m => m.origem), ["muse", "nash"]);

  const duplicated = await worker.fetch(req("/api/inbox/messages", {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({
      texto: "Nash, aqui é a Vesper. Confirma que recebeu?",
      idempotencyKey: "muse:oi:1",
    }),
  }), env);
  assert.equal(duplicated.status, 200);
  assert.equal((await duplicated.json()).duplicated, true);
});

test("TWO: IA indisponível não inventa resposta — estado honesto gravado", async () => {
  const env = makeEnv({
    AI: { async run() { throw new Error("provider down"); } },
  });
  const response = await worker.fetch(req("/api/inbox/messages", {
    method: "POST", headers: jsonHeaders(asMuse()),
    body: JSON.stringify({ texto: "Oi?", idempotencyKey: "muse:oi:falha" }),
  }), env);
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.message.estado, "falha_resposta");
  assert.equal(body.reply, null);
  assert.match(body.replyError, /não conseguiu responder/);
});
