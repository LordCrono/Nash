import test from "node:test";
import assert from "node:assert/strict";
import {
  MISSION_ALLOWLIST,
  READ_ONLY_MISSION_TOOLS,
  MUTATING_MISSION_TOOLS,
  CONFIRMATION_REQUIRED_TOOLS,
  COMMAND_SOURCE,
  classifyMissionStep,
  buildMissionSteps,
  safeEqualStrings,
  verifyCommandToken,
  containsLikelySecret,
  validateCommandRequest,
  truncateForAudit,
  buildCommandRecord,
  publicCommandView,
  parseCommandId,
  submitCommand,
  getCommandStatus,
  cancelCommand,
} from "../src/command-channel.js";

const TOKEN = "vesper-command-token-com-32-chars-0123456789";
const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

function memoryStore() {
  const records = new Map();
  return {
    records,
    async findByIdempotencyKey(key) {
      for (const record of records.values()) {
        if (record.toolId === "command.channel" && record.input?.idempotencyKey === key) return record;
      }
      return null;
    },
    async findByCommandId(id) {
      return records.get(id) || null;
    },
    async save(record) {
      records.set(record.runId, record);
      return true;
    },
  };
}

function fakeDispatch(result = { status: "completed", output: { completed: true, steps: [] } }) {
  const calls = [];
  const dispatch = async args => {
    calls.push(args);
    return typeof result === "function" ? result(args) : result;
  };
  dispatch.calls = calls;
  return dispatch;
}

const allowLimiter = { async limit() { return { success: true }; } };
const denyLimiter = { async limit() { return { success: false }; } };
const brokenLimiter = { async limit() { throw new Error("limiter down"); } };

const baseBody = (overrides = {}) => ({
  source: "vesper",
  task: "Auditar o repositório e resumir os achados.",
  idempotencyKey: "cmd-teste-0001",
  ...overrides,
});

// ---------------------------------------------------------------------------
// Token / comparação
// ---------------------------------------------------------------------------

test("verifyCommandToken aceita Bearer correto e rejeita os demais sem vazar o token", () => {
  assert.equal(verifyCommandToken("Bearer " + TOKEN, TOKEN).ok, true);
  assert.equal(verifyCommandToken("Bearer token-errado-de-32-chars-xxxxxx", TOKEN).status, 401);
  assert.equal(verifyCommandToken(undefined, TOKEN).status, 401);
  assert.equal(verifyCommandToken("Token " + TOKEN, TOKEN).status, 401);
  assert.equal(verifyCommandToken("Bearer " + TOKEN, TOKEN).ok, true);
  const wrong = verifyCommandToken("Bearer errado", TOKEN);
  assert.equal(JSON.stringify(wrong).includes(TOKEN), false);
});

test("verifyCommandToken retorna 503 quando o token ainda não foi configurado", () => {
  assert.equal(verifyCommandToken("Bearer " + TOKEN, undefined).status, 503);
  assert.equal(verifyCommandToken("Bearer " + TOKEN, "").status, 503);
  assert.equal(verifyCommandToken("Bearer " + TOKEN, "curto").status, 503);
  assert.equal(verifyCommandToken("Bearer " + TOKEN, "a".repeat(31)).status, 503);
  assert.equal(verifyCommandToken("Bearer " + TOKEN, "a".repeat(32)).ok, false); // token esperado != enviado
});

test("safeEqualStrings compara em tempo constante e rejeita tipos e tamanhos", () => {
  assert.equal(safeEqualStrings("abc", "abc"), true);
  assert.equal(safeEqualStrings("abc", "abd"), false);
  assert.equal(safeEqualStrings("abc", "abcd"), false);
  assert.equal(safeEqualStrings("abc", null), false);
  assert.equal(safeEqualStrings("", ""), true);
});

// ---------------------------------------------------------------------------
// Allowlist (espelho da branch — 23 ferramentas, head ed7c1fd7)
// ---------------------------------------------------------------------------

test("MISSION_ALLOWLIST tem 23 ferramentas e inclui as 4 da allowlist 19→23", () => {
  assert.equal(MISSION_ALLOWLIST.length, 23);
  for (const tool of ["comfyui.generate", "video.submit", "image.generate", "audio.synthesize"]) {
    assert.ok(MISSION_ALLOWLIST.includes(tool), tool + " deveria estar na allowlist");
  }
});

test("MISSION_ALLOWLIST NÃO inclui ferramentas destrutivas ou fora de missão", () => {
  for (const tool of ["library.delete", "library.upload", "mission.resume", "mission.run", "tasks.manage", "voice.realtime"]) {
    assert.equal(MISSION_ALLOWLIST.includes(tool), false, tool + " não pode estar na allowlist de missão");
  }
  assert.equal(new Set(MISSION_ALLOWLIST).size, 23, "allowlist sem duplicatas");
});

test("classifyMissionStep separa leitura, mutação, confirmação e proibido", () => {
  assert.equal(classifyMissionStep("delta.audit"), "read_only");
  assert.equal(classifyMissionStep("network.fetch"), "read_only");
  assert.equal(classifyMissionStep("library.writetext"), "mutating");
  assert.equal(classifyMissionStep("code.sandbox"), "mutating");
  assert.equal(classifyMissionStep("comfyui.generate"), "confirmation");
  assert.equal(classifyMissionStep("video.submit"), "confirmation");
  assert.equal(classifyMissionStep("audio.synthesize"), "confirmation");
  assert.equal(classifyMissionStep("image.generate"), "confirmation");
  assert.equal(classifyMissionStep("library.delete"), "forbidden");
  assert.equal(classifyMissionStep("tasks.manage"), "forbidden");
});

test("READ_ONLY + MUTATING cobrem a allowlist sem sobreposição", () => {
  const union = new Set([...READ_ONLY_MISSION_TOOLS, ...MUTATING_MISSION_TOOLS]);
  assert.equal(union.size, 23);
  assert.equal([...READ_ONLY_MISSION_TOOLS].filter(t => MUTATING_MISSION_TOOLS.includes(t)).length, 0);
  assert.equal(Object.keys(CONFIRMATION_REQUIRED_TOOLS).length, 4);
});

// ---------------------------------------------------------------------------
// buildMissionSteps
// ---------------------------------------------------------------------------

test("sem steps, o comando vira uma única etapa core.plan (o Nash planeja, a Vesper revisa)", () => {
  const steps = buildMissionSteps("Resumir o estado do projeto.", undefined);
  assert.deepEqual(steps, [{ toolId: "core.plan", input: { command: "Resumir o estado do projeto." } }]);
});

test("com steps explícitos, as etapas passam intactas e copiadas", () => {
  const input = [{ toolId: "delta.audit", input: { focus: "segurança" } }];
  const steps = buildMissionSteps("Auditar.", input);
  assert.deepEqual(steps, input);
  assert.notEqual(steps[0].input, input[0].input);
});

// ---------------------------------------------------------------------------
// Validação do comando
// ---------------------------------------------------------------------------

test("validateCommandRequest aceita comando mínimo (só task) e só leitura", () => {
  const out = validateCommandRequest(baseBody());
  assert.equal(out.valid, true);
  assert.equal(out.command.source, "vesper");
  assert.equal(out.command.approveExecution, false);
  assert.equal(out.command.steps, undefined);
  const readOnly = validateCommandRequest(baseBody({
    steps: [{ toolId: "delta.audit", input: { focus: "x" } }],
  }));
  assert.equal(readOnly.valid, true);
});

test("validateCommandRequest rejeita source diferente de vesper", () => {
  const out = validateCommandRequest(baseBody({ source: "nash" }));
  assert.equal(out.valid, false);
  assert.equal(out.status, 403);
  assert.equal(out.code, "FORBIDDEN_SOURCE");
});

test("validateCommandRequest rejeita task vazia e task acima de 4000 caracteres", () => {
  assert.equal(validateCommandRequest(baseBody({ task: "   " })).valid, false);
  assert.equal(validateCommandRequest(baseBody({ task: "x".repeat(4001) })).valid, false);
  assert.equal(validateCommandRequest(baseBody({ task: "x".repeat(4000) })).valid, true);
});

test("validateCommandRequest rejeita idempotencyKey inválida e campo desconhecido", () => {
  assert.equal(validateCommandRequest(baseBody({ idempotencyKey: "curta" })).valid, false);
  assert.equal(validateCommandRequest(baseBody({ idempotencyKey: "chave com espaços!" })).valid, false);
  const unknown = validateCommandRequest(baseBody({ token: "x" }));
  assert.equal(unknown.valid, false);
  assert.equal(unknown.code, "INVALID_COMMAND");
});

test("validateCommandRequest rejeita ferramenta fora da allowlist e 9 etapas", () => {
  const forbidden = validateCommandRequest(baseBody({
    steps: [{ toolId: "library.delete", input: { assetId: UUID_1 } }],
  }));
  assert.equal(forbidden.valid, false);
  assert.equal(forbidden.code, "FORBIDDEN_TOOL");
  const nine = validateCommandRequest(baseBody({
    steps: Array.from({ length: 9 }, () => ({ toolId: "delta.audit", input: { focus: "x" } })),
  }));
  assert.equal(nine.valid, false);
  assert.equal(nine.code, "INVALID_STEPS");
});

test("etapa de mutação sem approveExecution é bloqueada com 403", () => {
  const out = validateCommandRequest(baseBody({
    steps: [{ toolId: "library.writetext", input: { name: "a.md", mimeType: "text/markdown", content: "oi" } }],
  }));
  assert.equal(out.valid, false);
  assert.equal(out.status, 403);
  assert.equal(out.code, "APPROVAL_REQUIRED");
  const ok = validateCommandRequest(baseBody({
    approveExecution: true,
    steps: [{ toolId: "library.writetext", input: { name: "a.md", mimeType: "text/markdown", content: "oi" } }],
  }));
  assert.equal(ok.valid, true);
});

test("ferramenta de confirmação sem flag retorna blocked e sem ref humana retorna 400", () => {
  const noFlag = validateCommandRequest(baseBody({
    approveExecution: true,
    steps: [{ toolId: "comfyui.generate", input: { prompt: "um robô" } }],
  }));
  assert.equal(noFlag.valid, false);
  assert.equal(noFlag.code, "CONFIRMATION_REQUIRED");
  assert.equal(noFlag.blocked, true);
  const noRef = validateCommandRequest(baseBody({
    approveExecution: true,
    steps: [{ toolId: "comfyui.generate", input: { prompt: "um robô", confirmed: true } }],
  }));
  assert.equal(noRef.valid, false);
  assert.equal(noRef.code, "HUMAN_APPROVAL_REQUIRED");
  const ok = validateCommandRequest(baseBody({
    approveExecution: true,
    humanApprovalRef: "Havoc aprovou em 2026-12-06",
    steps: [{ toolId: "comfyui.generate", input: { prompt: "um robô", confirmed: true } }],
  }));
  assert.equal(ok.valid, true);
});

test("image.generate exige approvePaidInference=true mais ref humana", () => {
  const noFlag = validateCommandRequest(baseBody({
    approveExecution: true,
    humanApprovalRef: "Havoc aprovou",
    steps: [{ toolId: "image.generate", input: { prompt: "um robô" } }],
  }));
  assert.equal(noFlag.valid, false);
  assert.equal(noFlag.code, "CONFIRMATION_REQUIRED");
  const ok = validateCommandRequest(baseBody({
    approveExecution: true,
    humanApprovalRef: "Havoc aprovou",
    steps: [{ toolId: "image.generate", input: { prompt: "um robô", approvePaidInference: true } }],
  }));
  assert.equal(ok.valid, true);
});

test("comando com credencial aparente é rejeitado antes de executar", () => {
  assert.equal(containsLikelySecret("minha chave sk-abcdefghijklmnopqrst"), true);
  assert.equal(containsLikelySecret("token ghp_abcdefghijklmnopqrstuv"), true);
  assert.equal(containsLikelySecret("Auditar o repositório."), false);
  const out = validateCommandRequest(baseBody({ task: "Use a chave sk-abcdefghijklmnopqrst para logar." }));
  assert.equal(out.valid, false);
  assert.equal(out.code, "CREDENTIAL_IN_COMMAND");
  // redactSecrets injetado (como ./evolver.js na fiação real) também vale.
  const injected = validateCommandRequest(baseBody({ task: "tarefa normal" }), {
    redactSecrets: text => text.replace("normal", "[REDACTED]"),
  });
  assert.equal(injected.valid, false);
  assert.equal(injected.code, "CREDENTIAL_IN_COMMAND");
});

// ---------------------------------------------------------------------------
// Registro e visão pública
// ---------------------------------------------------------------------------

test("truncateForAudit omite blobs e trunca JSON longo sem quebrar o registro", () => {
  // A saída real de image.generate usa a chave "dataUri" (ver tool-runtime).
  const out = truncateForAudit({ dataUri: "data:image/jpeg;base64," + "A".repeat(5000), note: "ok" });
  assert.equal(out.artifactOmitted, true);
  assert.equal(JSON.stringify(out).includes("AAAA"), false);
  assert.equal(out.note, "ok");
  assert.equal(truncateForAudit({ a: 1 }).a, 1);
  const longString = truncateForAudit({ text: "x".repeat(5000) });
  assert.equal(longString.text.length, 1201);
  assert.equal(longString.text.endsWith("…"), true);
  const big = truncateForAudit({ text: "x".repeat(5000) }, 100);
  assert.equal(big.truncated, true);
  assert.equal(typeof big.excerpt, "string");
});

test("buildCommandRecord guarda auditoria sem token e publicCommandView não expõe inputs", () => {
  const record = buildCommandRecord({
    commandId: UUID_1,
    missionRunId: UUID_2,
    command: { task: "Auditar.", idempotencyKey: "k-00000001", approveExecution: false, humanApprovalRef: null, steps: [{ toolId: "delta.audit", input: { focus: "x" } }] },
    status: "completed",
    missionStatus: "completed",
  });
  assert.equal(record.toolId, "command.channel");
  assert.equal(record.runId, UUID_1);
  assert.equal(JSON.stringify(record).includes(TOKEN), false);
  const view = publicCommandView(record);
  assert.deepEqual(view.steps, ["delta.audit"]);
  assert.equal(view.task, "Auditar.");
  assert.equal("input" in view, false);
});

test("parseCommandId aceita UUID e rejeita lixo e traversal", () => {
  assert.equal(parseCommandId("/api/control/command/" + UUID_1), UUID_1);
  assert.equal(parseCommandId("/api/control/command/lixo"), null);
  assert.equal(parseCommandId("/api/control/command/" + UUID_1 + "/cancel"), null);
  assert.equal(parseCommandId("/api/command/" + UUID_1), null);
});

// ---------------------------------------------------------------------------
// submitCommand (núcleo, com store e dispatch falsos)
// ---------------------------------------------------------------------------

test("submitCommand executa missão de planejamento por padrão e persiste inicial + final", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  let counter = 0;
  const ids = [UUID_1, UUID_2, UUID_3];
  const out = await submitCommand({
    body: baseBody(),
    authorization: "Bearer " + TOKEN,
    expectedToken: TOKEN,
    store,
    dispatch,
    rateLimiter: allowLimiter,
    createId: () => ids[counter++],
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.commandId, UUID_1);
  assert.equal(out.body.missionId, UUID_2);
  assert.equal(out.body.status, "completed");
  assert.equal(dispatch.calls.length, 1);
  assert.deepEqual(dispatch.calls[0].steps, [{ toolId: "core.plan", input: { command: baseBody().task } }]);
  assert.equal(dispatch.calls[0].missionRunId, UUID_2);
  assert.equal(store.records.size, 1); // mesmo runId, inicial sobrescrito pelo final
  assert.equal(store.records.get(UUID_1).status, "completed");
});

test("submitCommand repassa steps explícitos e respeita approveExecution", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const out = await submitCommand({
    body: baseBody({
      approveExecution: true,
      steps: [{ toolId: "library.writetext", input: { name: "a.md", mimeType: "text/markdown", content: "oi" } }],
    }),
    authorization: "Bearer " + TOKEN,
    expectedToken: TOKEN,
    store,
    dispatch,
    rateLimiter: allowLimiter,
    createId: () => UUID_1,
  });
  assert.equal(out.status, 200);
  assert.equal(dispatch.calls[0].steps[0].toolId, "library.writetext");
});

test("submitCommand sem token não executa nada (401) e com token curto no env retorna 503", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const denied = await submitCommand({
    body: baseBody(), authorization: undefined, expectedToken: TOKEN, store, dispatch, rateLimiter: allowLimiter,
  });
  assert.equal(denied.status, 401);
  assert.equal(dispatch.calls.length, 0);
  const unconfigured = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: undefined, store, dispatch, rateLimiter: allowLimiter,
  });
  assert.equal(unconfigured.status, 503);
  assert.equal(dispatch.calls.length, 0);
});

test("submitCommand com idempotencyKey repetida faz replay sem reexecutar", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  let counter = 0;
  const ids = [UUID_1, UUID_2, UUID_3, UUID_1, UUID_2];
  const args = {
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN,
    store, dispatch, rateLimiter: allowLimiter, createId: () => ids[counter++],
  };
  const first = await submitCommand(args);
  assert.equal(first.status, 200);
  assert.equal(first.body.replayed, undefined);
  const second = await submitCommand(args);
  assert.equal(second.status, 200);
  assert.equal(second.body.replayed, true);
  assert.equal(second.body.commandId, UUID_1);
  assert.equal(dispatch.calls.length, 1);
});

test("submitCommand com mesma chave e task diferente retorna 409 sem executar", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const common = {
    authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store, dispatch, rateLimiter: allowLimiter, createId: () => UUID_1,
  };
  const first = await submitCommand({ ...common, body: baseBody() });
  assert.equal(first.status, 200);
  const second = await submitCommand({ ...common, body: baseBody({ task: "Outra tarefa completamente diferente." }) });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "IDEMPOTENCY_KEY_REUSED");
  assert.equal(dispatch.calls.length, 1);
});

test("submitCommand com comando ainda running retorna 409 in-flight", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const record = buildCommandRecord({
    commandId: UUID_1, missionRunId: UUID_2,
    command: { task: baseBody().task, idempotencyKey: "cmd-teste-0001", approveExecution: false, humanApprovalRef: null },
    status: "running",
  });
  await store.save(record);
  const out = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store, dispatch, rateLimiter: allowLimiter,
  });
  assert.equal(out.status, 409);
  assert.equal(out.body.code, "COMMAND_IN_FLIGHT");
  assert.equal(dispatch.calls.length, 0);
});

test("submitCommand bloqueia mutação sem aprovação sem chamar o dispatch", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const out = await submitCommand({
    body: baseBody({
      steps: [{ toolId: "library.writetext", input: { name: "a.md", mimeType: "text/markdown", content: "oi" } }],
    }),
    authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store, dispatch, rateLimiter: allowLimiter,
  });
  assert.equal(out.status, 403);
  assert.equal(out.body.code, "APPROVAL_REQUIRED");
  assert.equal(dispatch.calls.length, 0);
  assert.equal(store.records.size, 0);
});

test("submitCommand com dispatch pending devolve pending + missionId sem erro", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch({ status: "pending", output: { completed: false, pending: true, steps: [] } });
  const out = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN,
    store, dispatch, rateLimiter: allowLimiter, createId: () => UUID_1,
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.status, "pending");
  assert.equal(out.body.missionStatus, "pending");
  assert.equal(out.body.missionId, UUID_1); // createId chamado 2x: commandId e missionRunId (mesmo fake)
});

test("submitCommand com dispatch que lança exceção registra failed e retorna 502", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch(async () => { throw new Error("worker caiu"); });
  const out = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN,
    store, dispatch, rateLimiter: allowLimiter, createId: () => UUID_1,
  });
  assert.equal(out.status, 502);
  assert.equal(out.body.status, "failed");
  assert.equal(store.records.get(UUID_1).status, "failed");
});

test("submitCommand com rate limit negado retorna 429 sem executar", async () => {
  const store = memoryStore();
  const dispatch = fakeDispatch();
  const out = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN,
    store, dispatch, rateLimiter: denyLimiter,
  });
  assert.equal(out.status, 429);
  assert.equal(dispatch.calls.length, 0);
  const broken = await submitCommand({
    body: baseBody(), authorization: "Bearer " + TOKEN, expectedToken: TOKEN,
    store, dispatch, rateLimiter: brokenLimiter,
  });
  assert.equal(broken.status, 503);
  assert.equal(dispatch.calls.length, 0);
});

// ---------------------------------------------------------------------------
// getCommandStatus / cancelCommand
// ---------------------------------------------------------------------------

test("getCommandStatus devolve a visão pública e 404 para desconhecido", async () => {
  const store = memoryStore();
  const record = buildCommandRecord({
    commandId: UUID_1, missionRunId: UUID_2,
    command: { task: "Auditar.", idempotencyKey: "k-00000001", approveExecution: false, humanApprovalRef: null },
    status: "completed", missionStatus: "completed",
  });
  await store.save(record);
  const found = await getCommandStatus({ commandId: UUID_1, authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store });
  assert.equal(found.status, 200);
  assert.equal(found.body.commandId, UUID_1);
  const missing = await getCommandStatus({ commandId: UUID_3, authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store });
  assert.equal(missing.status, 404);
  const denied = await getCommandStatus({ commandId: UUID_1, authorization: "Bearer errado", expectedToken: TOKEN, store });
  assert.equal(denied.status, 401);
});

test("cancelCommand cancela pending, recusa terminal e 404 para desconhecido", async () => {
  const store = memoryStore();
  const pending = buildCommandRecord({
    commandId: UUID_1, missionRunId: UUID_2,
    command: { task: "Auditar.", idempotencyKey: "k-00000001", approveExecution: false, humanApprovalRef: null },
    status: "pending", missionStatus: "pending",
  });
  const done = buildCommandRecord({
    commandId: UUID_2, missionRunId: UUID_3,
    command: { task: "Auditar.", idempotencyKey: "k-00000002", approveExecution: false, humanApprovalRef: null },
    status: "completed", missionStatus: "completed",
  });
  await store.save(pending);
  await store.save(done);
  const cancelled = await cancelCommand({ commandId: UUID_1, authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal(store.records.get(UUID_1).status, "cancelled");
  const terminal = await cancelCommand({ commandId: UUID_2, authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store });
  assert.equal(terminal.status, 409);
  const missing = await cancelCommand({ commandId: UUID_3, authorization: "Bearer " + TOKEN, expectedToken: TOKEN, store });
  assert.equal(missing.status, 404);
});
