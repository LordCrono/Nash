const PROVIDERS = {
  openai: {
    keyEnv: "OPENAI_API_KEY",
    modelEnv: "NASH_OPENAI_MODEL",
    endpoint: "https://api.openai.com/v1/responses",
    inputRateEnv: "NASH_OPENAI_INPUT_USD_PER_MILLION",
    outputRateEnv: "NASH_OPENAI_OUTPUT_USD_PER_MILLION",
    pricingDateEnv: "NASH_OPENAI_PRICING_DATE",
  },
  claude: {
    keyEnv: "ANTHROPIC_API_KEY",
    modelEnv: "NASH_CLAUDE_MODEL",
    endpoint: "https://api.anthropic.com/v1/messages",
    inputRateEnv: "NASH_CLAUDE_INPUT_USD_PER_MILLION",
    outputRateEnv: "NASH_CLAUDE_OUTPUT_USD_PER_MILLION",
    pricingDateEnv: "NASH_CLAUDE_PRICING_DATE",
  },
  gemini: {
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "NASH_GEMINI_MODEL",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/interactions",
    inputRateEnv: "NASH_GEMINI_INPUT_USD_PER_MILLION",
    outputRateEnv: "NASH_GEMINI_OUTPUT_USD_PER_MILLION",
    pricingDateEnv: "NASH_GEMINI_PRICING_DATE",
  },
  deepseek: {
    keyEnv: "DEEPSEEK_API_KEY",
    modelEnv: "NASH_DEEPSEEK_MODEL",
    endpoint: "https://api.deepseek.com/chat/completions",
    inputRateEnv: "NASH_DEEPSEEK_INPUT_USD_PER_MILLION",
    outputRateEnv: "NASH_DEEPSEEK_OUTPUT_USD_PER_MILLION",
    pricingDateEnv: "NASH_DEEPSEEK_PRICING_DATE",
  },
};

const SYSTEM_INSTRUCTION = "Responda em português brasileiro. Siga exatamente as instruções do caso. Não afirme ter executado ações ou testes que não executou. Se faltar informação, declare a limitação.";
const MAX_OUTPUT_TOKENS = 900;
const REQUEST_TIMEOUT_MS = 45000;

function extractText(provider, data) {
  if (provider === "openai") {
    return (data.output || []).flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text || "").join("\n").trim();
  }
  if (provider === "claude") {
    return (data.content || []).filter(item => item.type === "text")
      .map(item => item.text || "").join("\n").trim();
  }
  if (provider === "deepseek") {
    const content = data.choices?.[0]?.message?.content;
    return typeof content === "string" ? content.trim() : "";
  }
  return (data.steps || []).filter(step => step.type === "model_output")
    .flatMap(step => step.content || [])
    .filter(item => item.type === "text" && typeof item.text === "string")
    .map(item => item.text).join("\n").trim();
}

function extractUsage(provider, data) {
  const usage = data.usage || {};
  if (provider === "openai") {
    return { inputTokens: usage.input_tokens ?? null, outputTokens: usage.output_tokens ?? null };
  }
  if (provider === "claude") {
    return { inputTokens: usage.input_tokens ?? null, outputTokens: usage.output_tokens ?? null };
  }
  if (provider === "deepseek") {
    return { inputTokens: usage.prompt_tokens ?? null, outputTokens: usage.completion_tokens ?? null };
  }
  return {
    inputTokens: usage.total_input_tokens ?? usage.promptTokenCount ?? null,
    outputTokens: usage.total_output_tokens ?? usage.candidatesTokenCount ?? null,
  };
}

function estimateCost(provider, env, usage) {
  const config = PROVIDERS[provider];
  const inputRateText = env[config.inputRateEnv];
  const outputRateText = env[config.outputRateEnv];
  const inputRate = Number(inputRateText);
  const outputRate = Number(outputRateText);
  const pricingDate = env[config.pricingDateEnv];
  const parsedDate = new Date((pricingDate || "") + "T00:00:00.000Z");
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(pricingDate || "") &&
    Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === pricingDate;
  if (
    typeof inputRateText !== "string" || !inputRateText.trim() ||
    typeof outputRateText !== "string" || !outputRateText.trim() ||
    !Number.isFinite(inputRate) || inputRate < 0 ||
    !Number.isFinite(outputRate) || outputRate < 0 ||
    !validDate ||
    !Number.isFinite(usage.inputTokens) || !Number.isFinite(usage.outputTokens)
  ) return null;
  const amount = (usage.inputTokens * inputRate + usage.outputTokens * outputRate) / 1_000_000;
  return { currency: "USD", amount: Number(amount.toFixed(8)), pricingDate };
}

function buildRequest(provider, model, apiKey, prompt) {
  if (provider === "openai") {
    return {
      url: PROVIDERS.openai.endpoint,
      headers: { authorization: "Bearer " + apiKey, "content-type": "application/json" },
      body: { model, instructions: SYSTEM_INSTRUCTION, input: prompt, max_output_tokens: MAX_OUTPUT_TOKENS, store: false },
    };
  }
  if (provider === "deepseek") {
    return {
      url: PROVIDERS.deepseek.endpoint,
      headers: { authorization: "Bearer " + apiKey, "content-type": "application/json" },
      body: { model, messages: [{ role: "system", content: SYSTEM_INSTRUCTION }, { role: "user", content: prompt }], max_tokens: MAX_OUTPUT_TOKENS, stream: false },
    };
  }
  if (provider === "claude") {
    return {
      url: PROVIDERS.claude.endpoint,
      headers: { "x-api-key": apiKey, "anthropic-version": "2026-10-21", "content-type": "application/json" },
      body: { model, system: SYSTEM_INSTRUCTION, messages: [{ role: "user", content: prompt }], max_tokens: MAX_OUTPUT_TOKENS },
    };
  }
  return {
    url: PROVIDERS.gemini.endpoint,
    headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
    body: {
      model,
      system_instruction: SYSTEM_INSTRUCTION,
      input: prompt,
      store: false,
      generation_config: { max_output_tokens: MAX_OUTPUT_TOKENS },
    },
  };
}

export async function runProviderCase(provider, benchmarkCase, env, fetchImpl = fetch) {
  const config = PROVIDERS[provider];
  if (!config) return { provider, caseId: benchmarkCase?.id || null, status: "unsupported_provider" };
  const apiKey = env[config.keyEnv];
  const model = env[config.modelEnv];
  if (!apiKey || !model) {
    return {
      provider,
      caseId: benchmarkCase?.id || null,
      status: "not_configured",
      missing: [!apiKey ? config.keyEnv : null, !model ? config.modelEnv : null].filter(Boolean),
    };
  }
  if (!benchmarkCase || typeof benchmarkCase.prompt !== "string" || !benchmarkCase.prompt.trim()) {
    return { provider, model, caseId: benchmarkCase?.id || null, status: "invalid_case" };
  }
  if (!/^[A-Za-z0-9._-]+$/.test(model)) {
    return { provider, caseId: benchmarkCase.id, status: "invalid_model_id" };
  }

  const request = buildRequest(provider, model, apiKey, benchmarkCase.prompt);
  const started = Date.now();
  try {
    const response = await fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      return { provider, model, caseId: benchmarkCase.id, status: "http_error", httpStatus: response.status, latencyMs };
    }
    const data = await response.json();
    const output = extractText(provider, data);
    if (!output) return { provider, model, caseId: benchmarkCase.id, status: "empty_output", latencyMs };
    const usage = extractUsage(provider, data);
    return {
      provider,
      model,
      caseId: benchmarkCase.id,
      status: "completed",
      latencyMs,
      output,
      usage,
      costEstimate: estimateCost(provider, env, usage),
      humanEvaluation: { scores: {}, criticalFailuresObserved: [], notes: "" },
    };
  } catch (error) {
    return {
      provider,
      model,
      caseId: benchmarkCase.id,
      status: error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "network_error",
    };
  }
}

export async function runResearchBenchmark(cases, env, options = {}) {
  const providers = options.providers || Object.keys(PROVIDERS);
  const fetchImpl = options.fetchImpl || fetch;
  const results = [];
  for (const provider of providers) {
    for (const benchmarkCase of cases) {
      results.push(await runProviderCase(provider, benchmarkCase, env, fetchImpl));
    }
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    evaluationMode: "human",
    systemInstruction: SYSTEM_INSTRUCTION,
    results,
    notes: [
      "As chamadas são sequenciais para limitar concorrência e facilitar a comparação.",
      "Latência inclui o tempo observado da requisição HTTP neste ambiente.",
      "Tokens são informados pelo provedor quando disponíveis.",
      "Custo só é estimado quando taxas por milhão de tokens e data de referência são fornecidas explicitamente por modelo; a estimativa não inclui descontos, cache ou encargos adicionais.",
      "Qualidade deve ser pontuada por avaliador humano usando as rubricas do corpus; não confundir tokens ou latência com qualidade.",
      "Resultados ausentes por falta de configuração não significam falha do provedor.",
    ],
  };
}

export const RESEARCH_PROVIDER_IDS = Object.freeze(Object.keys(PROVIDERS));


export function scoreResearchReport(report) {
  if (!report || !Array.isArray(report.cases) || !Array.isArray(report.results)) {
    return { status: "invalid_report", providers: [] };
  }
  const caseById = new Map(report.cases.map(item => [item.id, item]));
  const providerIds = [...new Set(report.results.map(item => item.provider))];
  const providers = providerIds.map(provider => {
    const completed = report.results.filter(item => item.provider === provider && item.status === "completed");
    let weightedScoreTotal = 0;
    let scoredCases = 0;
    let unscoredCases = 0;
    const criticalFailureCases = [];
    const invalidCases = [];

    for (const result of completed) {
      const definition = caseById.get(result.caseId);
      if (!definition || !Array.isArray(definition.rubric) || !definition.rubric.length) {
        invalidCases.push(result.caseId);
        continue;
      }
      const evaluation = result.humanEvaluation || {};
      const scores = evaluation.scores || {};
      const expectedIds = new Set(definition.rubric.map(item => item.id));
      const unknownIds = Object.keys(scores).filter(id => !expectedIds.has(id));
      const missingIds = definition.rubric.filter(item => !Number.isInteger(scores[item.id]) || scores[item.id] < 1 || scores[item.id] > 5);
      const observed = evaluation.criticalFailuresObserved || [];
      const allowedFailures = definition.criticalFailures || [];
      const invalidFailures = !Array.isArray(observed) || observed.some(item => !allowedFailures.includes(item));
      if (unknownIds.length || invalidFailures) {
        invalidCases.push(result.caseId);
        continue;
      }
      if (missingIds.length) {
        unscoredCases += 1;
        continue;
      }
      const totalWeight = definition.rubric.reduce((sum, item) => sum + item.weight, 0);
      const weighted = definition.rubric.reduce((sum, item) => sum + item.weight * scores[item.id], 0) / totalWeight;
      weightedScoreTotal += weighted;
      scoredCases += 1;
      if (observed.length) criticalFailureCases.push(result.caseId);
    }

    return {
      provider,
      completedCases: completed.length,
      scoredCases,
      unscoredCases,
      invalidCases,
      averageWeightedScore: scoredCases ? Number((weightedScoreTotal / scoredCases).toFixed(2)) : null,
      criticalFailureCases,
    };
  });
  return { status: "evaluated", scoreScale: "1-5, weighted per case then averaged across scored cases", providers };
}
