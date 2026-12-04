import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";

const password = "nash-agent-integration-password";
const secret = "nash-agent-integration-secret-at-least-32-chars";
const request = (path, options = {}) => new Request("https://nash.example" + path, options);

function createMemoryBinding() {
  const data = new Map();
  const listData = (options = {}) => {
    const prefix = typeof options.prefix === "string" ? options.prefix : "";
    const entries = [...data.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b));
    const limit = Number.isSafeInteger(options.limit) && options.limit >= 0 ? options.limit : entries.length;
    return new Map(entries.slice(0, limit).map(([key, value]) => [key, structuredClone(value)]));
  };
  let queue = Promise.resolve();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async delete(key) { data.delete(key); },
      async list(options = {}) { return listData(options); },
      async setAlarm() {},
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
            list: async options => listData(options || {}),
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

async function login(env) {
  const response = await worker.fetch(request("/api/login", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("chat autonomously plans, dispatches a safe tool, reads its result and completes the answer", async () => {
  let calls = 0;
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    AI: {
      async run(model, input) {
        assert.equal(model, "@cf/meta/llama-3.2-3b-instruct");
        calls++;
        if (calls === 1) {
          assert.match(input.messages[0].content, /core\.plan/);
          return { response: JSON.stringify({ action: "tool", toolId: "core.plan", input: { command: "Planeje a verificação do NASH" } }) };
        }
        assert.ok(input.messages.some(item => item.content.includes("RESULTADO DA FERRAMENTA core.plan")));
        return { response: JSON.stringify({ action: "final", answer: "Plano consultado e analisado." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Planeje a verificação do NASH" }] }),
  }), env);

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 2);
  assert.equal(result.reply, "Plano consultado e analisado.");
  assert.equal(result.toolExecutions.length, 1);
  assert.equal(result.toolExecutions[0].toolId, "core.plan");
  assert.equal(result.toolExecutions[0].status, "completed");
  assert.equal(result.toolExecutions[0].result.persistence.saved, true);

  const runsResponse = await worker.fetch(request("/api/tools/runs", { headers: { cookie } }), env);
  assert.equal(runsResponse.status, 200);
  const runs = await runsResponse.json();
  assert.equal(runs.runs.length, 1);
  assert.equal(runs.runs[0].toolId, "core.plan");
  assert.equal(runs.runs[0].status, "completed");
});

test("chat can select and execute the Force Delta inverse-engineering planner", async () => {
  let calls = 0;
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    AI: {
      async run(model) {
        calls++;
        if (calls === 1) return { response: JSON.stringify({
          action: "tool", toolId: "delta.plan",
          input: { mode: "inverse", objective: "Entregar uma IA que execute missões completas" }
        }) };
        return { response: JSON.stringify({ action: "final", answer: "Plano Força Delta estruturado." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Planeje a missão com Força Delta" }] }),
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.reply, "Plano Força Delta estruturado.");
  assert.equal(result.toolExecutions[0].toolId, "delta.plan");
  assert.equal(result.toolExecutions[0].status, "completed");
  assert.equal(result.toolExecutions[0].result.output.mode, "inverse");
  assert.equal(result.toolExecutions[0].result.output.executionStarted, false);
});

test("chat executes a bounded multi-tool mission and persists step checkpoints", async () => {
  let calls = 0;
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    AI: {
      async run(model, input) {
        calls++;
        if (calls === 1) return { response: JSON.stringify({
          action: "tool",
          toolId: "mission.run",
          input: { steps: [
            { toolId: "delta.plan", input: { mode: "inverse", objective: "Entregar uma missão completa no NASH" } },
            { toolId: "core.plan", input: { command: "Validar a missão do NASH" } },
          ] },
        }) };
        assert.ok(input.messages.some(item => item.content.includes("RESULTADO DA FERRAMENTA mission.run")));
        return { response: JSON.stringify({ action: "final", answer: "Missão executada e checkpoints registrados." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Execute uma missão de planejamento e validação" }] }),
  }), env);

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 2);
  assert.equal(result.reply, "Missão executada e checkpoints registrados.");
  assert.equal(result.toolExecutions[0].toolId, "mission.run");
  assert.equal(result.toolExecutions[0].status, "completed");
  assert.equal(result.toolExecutions[0].result.output.steps.length, 2);
  assert.equal(result.toolExecutions[0].result.checkpointCount, 4);
  assert.equal(result.toolExecutions[0].result.latestCheckpoint.sequence, 4);

  const runsResponse = await worker.fetch(request("/api/tools/runs", { headers: { cookie } }), env);
  const runs = await runsResponse.json();
  assert.equal(runs.runs.length, 1);
  assert.equal(runs.runs[0].toolId, "mission.run");
  assert.equal(runs.runs[0].status, "completed");
  assert.equal(runs.runs[0].checkpoints.length, 4);
  assert.deepEqual(runs.runs[0].checkpoints.map(item => item.sequence), [1, 2, 3, 4]);
});

test("chat resumes a failed mission from the first unfinished step", async t => {
  let aiCalls = 0;
  let networkCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    networkCalls++;
    if (networkCalls === 1) return new Response("temporary failure", { status: 503, headers: { "content-type": "text/plain" } });
    return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } });
  });
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    NASH_NETWORK_ALLOWED_HOSTS: "api.github.com",
    AI: {
      async run(model, input) {
        aiCalls++;
        if (aiCalls === 1) return { response: JSON.stringify({
          action: "tool",
          toolId: "mission.run",
          input: { steps: [
            { toolId: "core.plan", input: { command: "Planejar uma coleta autorizada" } },
            { toolId: "network.fetch", input: { url: "https://api.github.com/repos/example/mission-resume" } },
          ] },
        }) };
        if (aiCalls === 2) {
          const toolResult = input.messages.at(-1).content;
          assert.match(toolResult, /"status":"failed"/);
          const runId = toolResult.match(/"runId":"([0-9a-f-]{36})"/)?.[1];
          assert.ok(runId);
          return { response: JSON.stringify({ action: "tool", toolId: "mission.resume", input: { runId } }) };
        }
        assert.ok(input.messages.at(-1).content.includes("RESULTADO DA FERRAMENTA mission.resume"));
        return { response: JSON.stringify({ action: "final", answer: "A missão foi retomada e concluída." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Execute e recupere a missão se a rede falhar" }] }),
  }), env);

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(aiCalls, 3);
  assert.equal(networkCalls, 2);
  assert.equal(result.reply, "A missão foi retomada e concluída.");
  assert.equal(result.toolExecutions.length, 2);
  assert.equal(result.toolExecutions[0].status, "failed");
  assert.equal(result.toolExecutions[1].toolId, "mission.resume");
  assert.equal(result.toolExecutions[1].status, "completed");
  assert.equal(result.toolExecutions[1].result.output.resumedFromStep, 1);

  const runsResponse = await worker.fetch(request("/api/tools/runs", { headers: { cookie } }), env);
  const runs = await runsResponse.json();
  const original = runs.runs.find(item => item.toolId === "mission.run");
  const resumed = runs.runs.find(item => item.toolId === "mission.resume");
  assert.equal(original.status, "failed");
  assert.equal(original.checkpoints.filter(item => item.stage === "step_finished")[0].status, "completed");
  assert.equal(original.checkpoints.filter(item => item.stage === "step_finished")[1].status, "failed");
  assert.equal(resumed.status, "completed");
  assert.equal(resumed.checkpoints[0].stepIndex, 1);
});

test("SWARM coordinator preserves structured tool decisions and executes a safe tool", async () => {
  let calls = 0;
  const toolDecision = JSON.stringify({ action: "tool", toolId: "core.plan", input: { command: "Planejar uma missão via SWARM" } });
  const finalDecision = JSON.stringify({ action: "final", answer: "O SWARM executou o planejamento." });
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    AI: {
      async run(model, input) {
        calls++;
        assert.equal(model, "@cf/meta/llama-3.2-3b-instruct");
        return { response: calls <= 2 ? toolDecision : finalDecision };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({
      provider: "swarm",
      agents: ["cloudflare"],
      messages: [{ role: "user", content: "Planeje uma missão usando o conselho SWARM" }],
    }),
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 4);
  assert.equal(result.provider, "swarm");
  assert.equal(result.reply, "O SWARM executou o planejamento.");
  assert.equal(result.toolExecutions[0].toolId, "core.plan");
  assert.equal(result.toolExecutions[0].status, "completed");
  assert.equal(result.agents.length, 2);
});

test("chat can enqueue and cancel a durable background task", async () => {
  let calls = 0;
  let jobId = null;
  let retryJobId = null;
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    AI: {
      async run(model, input) {
        calls++;
        if (calls === 1) return { response: JSON.stringify({
          action: "tool", toolId: "tasks.manage",
          input: { action: "create", title: "Auditoria NASH", task: "Auditar os módulos pendentes e registrar evidências." },
        }) };
        if (calls === 2) return { response: JSON.stringify({ action: "final", answer: "Tarefa adicionada à fila persistente." }) };
        if (calls === 3) return { response: JSON.stringify({
          action: "tool", toolId: "tasks.manage", input: { action: "cancel", id: jobId },
        }) };
        if (calls === 5) return { response: JSON.stringify({
          action: "tool", toolId: "tasks.manage", input: { action: "retry", id: retryJobId },
        }) };
        return { response: JSON.stringify({ action: "final", answer: calls === 4 ? "Tarefa cancelada conforme solicitado." : "Tarefa retomada." }) };
      },
    },
  };
  const cookie = await login(env);
  const first = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Coloque a auditoria longa do NASH em segundo plano" }] }),
  }), env);
  assert.equal(first.status, 200);
  const created = await first.json();
  assert.equal(created.toolExecutions[0].toolId, "tasks.manage");
  assert.equal(created.toolExecutions[0].result.output.queued, true);
  jobId = created.toolExecutions[0].result.output.job.id;

  const second = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Cancele essa tarefa da fila" }] }),
  }), env);
  assert.equal(second.status, 200);
  const cancelled = await second.json();
  assert.equal(cancelled.toolExecutions[0].toolId, "tasks.manage");
  assert.equal(cancelled.toolExecutions[0].result.output.job.status, "cancelled");
  assert.equal(calls, 4);

  const queueResponse = await worker.fetch(request("/api/jobs", { headers: { cookie } }), env);
  const queue = await queueResponse.json();
  assert.equal(queue.jobs.length, 1);
  assert.equal(queue.jobs[0].id, jobId);
  assert.equal(queue.jobs[0].status, "cancelled");

  const memoryStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
  let durableQueue = await (await memoryStub.fetch("https://nash-memory.internal/jobs")).json();
  const createdAgain = await memoryStub.fetch("https://nash-memory.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: durableQueue.version, task: { title: "Tarefa para retry", input: "Executar novamente após falha transitória." } }),
  });
  durableQueue = await createdAgain.json();
  retryJobId = durableQueue.jobs.at(-1).id;
  let transition = await memoryStub.fetch("https://nash-memory.internal/jobs", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: durableQueue.version, id: retryJobId, status: "running" }),
  });
  durableQueue = await transition.json();
  transition = await memoryStub.fetch("https://nash-memory.internal/jobs", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: durableQueue.version, id: retryJobId, status: "failed" }),
  });
  durableQueue = await transition.json();

  const third = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Retome a tarefa que falhou" }] }),
  }), env);
  assert.equal(third.status, 200);
  const retried = await third.json();
  assert.equal(retried.toolExecutions[0].toolId, "tasks.manage");
  assert.equal(retried.toolExecutions[0].result.output.job.status, "retrying");

  const finalQueue = await worker.fetch(request("/api/jobs", { headers: { cookie } }), env);
  const finalJobs = await finalQueue.json();
  const retryJob = finalJobs.jobs.find(item => item.id === retryJobId);
  assert.equal(retryJob.status, "retrying");
  assert.equal(retryJob.attempts, 1);
  assert.equal(calls, 6);
});

test("chat can search the connected personal library through a read-only tool", async () => {
  let calls = 0;
  const assetId = "00000000-0000-4000-8000-000000000099";
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    NASH_R2: {
      async put() {},
      async get() { return null; },
      async delete() {},
      async list() {
        return { objects: [{
          key: "nash-assets/" + assetId,
          customMetadata: { name: "smoky-beat.wav" },
          httpMetadata: { contentType: "audio/wav" },
          size: 2048,
          uploaded: new Date("2026-11-05T12:00:00.000Z"),
        }], truncated: false };
      },
    },
    AI: {
      async run() {
        calls++;
        if (calls === 1) return { response: JSON.stringify({ action: "tool", toolId: "library.list", input: {} }) };
        return { response: JSON.stringify({ action: "final", answer: "Encontrei um arquivo na sua biblioteca." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Liste os arquivos da minha biblioteca" }] }),
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 2);
  assert.equal(result.toolExecutions[0].toolId, "library.list");
  assert.equal(result.toolExecutions[0].status, "completed");
  assert.equal(result.toolExecutions[0].result.output.assets[0].name, "smoky-beat.wav");
  assert.equal(result.toolExecutions[0].result.output.assets[0].id, assetId);
});

test("chat can create a Markdown document in R2 and read it back through tools", async () => {
  let calls = 0;
  let assetId = null;
  let savedContent = null;
  const objects = new Map();
  const env = {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: secret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    NASH_MEMORY: createMemoryBinding(),
    NASH_R2: {
      async put(key, bytes, options) { objects.set(key, { bytes: new Uint8Array(bytes), httpMetadata: options.httpMetadata, customMetadata: options.customMetadata }); },
      async get(key) {
        const item = objects.get(key);
        return item ? { body: new Response(item.bytes).body, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata } : null;
      },
      async list() { return { objects: [] }; },
      async delete(key) { objects.delete(key); },
    },
    AI: {
      async run(model, input) {
        calls++;
        if (calls === 1) return { response: JSON.stringify({
          action: "tool", toolId: "library.writetext",
          input: { name: "plano-smoky.md", mimeType: "text/markdown", content: "# Plano\n\n1. Orquestrador\n2. Memória persistente" },
        }) };
        if (calls === 2) {
          const toolResult = input.messages.at(-1).content;
          assetId = toolResult.match(/"id":"([0-9a-f-]{36})"/)?.[1];
          assert.ok(assetId, toolResult.slice(0, 1400));
          return { response: JSON.stringify({ action: "tool", toolId: "library.readtext", input: { assetId } }) };
        }
        if (calls === 3) {
          const toolResult = input.messages.at(-1).content;
          assert.match(toolResult, /# Plano/);
          savedContent = toolResult;
          return { response: JSON.stringify({ action: "tool", toolId: "library.converttext", input: { assetId, targetMimeType: "text/plain" } }) };
        }
        const toolResult = input.messages.at(-1).content;
        assert.match(toolResult, /text\/markdown -> text\/plain/);
        return { response: JSON.stringify({ action: "final", answer: "Documento criado, lido e convertido sem sobrescrever o original." }) };
      },
    },
  };
  const cookie = await login(env);
  const response = await worker.fetch(request("/api/chat", {
    method: "POST",
    headers: { origin: "https://nash.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Crie e salve um documento Markdown com o plano do NASH e confira o conteúdo" }] }),
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 4);
  assert.equal(result.reply, "Documento criado, lido e convertido sem sobrescrever o original.");
  assert.deepEqual(result.toolExecutions.map(item => item.toolId), ["library.writetext", "library.readtext", "library.converttext"]);
  assert.ok(savedContent.includes("Orquestrador"));
  assert.equal(objects.size, 2);
});
