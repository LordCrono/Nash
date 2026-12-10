import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";
import { redactSecrets } from "../src/evolver.js";

// Memory v2 — notas por projeto + busca (GET /api/memory/search).
// O blob padrão de 8 KB (/memory) não muda de formato nem de comportamento:
// estas notas vivem sob a chave nash:memory-notes:v1 no mesmo Durable Object.

// Mesmo double de armazenamento em memória de
// tests/memory-durable-restart.test.js: o storage sobrevive à recriação da
// instância do DO e as transações são serializadas.
function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async deleteAlarm() {},
    async setAlarm() {},
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const transaction = {
          get: async key => structuredClone(records.get(key)),
          put: async (key, value) => records.set(key, structuredClone(value)),
          delete: async key => records.delete(key),
          // A transação real do Durable Object também expõe list()
          // (o restore de backup a usa); o double a espelha.
          list: async () => new Map([...records].map(([key, value]) => [key, structuredClone(value)])),
        };
        return callback(transaction);
      });
      transactionTail = run.catch(() => {});
      return run;
    },
  };
  return storage;
}

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  AI: { async run() { return { response: "Olá! Estou funcionando." }; } },
};
const req = (path, options = {}) => new Request("https://nash.example" + path, options);

// Mesmo binding de tests/worker.test.js: um NashMemory real sobre um Map.
function memoryBinding(initialContent = "", doEnv = {}) {
  const data = new Map([["nash:durable-jobs:v1", { jobs: [], version: 0, updatedAt: null }], ["nash:owner-memory:v1", {
    content: initialContent, version: initialContent ? 1 : 0,
    updatedAt: initialContent ? "2026-11-04T12:00:00.000Z" : null,
  }]]);
  let transactionQueue = Promise.resolve();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async delete(key) { data.delete(key); },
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
  }, doEnv);
  return {
    idFromName(name) { return name; },
    get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; },
    seed(key, value) { data.set(key, structuredClone(value)); },
    async alarm() { return instance.alarm(); },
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

async function postNote(instance, project, content) {
  const response = await instance.fetch(new Request("https://nash.internal/memory/notes", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ project, content }),
  }));
  assert.equal(response.status, 200, "POST /memory/notes deve aceitar a nota: " + await response.clone().text());
  return response.json();
}

async function searchNotes(instance, queryString) {
  const response = await instance.fetch(new Request("https://nash.internal/memory/search" + queryString));
  return response;
}

test("memory search returns only the notes of the matching project", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  await postNote(instance, "nash-cinema", "Plano de vídeo: robô na floresta mágica, 512x512 LCM");
  await postNote(instance, "nash-beats", "Batida trap 140bpm com 808");

  const byContent = await searchNotes(instance, "?q=rob%C3%B4");
  assert.equal(byContent.status, 200);
  const byContentBody = await byContent.json();
  assert.equal(byContentBody.total, 1);
  assert.equal(byContentBody.notes[0].project, "nash-cinema");
  assert.match(byContentBody.notes[0].content, /robô/);

  const byOtherContent = await searchNotes(instance, "?q=140bpm");
  assert.equal((await byOtherContent.json()).notes[0].project, "nash-beats");

  // O termo também casa com o nome do projeto.
  const byProjectName = await searchNotes(instance, "?q=nash-beats");
  const byProjectBody = await byProjectName.json();
  assert.equal(byProjectBody.total, 1);
  assert.equal(byProjectBody.notes[0].project, "nash-beats");

  const missing = await searchNotes(instance, "?q=termo-que-nao-existe");
  const missingBody = await missing.json();
  assert.equal(missing.status, 200);
  assert.equal(missingBody.total, 0);
  assert.deepEqual(missingBody.notes, []);
});

test("memory search rejects empty, missing and oversized queries", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  await postNote(instance, "nash-cinema", "Nota presente para garantir que o 400 não é falta de dados");

  const missing = await searchNotes(instance, "");
  assert.equal(missing.status, 400);

  const blank = await searchNotes(instance, "?q=%20%20");
  assert.equal(blank.status, 400);

  const oversized = await searchNotes(instance, "?q=" + "x".repeat(201));
  assert.equal(oversized.status, 400);
});

test("memory search project filter narrows results to one project", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  await postNote(instance, "nash-cinema", "Revisão do roteiro do curta");
  await postNote(instance, "nash-beats", "Revisão da mixagem da faixa");

  const both = await searchNotes(instance, "?q=revis%C3%A3o");
  assert.equal((await both.json()).total, 2);

  const filtered = await searchNotes(instance, "?q=revis%C3%A3o&project=nash-cinema");
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.total, 1);
  assert.equal(filteredBody.notes[0].project, "nash-cinema");

  // O filtro é insensível a maiúsculas/minúsculas.
  const caseInsensitive = await searchNotes(instance, "?q=revis%C3%A3o&project=NASH-BEATS");
  assert.equal((await caseInsensitive.json()).notes[0].project, "nash-beats");
});

test("note operations leave the default 8 KB memory note untouched", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  const saved = await instance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "nota padrão do usuário" }),
  }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).version, 1);

  await postNote(instance, "nash-cinema", "Nota de projeto um");
  await postNote(instance, "nash-beats", "Nota de projeto dois");

  // O blob padrão não mudou: mesmo conteúdo e mesma versão.
  const loaded = await instance.fetch(new Request("https://nash.internal/memory"));
  assert.equal(loaded.status, 200);
  assert.deepEqual(await loaded.json(), {
    content: "nota padrão do usuário",
    version: 1,
    updatedAt: (await storage.get("nash:owner-memory:v1")).updatedAt,
  });

  // DELETE do blob continua funcionando e não apaga as notas.
  const cleared = await instance.fetch(new Request("https://nash.internal/memory", {
    method: "DELETE", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1 }),
  }));
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).content, "");
  const stillThere = await searchNotes(instance, "?q=projeto");
  assert.equal((await stillThere.json()).total, 2);
});

test("memory notes reject invalid project, content and credentials", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  const attempt = async (project, content) => {
    const response = await instance.fetch(new Request("https://nash.internal/memory/notes", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ project, content }),
    }));
    return response.status;
  };
  assert.equal(await attempt("", "conteúdo válido"), 400);
  assert.equal(await attempt("   ", "conteúdo válido"), 400);
  assert.equal(await attempt("nash-cinema", ""), 400);
  assert.equal(await attempt("nash-cinema", "   "), 400);
  assert.equal(await attempt("nash-cinema", "x".repeat(4001)), 400);
  assert.equal(await attempt("p".repeat(65), "conteúdo válido"), 400);

  // O conteúdo com cara de credencial é recusado (mesma guarda do blob).
  const secretLike = "minha chave sk-abcdefghij0123456789 aqui";
  assert.notEqual(redactSecrets(secretLike), secretLike, "a fixture precisa parecer uma credencial");
  assert.equal(await attempt("nash-cinema", secretLike), 400);
});

test("memory notes survive Durable Object instance recreation", async () => {
  const storage = durableStorageHarness();
  const firstInstance = new NashMemory({ storage }, {});
  await postNote(firstInstance, "nash-cinema", "Nota que sobrevive ao restart");

  const restartedInstance = new NashMemory({ storage }, {});
  const found = await searchNotes(restartedInstance, "?q=sobrevive");
  assert.equal(found.status, 200);
  const body = await found.json();
  assert.equal(body.total, 1);
  assert.equal(body.notes[0].project, "nash-cinema");
});

test("memory notes can be deleted by id", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  const created = await postNote(instance, "nash-cinema", "Nota temporária para apagar");
  const id = created.note.id;
  assert.ok(id);

  const deleted = await instance.fetch(new Request("https://nash.internal/memory/notes?id=" + encodeURIComponent(id), { method: "DELETE" }));
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).removed, true);
  const gone = await searchNotes(instance, "?q=tempor%C3%A1ria");
  assert.equal((await gone.json()).total, 0);

  const again = await instance.fetch(new Request("https://nash.internal/memory/notes?id=" + encodeURIComponent(id), { method: "DELETE" }));
  assert.equal(again.status, 404);

  const noId = await instance.fetch(new Request("https://nash.internal/memory/notes", { method: "DELETE" }));
  assert.equal(noId.status, 400);
});

test("memory notes survive validated backup export and restore", async () => {
  const sourceStorage = durableStorageHarness();
  const sourceMemory = new NashMemory({ storage: sourceStorage }, {});
  await postNote(sourceMemory, "nash-cinema", "Nota preservada no backup");

  const exported = await sourceMemory.fetch(new Request("https://nash.internal/backup"));
  assert.equal(exported.status, 200);
  const backup = await exported.json();
  assert.ok(backup.records.some(record => record.key === "nash:memory-notes:v1"));

  const restoredStorage = durableStorageHarness();
  const restoredMemory = new NashMemory({ storage: restoredStorage }, {});
  const restored = await restoredMemory.fetch(new Request("https://nash.internal/backup", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(backup),
  }));
  assert.equal(restored.status, 200);
  const found = await searchNotes(restoredMemory, "?q=preservada");
  const body = await found.json();
  assert.equal(body.total, 1);
  assert.equal(body.notes[0].project, "nash-cinema");
});

test("memory search route requires an authenticated session", async () => {
  const r = await worker.fetch(req("/api/memory/search?q=teste"), { ...env, NASH_MEMORY: memoryBinding() });
  assert.equal(r.status, 401);
});

test("memory notes route refuses writes from another origin", async () => {
  const r = await worker.fetch(req("/api/memory/notes", {
    method: "POST",
    headers: { origin: "https://evil.example", cookie: await login(), "content-type": "application/json" },
    body: JSON.stringify({ project: "nash-cinema", content: "não deve salvar" }),
  }), { ...env, NASH_MEMORY: memoryBinding() });
  assert.equal(r.status, 403);
});

test("memory notes and search work end to end through the Worker", async () => {
  const binding = memoryBinding();
  const memoryEnv = { ...env, NASH_MEMORY: binding };
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const first = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-cinema", content: "Robô na floresta mágica" }),
  }), memoryEnv);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).note.project, "nash-cinema");

  const second = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-beats", content: "Batida 140bpm" }),
  }), memoryEnv);
  assert.equal(second.status, 200);

  const found = await worker.fetch(req("/api/memory/search?q=rob%C3%B4", { headers: { cookie } }), memoryEnv);
  assert.equal(found.status, 200);
  const foundBody = await found.json();
  assert.equal(foundBody.total, 1);
  assert.equal(foundBody.notes[0].project, "nash-cinema");

  const emptyQuery = await worker.fetch(req("/api/memory/search", { headers: { cookie } }), memoryEnv);
  assert.equal(emptyQuery.status, 400);

  // O endpoint antigo continua idêntico: blob vazio, versão 0.
  const blob = await worker.fetch(req("/api/memory", { headers: { cookie } }), memoryEnv);
  assert.equal(blob.status, 200);
  assert.deepEqual(await blob.json(), { content: "", version: 0, updatedAt: null });
});

/* NASH DUO (§7) — campo author nas notas, default retrocompatível "nash". */

async function postNoteWithAuthor(instance, project, content, author) {
  const body = { project, content };
  if (author !== undefined) body.author = author;
  const response = await instance.fetch(new Request("https://nash.internal/memory/notes", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  assert.equal(response.status, 200, "POST /memory/notes deve aceitar a nota: " + await response.clone().text());
  return response.json();
}

test("memory notes record the author, default nash", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  const withAuthor = await postNoteWithAuthor(instance, "nash-duo", "Nota da FashionBat", "fashionbat");
  assert.equal(withAuthor.note.author, "fashionbat");
  const withoutAuthor = await postNoteWithAuthor(instance, "nash-duo", "Nota sem autora");
  assert.equal(withoutAuthor.note.author, "nash");
  /* Autora inválida no DO é normalizada para "nash" (a rota do Worker
   * rejeita com 400 — ver teste abaixo). */
  const bogus = await postNoteWithAuthor(instance, "nash-duo", "Nota com autora inválida", "bogus");
  assert.equal(bogus.note.author, "nash");
  const found = await searchNotes(instance, "?q=Nota");
  const body = await found.json();
  assert.equal(body.total, 3);
  assert.deepEqual(body.notes.map(note => note.author).sort(), ["fashionbat", "nash", "nash"]);
});

test("memory notes route rejects an invalid author", async () => {
  const binding = memoryBinding();
  const memoryEnv = { ...env, NASH_MEMORY: binding };
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };
  const bogus = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-duo", content: "não deve salvar", author: "bogus" }),
  }), memoryEnv);
  assert.equal(bogus.status, 400);
  const fashionbat = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-duo", content: "Nota da FashionBat", author: "fashionbat" }),
  }), memoryEnv);
  assert.equal(fashionbat.status, 200);
  assert.equal((await fashionbat.json()).note.author, "fashionbat");
});

test("memory notes keep the author through backup export and restore", async () => {
  const sourceStorage = durableStorageHarness();
  const sourceMemory = new NashMemory({ storage: sourceStorage }, {});
  await postNoteWithAuthor(sourceMemory, "nash-duo", "Nota da FashionBat no backup", "fashionbat");

  const exported = await sourceMemory.fetch(new Request("https://nash.internal/backup"));
  assert.equal(exported.status, 200);
  const backup = await exported.json();
  assert.ok(backup.records.some(record => record.key === "nash:memory-notes:v1"));

  const restoredStorage = durableStorageHarness();
  const restoredMemory = new NashMemory({ storage: restoredStorage }, {});
  const restored = await restoredMemory.fetch(new Request("https://nash.internal/backup", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(backup),
  }));
  assert.equal(restored.status, 200);
  const found = await searchNotes(restoredMemory, "?q=backup");
  const body = await found.json();
  assert.equal(body.total, 1);
  assert.equal(body.notes[0].author, "fashionbat");
});

/* NASHVERSE Fase 5 (hub) — evidência da auditoria §5: a busca filtra por
 * autor; /memory/search?author=fashionbat retorna só as notas dela. */

test("memory search author filter returns only that author's notes", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  await postNoteWithAuthor(instance, "nash-duo", "Plano de estilo da FashionBat", "fashionbat");
  await postNoteWithAuthor(instance, "nash-duo", "Plano de estilo do NASH", "nash");
  await postNoteWithAuthor(instance, "nash-duo", "Plano de estilo sem autora");

  const all = await searchNotes(instance, "?q=plano");
  assert.equal((await all.json()).total, 3);

  const hers = await searchNotes(instance, "?q=plano&author=fashionbat");
  const hersBody = await hers.json();
  assert.equal(hers.status, 200);
  assert.equal(hersBody.total, 1);
  assert.equal(hersBody.author, "fashionbat");
  assert.equal(hersBody.notes[0].author, "fashionbat");
  assert.match(hersBody.notes[0].content, /FashionBat/);

  const his = await searchNotes(instance, "?q=plano&author=nash");
  const hisBody = await his.json();
  assert.equal(hisBody.total, 2, "a nota sem autora conta como nash (default retrocompatível)");
  assert.ok(hisBody.notes.every(note => note.author === "nash"));

  // O filtro combina com o filtro de projeto.
  const combined = await searchNotes(instance, "?q=plano&author=fashionbat&project=nash-duo");
  assert.equal((await combined.json()).total, 1);
  const otherProject = await searchNotes(instance, "?q=plano&author=fashionbat&project=nash-beats");
  assert.equal((await otherProject.json()).total, 0);

  // O filtro é insensível a maiúsculas/minúsculas.
  const upper = await searchNotes(instance, "?q=plano&author=FASHIONBAT");
  assert.equal((await upper.json()).total, 1);
});

test("memory search rejects an invalid author", async () => {
  const storage = durableStorageHarness();
  const instance = new NashMemory({ storage }, {});
  await postNoteWithAuthor(instance, "nash-duo", "Nota presente para garantir que o 400 não é falta de dados", "fashionbat");

  const bogus = await searchNotes(instance, "?q=nota&author=duo");
  assert.equal(bogus.status, 400);
  const blank = await searchNotes(instance, "?q=nota&author=%20%20");
  assert.equal(blank.status, 400);
  const empty = await searchNotes(instance, "?q=nota&author=");
  assert.equal(empty.status, 400);
});

test("memory search author filter works end to end through the Worker", async () => {
  const binding = memoryBinding();
  const memoryEnv = { ...env, NASH_MEMORY: binding };
  const cookie = await login();
  const headers = { origin: "https://nash.example", cookie, "content-type": "application/json" };

  const hers = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-duo", content: "Referência de estilo gótico", author: "fashionbat" }),
  }), memoryEnv);
  assert.equal(hers.status, 200);
  const his = await worker.fetch(req("/api/memory/notes", {
    method: "POST", headers,
    body: JSON.stringify({ project: "nash-duo", content: "Referência de roteiro trap", author: "nash" }),
  }), memoryEnv);
  assert.equal(his.status, 200);

  const filtered = await worker.fetch(req("/api/memory/search?q=refer%C3%AAncia&author=fashionbat", { headers: { cookie } }), memoryEnv);
  assert.equal(filtered.status, 200);
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.total, 1);
  assert.equal(filteredBody.author, "fashionbat");
  assert.equal(filteredBody.notes[0].author, "fashionbat");
  assert.match(filteredBody.notes[0].content, /gótico/);

  const unfiltered = await worker.fetch(req("/api/memory/search?q=refer%C3%AAncia", { headers: { cookie } }), memoryEnv);
  assert.equal((await unfiltered.json()).total, 2);

  const bogus = await worker.fetch(req("/api/memory/search?q=refer%C3%AAncia&author=duo", { headers: { cookie } }), memoryEnv);
  assert.equal(bogus.status, 400);
});
