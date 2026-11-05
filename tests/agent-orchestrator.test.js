import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAgentDecision, validateAgentToolDecision, runAgentToolLoop,
  AUTONOMOUS_TOOL_ALLOWLIST, MAX_AGENT_TOOL_STEPS
} from "../src/agent-orchestrator.js";
import { createVerifiedWorkRecord } from "../src/work-ledger.js";

test("parses strict final and tool decisions, including fenced JSON", () => {
  assert.deepEqual(parseAgentDecision('{"action":"final","answer":"Pronto"}'), { action: "final", answer: "Pronto" });
  assert.deepEqual(parseAgentDecision('```json\n{"action":"tool","toolId":"compute.inspect","input":{}}\n```'), { action: "tool", toolId: "compute.inspect", input: {} });
  assert.equal(parseAgentDecision("texto livre"), null);
  assert.equal(parseAgentDecision('{"action":"final","answer":""}'), null);
});

test("allows only explicitly safe autonomous tools and validates their contracts", () => {
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("network.fetch"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("code.sandbox"));
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "code.sandbox", input: { code: "return 42;" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "code.sandbox", input: { code: "return 42;", env: true } }).valid, false);
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("delta.plan"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("delta.audit"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("mission.run"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("mission.resume"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("tasks.manage"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.list"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.read"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.writetext"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.edittext"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.readtext"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("library.converttext"));
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.converttext", input: { assetId: "00000000-0000-4000-8000-000000000000", targetMimeType: "application/json" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.writetext", input: { name: "plano.md", mimeType: "text/markdown", content: "# Plano" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.readtext", input: { assetId: "00000000-0000-4000-8000-000000000000" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.edittext", input: { assetId: "00000000-0000-4000-8000-000000000000", content: "Atualizado", expectedEtag: "etag-current" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.edittext", input: { assetId: "00000000-0000-4000-8000-000000000000", content: "Atualizado", expectedEtag: "etag-current", force: true } }).valid, false);
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("google.gmail.search"));
  assert.ok(AUTONOMOUS_TOOL_ALLOWLIST.has("google.drive.search"));
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.list", input: {} }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.read", input: { assetId: "00000000-0000-4000-8000-000000000000" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "google.gmail.search", input: { query: "from:example subject:invoice" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "google.drive.search", input: { query: "budget spreadsheet" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "tasks.manage", input: { action: "create", title: "Auditoria", task: "Auditar os módulos do NASH" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "tasks.manage", input: { action: "list" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "tasks.manage", input: { action: "cancel", id: "00000000-0000-4000-8000-000000000000" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "tasks.manage", input: { action: "create", title: "Auditoria", task: "Auditar", extra: true } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.resume", input: { runId: "00000000-0000-4000-8000-000000000000" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.resume", input: { runId: "not-a-run-id" } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.run", input: { steps: [
    { toolId: "delta.plan", input: { mode: "direct", objective: "Construir o executor" } },
    { toolId: "core.plan", input: { command: "Validar o executor" } }
  ] } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.run", input: { steps: [
    { toolId: "library.delete", input: { assetId: "00000000-0000-4000-8000-000000000000", confirmed: true } }
  ] } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.run", input: { steps: [
    { toolId: "core.plan", input: { command: "1" } },
    { toolId: "core.plan", input: { command: "2" } },
    { toolId: "core.plan", input: { command: "3" } },
    { toolId: "core.plan", input: { command: "4" } }
  ] } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "delta.plan", input: { mode: "inverse", objective: "Planejar o NASH" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "delta.audit", input: { focus: "Auditar o fluxo de ferramentas" } }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "compute.inspect", input: {} }).valid, true);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "library.delete", input: { assetId: "00000000-0000-4000-8000-000000000000", confirmed: true } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "mission.run", input: { steps: [] } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "compute.inspect", input: { unexpected: true } }).valid, false);
  assert.equal(validateAgentToolDecision({ action: "tool", toolId: "network.fetch", input: { url: "https://api.github.com", bypass: true } }).valid, false);
});

test("returns final answer without executing tools", async () => {
  let executions = 0;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Oi" }],
    systemPrompt: "system",
    generate: async () => ({ answer: '{"action":"final","answer":"Olá"}', model: "test" }),
    execute: async () => { executions++; }
  });
  assert.equal(result.answer, "Olá");
  assert.equal(executions, 0);
  assert.equal(result.steps.length, 0);
});

test("executes a valid tool, passes its result back, and then returns final answer", async () => {
  let calls = 0;
  let receivedToolResult = false;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Verifique os executores" }],
    systemPrompt: "system",
    generate: async ({ messages }) => {
      calls++;
      if (calls === 1) return { answer: '{"action":"tool","toolId":"compute.inspect","input":{}}', model: "test" };
      receivedToolResult = messages.some(item => item.content.includes("executor") && item.content.includes("healthy"));
      return { answer: '{"action":"final","answer":"Há um executor saudável."}', model: "test" };
    },
    execute: async () => ({ status: "completed", output: { executor: "healthy" } })
  });
  assert.equal(calls, 2);
  assert.equal(receivedToolResult, true);
  assert.equal(result.answer, "Há um executor saudável.");
  assert.equal(result.steps[0].status, "completed");
});

test("blocks unsafe tools and never exceeds the configured execution limit", async () => {
  let executions = 0;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Faça uma tarefa" }],
    systemPrompt: "system",
    maxSteps: 1,
    generate: async () => ({ answer: '{"action":"tool","toolId":"library.delete","input":{"assetId":"00000000-0000-4000-8000-000000000000","confirmed":true}}' }),
    execute: async () => { executions++; return { status: "completed" }; }
  });
  assert.equal(executions, 0);
  assert.equal(result.steps[0].status, "blocked");
  assert.ok(MAX_AGENT_TOOL_STEPS <= 3);
});

test("bounds large tool results before returning them to the model", async () => {
  let returnedContext = "";
  let calls = 0;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Analise o resultado" }],
    systemPrompt: "system",
    generate: async ({ messages }) => {
      calls++;
      if (calls === 1) return { answer: '{"action":"tool","toolId":"compute.inspect","input":{}}' };
      returnedContext = messages.at(-1).content;
      return { answer: '{"action":"final","answer":"Resultado resumido."}' };
    },
    execute: async () => ({ status: "completed", output: "x".repeat(6000) })
  });
  assert.ok(returnedContext.length < 5500);
  assert.match(returnedContext, /"truncated":true/);
  assert.equal(result.answer, "Resultado resumido.");
});


test("agent loop does not advertise or execute the sandbox when the runtime binding is absent", async () => {
  let executions = 0;
  const prompts = [];
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "code.sandbox", input: { code: "return 1;" } }) },
    { answer: JSON.stringify({ action: "final", answer: "Sandbox indisponível neste ambiente." }) },
  ];
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Calcule um valor com código." }],
    systemPrompt: "NASH",
    generate: async ({ systemPrompt }) => {
      prompts.push(systemPrompt);
      return responses.shift();
    },
    execute: async () => {
      executions += 1;
      return { status: "completed", output: 1 };
    },
    availableTools: new Set(["core.plan"]),
  });
  assert.equal(executions, 0);
  assert.equal(result.steps[0].status, "blocked");
  assert.doesNotMatch(prompts[0], /code\.sandbox/);
});


test("agent loop skips identical work already verified in the same revision", async () => {
  let executions = 0;
  const work = createVerifiedWorkRecord({
    toolId: "delta.audit",
    input: { focus: "Auditar fila persistente" },
    revision: "commit-123",
    evidence: { verified: true, references: [{ type: "test", reference: "run:456", verified: true }] },
  });
  const prompts = [];
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "delta.audit", input: { focus: "Auditar fila persistente" } }) },
    { answer: JSON.stringify({ action: "final", answer: "Essa auditoria já está comprovada; não repeti." }) },
  ];
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Revise a fila persistente." }],
    systemPrompt: "NASH",
    generate: async ({ systemPrompt }) => { prompts.push(systemPrompt); return responses.shift(); },
    execute: async () => { executions++; return { status: "completed" }; },
    workLedger: { revision: "commit-123", records: [work] },
  });
  assert.equal(executions, 0);
  assert.equal(result.steps[0].status, "skipped");
  assert.match(prompts[0], /REGISTRO DE TRABALHOS VERIFICADOS/);
});

test("agent loop reopens previously verified work when the revision changes", async () => {
  let executions = 0;
  const work = createVerifiedWorkRecord({
    toolId: "compute.inspect",
    input: {},
    revision: "commit-old",
    evidence: { verified: true, references: [{ type: "test", reference: "run:old", verified: true }] },
  });
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) },
    { answer: JSON.stringify({ action: "final", answer: "Revalidação executada." }) },
  ];
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Verifique o executor." }],
    systemPrompt: "NASH",
    generate: async () => responses.shift(),
    execute: async () => { executions++; return { status: "completed", output: { healthy: true } }; },
    workLedger: { revision: "commit-new", records: [work] },
  });
  assert.equal(executions, 1);
  assert.equal(result.steps[0].status, "completed");
});


test("agent loop does not execute the same completed tool request twice in one turn", async () => {
  let executions = 0;
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) },
    { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) },
    { answer: JSON.stringify({ action: "final", answer: "Diagnóstico já realizado nesta missão." }) },
  ];
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Diagnostique os executores." }],
    systemPrompt: "NASH",
    generate: async () => responses.shift(),
    execute: async () => { executions++; return { status: "completed", output: { healthy: true } }; },
  });
  assert.equal(executions, 1);
  assert.equal(result.steps[1].status, "skipped");
});


test("agent loop persists only completed work with structured verification evidence", async () => {
  const saved = [];
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) },
    { answer: JSON.stringify({ action: "final", answer: "Diagnóstico concluído com evidência." }) },
  ];
  await runAgentToolLoop({
    messages: [{ role: "user", content: "Inspecione os executores." }],
    systemPrompt: "NASH",
    generate: async () => responses.shift(),
    execute: async () => ({
      status: "completed",
      output: { healthy: true },
      verification: { verified: true, references: [{ type: "test", reference: "run:verified-1", verified: true }] },
    }),
    workLedger: { revision: "deploy-1", records: [], save: async record => saved.push(record) },
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].status, "verified");
  assert.equal(saved[0].revision, "deploy-1");
});

test("agent loop never persists plain completed output as verified work", async () => {
  let saves = 0;
  const responses = [
    { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) },
    { answer: JSON.stringify({ action: "final", answer: "Diagnóstico executado." }) },
  ];
  await runAgentToolLoop({
    messages: [{ role: "user", content: "Inspecione os executores." }],
    systemPrompt: "NASH",
    generate: async () => responses.shift(),
    execute: async () => ({ status: "completed", output: { healthy: true } }),
    workLedger: { revision: "deploy-1", records: [], save: async () => { saves++; } },
  });
  assert.equal(saves, 0);
});
