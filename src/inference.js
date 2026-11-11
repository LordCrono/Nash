export const PROVIDER_CONFIG = {
  openai: { key: "OPENAI_API_KEY", modelKey: "NASH_OPENAI_MODEL", model: "gpt-6-astra" },
  claude: { key: "ANTHROPIC_API_KEY", modelKey: "NASH_CLAUDE_MODEL", model: "claude-opus-5-5" },
  gemini: { key: "GEMINI_API_KEY", modelKey: "NASH_GEMINI_MODEL", model: "gemini-3.8-flash" },
  deepseek: { key: "DEEPSEEK_API_KEY", modelKey: "NASH_DEEPSEEK_MODEL", model: "deepseek-flash" },
  groq: { key: "GROQ_API_KEY", modelKey: "NASH_GROQ_MODEL", model: "openai/gpt-oss-20b" },
  openrouter: { key: "OPENROUTER_API_KEY", modelKey: "NASH_OPENROUTER_MODEL", model: "openrouter/free" },
};

export async function callExternalProvider(provider, messages, env, systemPrompt = "", options = {}) {
  const config = PROVIDER_CONFIG[provider];
  if (!config || typeof env[config.key] !== "string" || !env[config.key]) {
    return { error: "Esse provedor ainda não está configurado no servidor.", status: 503 };
  }
  const model = provider === "openrouter" ? "openrouter/free" : (env[config.modelKey] || config.model);
  const transcript = messages.map(item => (item.role === "assistant" ? "NASH" : "Usuário") + ": " + item.content).join("\n\n");
  let endpoint, headers = { "content-type": "application/json" }, body;

  if (provider === "openai") {
    endpoint = "https://api.openai.com/v1/responses";
    headers.authorization = "Bearer " + env[config.key];
    body = { model, instructions: systemPrompt, input: messages, max_output_tokens: 700, store: false };
  } else if (provider === "claude") {
    endpoint = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = env[config.key];
    headers["anthropic-version"] = "2023-06-01";
    body = { model, system: systemPrompt, messages, max_tokens: 700 };
  } else if (provider === "deepseek") {
    endpoint = "https://api.deepseek.com/chat/completions";
    headers.authorization = "Bearer " + env[config.key];
    body = { model, messages: [{ role: "system", content: systemPrompt }, ...messages], max_tokens: 700, stream: false };
  } else if (provider === "groq") {
    endpoint = "https://api.groq.com/openai/v1/chat/completions";
    headers.authorization = "Bearer " + env[config.key];
    body = { model, messages: [{ role: "system", content: systemPrompt }, ...messages], max_completion_tokens: 900, stream: false };
  } else if (provider === "openrouter") {
    endpoint = "https://openrouter.ai/api/v1/chat/completions";
    headers.authorization = "Bearer " + env[config.key];
    headers["x-title"] = "NASH Personal AI";
    body = { model, messages: [{ role: "system", content: systemPrompt }, ...messages], max_tokens: 700, stream: false };
  } else {
    endpoint = "https://generativelanguage.googleapis.com/v1beta/interactions";
    headers["x-goog-api-key"] = env[config.key];
    body = {
      model, system_instruction: systemPrompt, input: transcript, store: false,
      generation_config: { max_output_tokens: 700 },
      ...(options.googleSearch ? { tools: [{ type: "google_search" }] } : {}),
    };
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    const status = timedOut ? 504 : 502;
    console.warn("NASH provider connection failed:", provider, status);
    return {
      error: timedOut
        ? "O provedor demorou demais para responder. Tente novamente ou use outro motor."
        : "Não foi possível conectar ao provedor selecionado. O NASH pode tentar outro motor autorizado.",
      status,
    };
  }
  if (!response.ok) {
    console.error("NASH provider request failed:", provider, response.status);
    return { error: "O provedor selecionado não conseguiu responder. Verifique a chave, o modelo e os limites da API.", status: [400, 401, 402, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504].includes(response.status) ? response.status : 502 };
  }
  let data;
  try {
    data = await response.json();
  } catch {
    console.warn("NASH provider returned invalid JSON:", provider);
    return { error: "O provedor retornou uma resposta inválida. Tente novamente ou use outro motor.", status: 502 };
  }
  let answer = "";
  let sources = [];
  if (provider === "openai") {
    answer = (data.output || []).flatMap(item => item.content || [])
      .filter(item => item.type === "output_text").map(item => item.text || "").join("\n").trim();
  } else if (provider === "claude") {
    answer = (data.content || []).filter(item => item.type === "text").map(item => item.text || "").join("\n").trim();
  } else if (provider === "deepseek" || provider === "openrouter" || provider === "groq") {
    answer = typeof data.choices?.[0]?.message?.content === "string" ? data.choices[0].message.content.trim() : "";
  } else {
    const outputBlocks = (data.steps || []).filter(step => step.type === "model_output")
      .flatMap(step => step.content || []).filter(item => item.type === "text");
    answer = outputBlocks.map(item => item.text || "").join("\n").trim();
    sources = outputBlocks.flatMap(item => Array.isArray(item.annotations) ? item.annotations : [])
      .filter(item => item.type === "url_citation" && typeof item.url === "string" && typeof item.title === "string")
      .map(item => ({ url: item.url, title: item.title }))
      .filter(item => {
        try { return new URL(item.url).protocol === "https:"; } catch { return false; }
      })
      .filter((item, index, all) => all.findIndex(other => other.url === item.url) === index)
      .slice(0, 8);
  }
  return answer ? { answer, model, ...(sources.length ? { sources } : {}) } : { error: "O provedor não retornou uma resposta de texto válida.", status: 502 };
}


export function extractAssistantText(data) {
  const candidates = [
    data?.response,
    data?.output_text,
    data?.choices?.[0]?.message?.content,
    data?.result?.response,
    ...(Array.isArray(data?.output) ? data.output.flatMap(item => item.content || []) : []),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    if (candidate && typeof candidate.text === "string" && ["text", "output_text"].includes(candidate.type) && candidate.text.trim()) return candidate.text.trim();
    if (Array.isArray(candidate)) {
      const text = candidate.filter(item => item && (item.type === "text" || item.type === "output_text"))
        .map(item => typeof item.text === "string" ? item.text : "").join("\n").trim();
      if (text) return text;
    }
  }
  return "";
}
