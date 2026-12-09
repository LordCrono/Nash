/* F4 rewire — testes de equivalência (TDD).
 *
 * Estes testes passam ANTES da reescrita (contra as funções cruas) e
 * DEPOIS (contra o container), provando que nenhum call site mudou de
 * comportamento. Comparações de envelope ignoram `generatedAt` /
 * `timestamps` (carimbos de tempo, não comportamento) e usam `createId`
 * fixo para que `runId` seja idêntico nos dois lados.
 *
 * Armadilha documentada (plano §5.3): o gate de B2/B4 aceita
 * `availability !== "blocked"` (inclui "configured_unverified");
 * `toolRegistry.isAvailable()` só aceita "available" — NUNCA usar
 * `isAvailable()` no gate (E11 fixa isso).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { buildToolRegistry } from "../../src/tool-registry.js";
import { buildComputePlan, probeComputePlan } from "../../src/compute.js";
import { dispatchTool } from "../../src/tool-runtime.js";
import { buildNashPlan } from "../../src/core.js";
import { getBackgroundToolAllowlist, BACKGROUND_PERMISSION_IDS } from "../../src/background-permissions.js";
import { createCoreContainer } from "../../src/core/index.js";
import { getCoreContainer } from "../../src/index.js";

const TOOL_REGISTRY_RULE =
  "A ferramenta só está disponível quando a rota e o executor correspondente existem; configured_unverified exige teste real antes de ser considerada operacional.";

function createBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) {
      objects.set(key, { bytes: new Uint8Array(bytes), httpMetadata: options.httpMetadata, customMetadata: options.customMetadata });
    },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return { body: new Response(item.bytes).body, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata };
    },
    async list({ prefix }) {
      return { objects: [...objects.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({
        key, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata,
      })) };
    },
    async delete(key) { objects.delete(key); },
  };
}

const ENVS = {
  empty: {},
  aiR2: { AI: { run: async () => ({}) }, NASH_R2: createBucket() },
  comfy: {
    COMFYUI_BASE_URL: "https://comfy.example.test/",
    COMFYUI_API_TOKEN: "0123456789abcdef",
    COMFYUI_CHECKPOINT: "sd15-lcm.safetensors",
  },
};

function withoutGeneratedAt(plan) {
  const { generatedAt, ...rest } = plan;
  assert.equal(typeof generatedAt, "string");
  return rest;
}

function withoutTimestamps(result) {
  const { timestamps, ...rest } = result;
  assert.equal(typeof timestamps?.startedAt, "string");
  assert.equal(typeof timestamps?.completedAt, "string");
  return rest;
}

test("E1: toolRegistry.list() ≡ buildToolRegistry(env).tools (ordem e campos)", () => {
  for (const [name, env] of Object.entries(ENVS)) {
    const container = createCoreContainer({ env });
    assert.deepEqual(container.toolRegistry.list(), buildToolRegistry(env).tools, `env ${name}`);
  }
});

test("E2: toolRegistry.counts() ≡ buildToolRegistry(env).counts", () => {
  for (const [name, env] of Object.entries(ENVS)) {
    const container = createCoreContainer({ env });
    assert.deepEqual(container.toolRegistry.counts(), buildToolRegistry(env).counts, `env ${name}`);
  }
});

test("E3: envelope /api/tools reconstruído ≡ buildToolRegistry(env) (incl. rule)", () => {
  for (const [name, env] of Object.entries(ENVS)) {
    const container = createCoreContainer({ env });
    const rebuilt = {
      version: 1,
      contract: "nash-tool-registry",
      tools: container.toolRegistry.list(),
      counts: container.toolRegistry.counts(),
      rule: TOOL_REGISTRY_RULE,
    };
    assert.deepEqual(rebuilt, buildToolRegistry(env), `env ${name}`);
  }
});

test("E4: resourceManager.probe() ≡ probeComputePlan(env)", async () => {
  // Sem endpoints: nenhum fetch, plano planning_only.
  const container = createCoreContainer({ env: ENVS.empty });
  const viaContainer = await container.resourceManager.probe();
  const viaRaw = await probeComputePlan(ENVS.empty);
  assert.deepEqual(withoutGeneratedAt(viaContainer), withoutGeneratedAt(viaRaw));

  // Com ComfyUI: health check stubado — o probe do container usa o mesmo
  // env e o mesmo código de probe que a função crua.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ system: { os: "test" } }), { status: 200 });
  try {
    const comfyContainer = createCoreContainer({ env: ENVS.comfy });
    const probed = await comfyContainer.resourceManager.probe();
    const raw = await probeComputePlan(ENVS.comfy);
    assert.deepEqual(withoutGeneratedAt(probed), withoutGeneratedAt(raw));
    const comfyExecutor = probed.executors.find(item => item.id === "comfyui");
    assert.equal(comfyExecutor.canExecuteNow, true);
    assert.equal(probed.mode, "dispatch_enabled");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("E5: resourceManager.plan() ≡ buildComputePlan(env)", () => {
  for (const [name, env] of Object.entries(ENVS)) {
    const container = createCoreContainer({ env });
    assert.deepEqual(withoutGeneratedAt(container.resourceManager.plan()), withoutGeneratedAt(buildComputePlan(env)), `env ${name}`);
  }
});

test("E6: permissionManager.allowlist(p) ≡ getBackgroundToolAllowlist(p)", () => {
  const container = createCoreContainer({ env: {} });
  const cases = [
    [],
    ...BACKGROUND_PERMISSION_IDS.map(permission => [permission]),
    [...BACKGROUND_PERMISSION_IDS],
  ];
  for (const permissions of cases) {
    assert.deepEqual(
      [...container.permissionManager.allowlist(permissions)].sort(),
      [...getBackgroundToolAllowlist(permissions)].sort(),
      JSON.stringify(permissions),
    );
  }
  assert.throws(
    () => container.permissionManager.allowlist(["not-a-permission"]),
    /NASH_BACKGROUND_BLOCKED_AUTHORIZATION/,
  );
  assert.throws(
    () => getBackgroundToolAllowlist(["not-a-permission"]),
    /NASH_BACKGROUND_BLOCKED_AUTHORIZATION/,
  );
});

test("E7: permissionManager.isToolAllowed ≡ .has() da allowlist", () => {
  const container = createCoreContainer({ env: {} });
  const cases = [
    { toolId: "core.plan", permissions: [] },
    { toolId: "delta.audit", permissions: [] },
    { toolId: "delta.audit", permissions: ["repository.read"] },
    { toolId: "network.fetch", permissions: ["network.read"] },
    { toolId: "network.fetch", permissions: [] },
    { toolId: "library.readtext", permissions: ["library.read"] },
    { toolId: "google.drive.search", permissions: ["google.drive.read"] },
    { toolId: "google.drive.search", permissions: ["google.gmail.read"] },
    { toolId: "comfyui.status", permissions: ["media.status"] },
    { toolId: "video.status", permissions: ["media.status"] },
    { toolId: "code.sandbox", permissions: [] },
    { toolId: "unknown.tool", permissions: [...BACKGROUND_PERMISSION_IDS] },
  ];
  for (const { toolId, permissions } of cases) {
    assert.equal(
      container.permissionManager.isToolAllowed(toolId, permissions),
      getBackgroundToolAllowlist(permissions).has(toolId),
      `${toolId} com ${JSON.stringify(permissions)}`,
    );
  }
});

test("E8: executionRuntime.execute(core.plan) ≡ dispatchTool (envelope, runId, output)", async () => {
  const request = { toolId: "core.plan", input: { command: "planejar uma tarefa" } };
  const fixedId = "12345678-1234-1234-1234-123456789012";
  const raw = await dispatchTool(request, {
    env: {},
    buildNashPlan,
    probeComputePlan: async () => ({}),
    createId: () => fixedId,
  });
  const container = createCoreContainer({ env: {} });
  const viaContainer = await container.executionRuntime.execute(request, {
    env: {},
    buildNashPlan,
    probeComputePlan: async () => ({}),
    createId: () => fixedId,
  });
  assert.deepEqual(withoutTimestamps(viaContainer), withoutTimestamps(raw));
  assert.equal(viaContainer.runId, fixedId);
  assert.equal(viaContainer.status, "completed");
});

test("E9: execute(compute.inspect) com probeComputePlan stubado ≡ dispatchTool com o mesmo stub", async () => {
  const stubPlan = { executors: [{ id: "comfyui", canExecuteNow: true }] };
  const request = { toolId: "compute.inspect", input: {} };
  const fixedId = "12345678-1234-1234-1234-123456789013";
  const raw = await dispatchTool(request, {
    env: {},
    buildNashPlan,
    probeComputePlan: async () => stubPlan,
    createId: () => fixedId,
  });
  const container = createCoreContainer({ env: {} });
  const viaContainer = await container.executionRuntime.execute(request, {
    env: {},
    probeComputePlan: async () => stubPlan,
    createId: () => fixedId,
  });
  assert.deepEqual(withoutTimestamps(viaContainer), withoutTimestamps(raw));
  assert.deepEqual(viaContainer.output, stubPlan);
});

test("E10: execute(library.writetext) com R2 falso ≡ dispatchTool (caso do pipeline D4)", async () => {
  const request = { toolId: "library.writetext", input: { name: "nash-f4-test.txt", mimeType: "text/plain", content: "hello f4" } };
  const fixedId = "12345678-1234-1234-1234-123456789014";
  const raw = await dispatchTool(request, {
    env: { NASH_R2: createBucket() },
    buildNashPlan,
    probeComputePlan: async () => ({}),
    createId: () => fixedId,
  });
  const container = createCoreContainer({ env: { NASH_R2: createBucket() } });
  const viaContainer = await container.executionRuntime.execute(request, {
    env: { NASH_R2: createBucket() },
    createId: () => fixedId,
  });
  assert.equal(raw.status, "completed");
  assert.equal(viaContainer.status, "completed");
  // output.id é um UUID gerado por escrita (putTextAsset) — duas escritas
  // independentes têm ids diferentes por desenho; o que a equivalência
  // prova é o mesmo formato (UUID), nome, tamanho e envelope.
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert.match(viaContainer.output.id, uuid);
  assert.match(raw.output.id, uuid);
  assert.equal(viaContainer.output.name, raw.output.name);
  assert.equal(viaContainer.output.size, raw.output.size);
  const stripId = result => {
    const { timestamps, output, ...rest } = result;
    assert.equal(typeof timestamps?.startedAt, "string");
    assert.equal(typeof output.createdAt, "string");
    return { ...rest, output: { ...output, id: "<uuid>", createdAt: "<ts>" } };
  };
  assert.deepEqual(stripId(viaContainer), stripId(raw));
});

test("E11: gate B2 — get(id) + predicado atual; isAvailable() NÃO é o gate", () => {
  // Sem AI/ComfyUI: image.generate está "blocked" → gate bloqueia.
  const blocked = createCoreContainer({ env: {} }).toolRegistry.get("image.generate");
  assert.equal(blocked.availability, "blocked");
  assert.equal(blocked.dispatch, "connected");
  assert.equal(!(blocked.dispatch !== "connected" || blocked.availability === "blocked"), false);

  // Com AI: "configured_unverified" → o gate atual PASSA (availability !==
  // "blocked"), mas isAvailable() retorna false — trocar o predicado por
  // isAvailable() bloquearia a geração (plano §5.3).
  const registry = createCoreContainer({ env: ENVS.aiR2 }).toolRegistry;
  const tool = registry.get("image.generate");
  assert.equal(tool.availability, "configured_unverified");
  assert.equal(tool.dispatch !== "connected" || tool.availability === "blocked", false);
  assert.equal(registry.isAvailable("image.generate"), false);

  // Ferramenta inexistente: get retorna null → gate bloqueia (mesmo que find).
  assert.equal(registry.get("no.such.tool"), null);
});

test("E13: execute(mission.run) via commandDispatch ≡ dispatchTool (checkpoints acumulados, mesmo runId)", async () => {
  // O call site do canal de comando (src/index.js, commandDispatch)
  // pousou DEPOIS do rewire F4, então nunca fez parte dos 13/13. A
  // migração F7 troca dispatchTool por core.executionRuntime.execute
  // com os MESMOS argumentos (env, createId fixo = missionRunId,
  // onCheckpoint acumulando em memória) e fallback fail-open para
  // dispatchTool (mesmo padrão dos sites D1/D2).
  //
  // Parte A — equivalência determinística, com os mesmos stubs do teste
  // de mission.run em tests/multimodal-tools.test.js ("persists a
  // checkpoint…"): a missão completa e os envelopes são idênticos.
  // Parte B — equivalência com as dependências REAIS, na forma exata da
  // migração: o lado direto passa buildNashPlan/probeComputePlan (como
  // commandDispatch fazia) e o lado do container NÃO passa nada (o
  // container embute as mesmas funções reais, src/core/index.js:57-58).
  // Os envelopes são comparados após remover carimbos de tempo
  // (generatedAt/timestamps), que não são comportamento.
  const steps = [
    { toolId: "core.plan", input: { command: "planejar um clipe" } },
    { toolId: "compute.inspect", input: {} },
  ];
  const fixedId = "12345678-1234-1234-1234-123456789015";
  const stripVolatile = value => {
    if (Array.isArray(value)) return value.map(stripVolatile);
    if (!value || typeof value !== "object") return value;
    const next = {};
    for (const [key, item] of Object.entries(value)) {
      if (["generatedAt", "timestamps", "startedAt", "completedAt", "savedAt"].includes(key)) continue;
      next[key] = stripVolatile(item);
    }
    return next;
  };
  const shape = list => list.map(item => ({
    stage: item.stage, stepIndex: item.stepIndex, toolId: item.toolId, status: item.status,
  }));

  // Parte A.
  const stubDeps = {
    buildNashPlan: command => ({ intent: "plan", command }),
    probeComputePlan: async () => ({ executors: ["ready"] }),
  };
  const directCheckpoints = [];
  const raw = await dispatchTool(
    { toolId: "mission.run", input: { steps } },
    {
      env: {}, ...stubDeps,
      createId: () => fixedId,
      onCheckpoint: async checkpoint => directCheckpoints.push(checkpoint),
    },
  );
  const containerCheckpoints = [];
  const viaContainer = await createCoreContainer({ env: {} }).executionRuntime.execute(
    { toolId: "mission.run", input: { steps } },
    {
      env: {}, ...stubDeps,
      createId: () => fixedId,
      onCheckpoint: async checkpoint => containerCheckpoints.push(checkpoint),
    },
  );
  assert.deepEqual(stripVolatile(viaContainer), stripVolatile(raw));
  assert.equal(viaContainer.runId, fixedId);
  assert.equal(raw.runId, fixedId);
  assert.equal(viaContainer.status, "completed");
  assert.equal(raw.status, "completed");
  assert.equal(viaContainer.output.completed, true);
  assert.equal(viaContainer.output.steps.length, 2);
  // Checkpoints acumulados em memória, na mesma ordem e com o mesmo
  // conteúdo (estágio, índice, ferramenta, status) nos dois lados.
  assert.equal(containerCheckpoints.length, 4);
  assert.deepEqual(shape(containerCheckpoints), shape(directCheckpoints));
  assert.equal(containerCheckpoints[0].stage, "step_started");
  assert.equal(containerCheckpoints[1].stage, "step_finished");
  assert.equal(containerCheckpoints[3].stepIndex, 1);

  // Parte B — forma exata da migração (sem overrides no container).
  const realDirect = await dispatchTool(
    { toolId: "mission.run", input: { steps } },
    {
      env: {}, buildNashPlan, probeComputePlan,
      createId: () => fixedId,
      onCheckpoint: async () => {},
    },
  );
  const realViaContainer = await createCoreContainer({ env: {} }).executionRuntime.execute(
    { toolId: "mission.run", input: { steps } },
    { env: {}, createId: () => fixedId, onCheckpoint: async () => {} },
  );
  assert.equal(realViaContainer.status, realDirect.status);
  assert.equal(realViaContainer.runId, realDirect.runId);
  assert.deepEqual(stripVolatile(realViaContainer), stripVolatile(realDirect));
});

test("E12: getCoreContainer reconstrói quando a identidade do env muda", () => {
  const envA = {};
  const envB = {};
  const first = getCoreContainer(envA);
  assert.ok(first, "container construído para envA");
  assert.equal(getCoreContainer(envA), first, "mesmo objeto env → mesma instância");
  const second = getCoreContainer(envB);
  assert.ok(second, "container construído para envB");
  assert.notEqual(second, first, "objeto env diferente → instância diferente");
  assert.equal(getCoreContainer(envB), second, "mesmo objeto envB → mesma instância");
  assert.notEqual(getCoreContainer(envA), second, "voltar a envA reconstrói");
});
