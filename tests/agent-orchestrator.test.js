import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAgentDecision, validateAgentToolDecision, runAgentToolLoop, getAgentExecutionStatus,
  AUTONOMOUS_TOOL_ALLOWLIST, MAX_AGENT_TOOL_STEPS, MAX_AGENT_TOOL_RESULT_CHARS
} from "../src/agent-orchestrator.js";

test("agent execution is complete only when every tool step completed", () => {
  assert.equal(getAgentExecutionStatus([]), "completed");
  assert.equal(getAgentExecutionStatus([{ status: "completed" }]), "completed");
  for (const status of ["failed", "pending", "blocked", "invalid", "unsupported", "unknown"]) {
    assert.equal(getAgentExecutionStatus([{ status: "completed" }, { status }]), "incomplete");
  }
});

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


test("large tool results preserve failed and pending execution states", async () => {
  for (const status of ["failed", "pending"]) {
    let calls = 0;
    const result = await runAgentToolLoop({
      messages: [{ role: "user", content: "Execute a ferramenta." }],
      systemPrompt: "system",
      generate: async () => {
        calls += 1;
        if (calls === 1) return { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) };
        return { answer: JSON.stringify({ action: "final", answer: "A operação não foi concluída." }) };
      },
      execute: async () => ({
        status,
        runId: "12345678-1234-1234-1234-123456789012",
        output: "x".repeat(MAX_AGENT_TOOL_RESULT_CHARS + 1000),
      }),
    });
    assert.equal(result.steps[0].status, "incomplete");
    assert.equal(result.steps[0].result.status, status);
    assert.equal(result.steps[0].result.truncated, true);
  }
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


test("large completed tool payloads are not treated as complete agent evidence after truncation", async () => {
  let calls = 0;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Analise o resultado completo." }],
    systemPrompt: "system",
    generate: async () => {
      calls += 1;
      if (calls === 1) return { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) };
      return { answer: JSON.stringify({ action: "final", answer: "O resultado exige recuperação do conteúdo completo." }) };
    },
    execute: async () => ({
      status: "completed",
      runId: "12345678-1234-1234-1234-123456789012",
      output: "x".repeat(MAX_AGENT_TOOL_RESULT_CHARS + 1000),
    }),
  });
  assert.equal(result.steps[0].result.status, "completed");
  assert.equal(result.steps[0].result.truncated, true);
  assert.equal(result.steps[0].status, "incomplete");
  assert.equal(getAgentExecutionStatus(result.steps), "incomplete");
});

test("large failed tool payloads preserve sanitized retry classification metadata", async () => {
  let calls = 0;
  const failure = { kind: "transient", reason: "temporary_provider_or_network_failure" };
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Consulte o executor." }],
    systemPrompt: "system",
    generate: async () => {
      calls += 1;
      if (calls === 1) return { answer: JSON.stringify({ action: "tool", toolId: "network.fetch", input: { url: "https://api.example.com/status" } }) };
      return { answer: JSON.stringify({ action: "final", answer: "A consulta precisa ser repetida." }) };
    },
    execute: async () => ({
      status: "failed",
      runId: "12345678-1234-1234-1234-123456789012",
      failure,
      output: "x".repeat(MAX_AGENT_TOOL_RESULT_CHARS + 1000),
    }),
  });
  assert.equal(result.steps[0].status, "incomplete");
  assert.equal(result.steps[0].result.truncated, true);
  assert.deepEqual(result.steps[0].result.failure, failure);
});


test("agent availability accepts registry tool descriptors and fails closed for an empty list", async () => {
  for (const availableTools of [
    [{ id: "compute.inspect" }],
    ["compute.inspect"],
  ]) {
    let executions = 0;
    let generations = 0;
    const prompts = [];
    const result = await runAgentToolLoop({
      messages: [{ role: "user", content: "Inspecione o executor." }],
      systemPrompt: "NASH",
      availableTools,
      generate: async ({ systemPrompt }) => {
        prompts.push(systemPrompt);
        generations += 1;
        return generations === 1
          ? { answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) }
          : { answer: JSON.stringify({ action: "final", answer: "Executor verificado." }) };
      },
      execute: async () => {
        executions += 1;
        return { status: "completed" };
      },
    });
    assert.equal(executions, 1);
    assert.equal(result.steps[0].status, "completed");
    assert.match(prompts[0], /compute\.inspect/);
  }

  for (const availableTools of [[], null, {}]) {
    let blockedExecutions = 0;
    const blocked = await runAgentToolLoop({
      messages: [{ role: "user", content: "Inspecione o executor." }],
      systemPrompt: "NASH",
      availableTools,
      generate: async () => ({ answer: JSON.stringify({ action: "tool", toolId: "compute.inspect", input: {} }) }),
      execute: async () => {
        blockedExecutions += 1;
        return { status: "completed" };
      },
    });
    assert.equal(blockedExecutions, 0);
    assert.equal(blocked.steps[0].status, "blocked");
    assert.equal(blocked.stopped, "step_limit");
  }
});


test("agent receives only connected autonomous tools from the real registry", async () => {
  const { buildToolRegistry } = await import("../src/tool-registry.js");
  const env = {
    AI: { run: async () => ({ response: "ok" }) },
    NASH_MEMORY: { idFromName: () => "memory-id", get: () => ({ fetch: async () => new Response("{}") }) },
  };
  const registry = buildToolRegistry(env);
  const availableTools = registry.tools.filter(tool =>
    AUTONOMOUS_TOOL_ALLOWLIST.has(tool.id) &&
    tool.dispatch === "connected" &&
    tool.availability !== "blocked"
  ).map(tool => ({ id: tool.id, name: tool.name, input: tool.input, availability: tool.availability }));

  assert.ok(availableTools.some(tool => tool.id === "compute.inspect"));
  assert.ok(availableTools.some(tool => tool.id === "mission.run"));
  assert.ok(availableTools.some(tool => tool.id === "mission.resume"));
  assert.ok(!availableTools.some(tool => tool.id === "image.generate"));
  assert.ok(!availableTools.some(tool => tool.id === "library.delete"));

  let executions = 0;
  const result = await runAgentToolLoop({
    messages: [{ role: "user", content: "Execute uma missão de diagnóstico." }],
    systemPrompt: "NASH",
    availableTools,
    generate: async ({ messages }) => {
      const toolResult = messages.some(item => item.content.includes("mission.run"));
      return toolResult
        ? { answer: JSON.stringify({ action: "final", answer: "Missão executada." }) }
        : { answer: JSON.stringify({ action: "tool", toolId: "mission.run", input: {
            steps: [{ toolId: "compute.inspect", input: {} }],
          } }) };
    },
    execute: async request => {
      executions += 1;
      assert.equal(request.toolId, "mission.run");
      return { status: "completed", output: { completed: true, runId: "mission-test-1" } };
    },
  });

  assert.equal(executions, 1);
  assert.equal(result.steps[0].toolId, "mission.run");
  assert.equal(result.steps[0].status, "completed");
});
