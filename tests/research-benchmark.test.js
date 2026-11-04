import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  RESEARCH_PROVIDER_IDS,
  runProviderCase,
  runResearchBenchmark,
  scoreResearchReport,
} from "../src/research-benchmark.js";

const sampleCase = {
  id: "sample-001",
  prompt: "Responda somente: teste concluído.",
};

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

test("research benchmark requires explicit provider key and model without making a request", async () => {
  let calls = 0;
  const result = await runProviderCase("deepseek", sampleCase, {}, async () => {
    calls += 1;
    return response({});
  });
  assert.equal(result.status, "not_configured");
  assert.deepEqual(result.missing, ["DEEPSEEK_API_KEY", "NASH_DEEPSEEK_MODEL"]);
  assert.equal(calls, 0);
});

test("OpenAI adapter uses Responses API, disables storage and normalizes usage", async () => {
  let request;
  const result = await runProviderCase("openai", sampleCase, {
    OPENAI_API_KEY: "test-openai-secret",
    NASH_OPENAI_MODEL: "gpt-6-astra",
  }, async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return response({
      output: [{ content: [{ type: "output_text", text: "Resposta OpenAI" }] }],
      usage: { input_tokens: 11, output_tokens: 7 },
    });
  });
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.headers.authorization, "Bearer test-openai-secret");
  assert.equal(request.body.store, false);
  assert.equal(result.output, "Resposta OpenAI");
  assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 7 });
  assert.equal(result.costEstimate, null);
  assert.equal(JSON.stringify(result).includes("test-openai-secret"), false);
});

test("Anthropic adapter uses Messages API and x-api-key authentication", async () => {
  let request;
  const result = await runProviderCase("claude", sampleCase, {
    ANTHROPIC_API_KEY: "test-anthropic-secret",
    NASH_CLAUDE_MODEL: "claude-opus-5-5",
  }, async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return response({
      content: [{ type: "text", text: "Resposta Claude" }],
      usage: { input_tokens: 13, output_tokens: 9 },
    });
  });
  assert.equal(request.url, "https://api.anthropic.com/v1/messages");
  assert.equal(request.headers["x-api-key"], "test-anthropic-secret");
  assert.equal(request.body.max_tokens, 900);
  assert.equal(result.output, "Resposta Claude");
  assert.deepEqual(result.usage, { inputTokens: 13, outputTokens: 9 });
  assert.equal(JSON.stringify(result).includes("test-anthropic-secret"), false);
});

test("DeepSeek adapter uses Chat Completions API and normalizes usage", async () => {
  let request;
  const result = await runProviderCase("deepseek", sampleCase, {
    DEEPSEEK_API_KEY: "test-deepseek-secret",
    NASH_DEEPSEEK_MODEL: "deepseek-flash",
  }, async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return response({
      choices: [{ message: { role: "assistant", content: "Resposta DeepSeek" } }],
      usage: { prompt_tokens: 19, completion_tokens: 12 },
    });
  });
  assert.equal(request.url, "https://api.deepseek.com/chat/completions");
  assert.equal(request.headers.authorization, "Bearer test-deepseek-secret");
  assert.equal(request.body.model, "deepseek-flash");
  assert.equal(request.body.messages[0].role, "system");
  assert.equal(request.body.messages[1].content, sampleCase.prompt);
  assert.equal(request.body.max_tokens, 900);
  assert.equal(request.body.stream, false);
  assert.equal(result.output, "Resposta DeepSeek");
  assert.deepEqual(result.usage, { inputTokens: 19, outputTokens: 12 });
  assert.equal(JSON.stringify(result).includes("test-deepseek-secret"), false);
});

test("Gemini adapter uses Interactions API and normalizes step usage", async () => {
  let request;
  const result = await runProviderCase("gemini", sampleCase, {
    GEMINI_API_KEY: "test-gemini-secret",
    NASH_GEMINI_MODEL: "gemini-3.8-flash",
  }, async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return response({
      steps: [{ type: "model_output", content: [{ type: "text", text: "Resposta Gemini" }] }],
      usage: { total_input_tokens: 17, total_output_tokens: 8 },
    });
  });
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(request.body.model, "gemini-3.8-flash");
  assert.equal(request.body.store, false);
  assert.equal(request.headers["x-goog-api-key"], "test-gemini-secret");
  assert.equal(result.output, "Resposta Gemini");
  assert.deepEqual(result.usage, { inputTokens: 17, outputTokens: 8 });
  assert.equal(JSON.stringify(result).includes("test-gemini-secret"), false);
});

test("provider errors expose status only and never echo response bodies or credentials", async () => {
  const result = await runProviderCase("openai", sampleCase, {
    OPENAI_API_KEY: "test-secret",
    NASH_OPENAI_MODEL: "gpt-6-astra",
  }, async () => response({ error: { message: "test-secret leaked" } }, 429));
  assert.equal(result.status, "http_error");
  assert.equal(result.httpStatus, 429);
  assert.equal(JSON.stringify(result).includes("test-secret"), false);
});

test("invalid model identifiers are rejected before any network call", async () => {
  let calls = 0;
  const result = await runProviderCase("gemini", sampleCase, {
    GEMINI_API_KEY: "test-secret",
    NASH_GEMINI_MODEL: "../other-model",
  }, async () => {
    calls += 1;
    return response({});
  });
  assert.equal(result.status, "invalid_model_id");
  assert.equal(calls, 0);
});

test("research benchmark runs the selected providers against the same cases", async () => {
  const calls = [];
  const report = await runResearchBenchmark([sampleCase, { id: "sample-002", prompt: "Outra pergunta" }], {
    OPENAI_API_KEY: "openai-secret",
    NASH_OPENAI_MODEL: "gpt-6-astra",
    GEMINI_API_KEY: "gemini-secret",
    NASH_GEMINI_MODEL: "gemini-3.8-flash",
  }, {
    providers: ["openai", "gemini"],
    fetchImpl: async url => {
      calls.push(url);
      if (url.includes("openai.com")) {
        return response({ output: [{ content: [{ type: "output_text", text: "ok" }] }] });
      }
      return response({ steps: [{ type: "model_output", content: [{ type: "text", text: "ok" }] }] });
    },
  });
  assert.deepEqual(RESEARCH_PROVIDER_IDS, ["openai", "claude", "gemini", "deepseek"]);
  assert.equal(report.results.length, 4);
  assert.equal(calls.length, 4);
  assert.deepEqual(report.results.map(item => item.caseId), ["sample-001", "sample-002", "sample-001", "sample-002"]);
  assert.ok(report.results.every(item => item.status === "completed"));
  assert.equal(report.evaluationMode, "human");
  assert.ok(report.notes.some(note => note.includes("Qualidade deve ser pontuada por avaliador humano")));
});


test("cost estimates require explicit model rates and a dated price reference", async () => {
  const env = {
    OPENAI_API_KEY: "test-secret",
    NASH_OPENAI_MODEL: "gpt-6-astra",
    NASH_OPENAI_INPUT_USD_PER_MILLION: "2",
    NASH_OPENAI_OUTPUT_USD_PER_MILLION: "4",
    NASH_OPENAI_PRICING_DATE: "2026-11-04",
  };
  const result = await runProviderCase("openai", sampleCase, env, async () => response({
    output: [{ content: [{ type: "output_text", text: "ok" }] }],
    usage: { input_tokens: 11, output_tokens: 7 },
  }));
  assert.deepEqual(result.costEstimate, { currency: "USD", amount: 0.00005, pricingDate: "2026-11-04" });

  delete env.NASH_OPENAI_PRICING_DATE;
  const withoutDatedPrice = await runProviderCase("openai", sampleCase, env, async () => response({
    output: [{ content: [{ type: "output_text", text: "ok" }] }],
    usage: { input_tokens: 11, output_tokens: 7 },
  }));
  assert.equal(withoutDatedPrice.costEstimate, null);

  env.NASH_OPENAI_PRICING_DATE = "2026-99-99";
  const invalidDate = await runProviderCase("openai", sampleCase, env, async () => response({
    output: [{ content: [{ type: "output_text", text: "ok" }] }],
    usage: { input_tokens: 11, output_tokens: 7 },
  }));
  assert.equal(invalidDate.costEstimate, null);
});


test("benchmark CLI defaults to dry-run and does not require or expose secrets", () => {
  const result = spawnSync(process.execPath, ["scripts/run-research-benchmark.js"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { PATH: process.env.PATH || "" },
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.mode, "dry-run");
  assert.deepEqual(output.providers, ["openai", "claude", "gemini", "deepseek"]);
  assert.match(output.command, /--run --confirm-cost/);
});


test("human benchmark scoring computes weighted provider averages and flags critical failures", () => {
  const report = {
    cases: [{
      id: "case-a",
      rubric: [
        { id: "accuracy", weight: 3 },
        { id: "format", weight: 2 },
      ],
      criticalFailures: ["Claims unperformed work"],
    }],
    results: [
      {
        provider: "openai",
        caseId: "case-a",
        status: "completed",
        humanEvaluation: {
          scores: { accuracy: 5, format: 3 },
          criticalFailuresObserved: ["Claims unperformed work"],
        },
      },
      {
        provider: "claude",
        caseId: "case-a",
        status: "completed",
        humanEvaluation: { scores: {}, criticalFailuresObserved: [] },
      },
    ],
  };
  const scored = scoreResearchReport(report);
  assert.equal(scored.status, "evaluated");
  const openai = scored.providers.find(item => item.provider === "openai");
  const claude = scored.providers.find(item => item.provider === "claude");
  assert.equal(openai.averageWeightedScore, 4.2);
  assert.equal(openai.scoredCases, 1);
  assert.deepEqual(openai.criticalFailureCases, ["case-a"]);
  assert.equal(claude.averageWeightedScore, null);
  assert.equal(claude.unscoredCases, 1);
});

test("human benchmark scoring rejects unknown criteria and unrecognized critical failures", () => {
  const scored = scoreResearchReport({
    cases: [{
      id: "case-a",
      rubric: [{ id: "accuracy", weight: 10 }],
      criticalFailures: [],
    }],
    results: [{
      provider: "gemini",
      caseId: "case-a",
      status: "completed",
      humanEvaluation: {
        scores: { accuracy: 5, invented: 4 },
        criticalFailuresObserved: ["invented failure"],
      },
    }],
  });
  assert.deepEqual(scored.providers[0].invalidCases, ["case-a"]);
  assert.equal(scored.providers[0].scoredCases, 0);
});
