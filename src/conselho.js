/* CONSELHO DE IAs — agentes-modelo recrutados do catálogo Workers AI já
 * configurado no Worker (binding AI, sem nova chave/conta, R$0 dentro da
 * cota gratuita). Cada modelo tem identidade própria na inbox e só opina:
 * nunca executa, assume, posta resultado ou conclui missão.
 *
 * Modelos conferidos no catálogo Workers AI em 2026-12-15 (text-generation,
 * sem exigência de plano pago). DeepSeek V4 ficou fora: catálogo marca
 * "paid access required". Preços por M tokens (in/out) só para estimar
 * neurons: 1.000 neurons = US$ 0,011 na tabela pública. */

import { isTransientAiError } from "./ai-retry.js";

export const COUNCIL_AGENTS = [
  { id: "conselho-glm", nome: "GLM (conselho)", modelo: "@cf/zai-org/glm-4.7-flash", precoIn: 0.06, precoOut: 0.40 },
  { id: "conselho-granite", nome: "Granite (conselho)", modelo: "@cf/ibm-granite/granite-4.0-h-micro", precoIn: 0.017, precoOut: 0.112 },
  { id: "conselho-llama", nome: "Llama (conselho)", modelo: "@cf/meta/llama-4-scout-17b-16e-instruct", precoIn: 0.27, precoOut: 0.85 },
  { id: "conselho-mistral", nome: "Mistral (conselho)", modelo: "@cf/mistralai/mistral-small-3.1-24b-instruct", precoIn: 0.351, precoOut: 0.555 },
  { id: "conselho-qwen", nome: "Qwen (conselho)", modelo: "@cf/qwen/qwen3.8-27b", precoIn: 0.45, precoOut: 3.20 },
  { id: "conselho-gemma", nome: "Gemma (conselho)", modelo: "@cf/google/gemma-4-26b-a4b-it", precoIn: 0.10, precoOut: 0.30 },
];
export const COUNCIL_AGENT_IDS = COUNCIL_AGENTS.map(a => a.id);
/* Padrão econômico: os 4 mais baratos por saída. Teto de 5 por convocação. */
export const COUNCIL_DEFAULT = ["conselho-glm", "conselho-granite", "conselho-llama", "conselho-mistral"];
export const COUNCIL_MAX_AGENTS = 5;
export const COUNCIL_MAX_TOKENS = 280;
export const COUNCIL_TIMEOUT_MS = 25000;
export const COUNCIL_MAX_QUESTION = 2000;

export function selectCouncilAgents(requested) {
  const ids = Array.isArray(requested) && requested.length ? requested : COUNCIL_DEFAULT;
  const agents = [];
  for (const id of ids) {
    const agent = COUNCIL_AGENTS.find(a => a.id === id);
    if (!agent) return { error: "Agente do conselho desconhecido: " + String(id).slice(0, 60) };
    if (!agents.includes(agent)) agents.push(agent);
  }
  if (agents.length > COUNCIL_MAX_AGENTS) {
    return { error: "Conselho convocado com no máximo " + COUNCIL_MAX_AGENTS + " agentes por vez (economia de neurons)." };
  }
  return { agents };
}

/* Estimativa de neurons pelo tamanho do texto (~4 chars/token). É estimativa
 * declarada, não medição de billing. */
export function estimateNeurons(agent, promptChars, answerChars) {
  const usd = (promptChars / 4 / 1e6) * agent.precoIn + (answerChars / 4 / 1e6) * agent.precoOut;
  return Math.round((usd / 0.011) * 1000 * 10) / 10;
}

function extractText(response) {
  if (typeof response?.response === "string") return response.response.trim();
  const content = response?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* Convoca o conselho em sequência (não em paralelo: Workers AI rejeita sob
 * concorrência — Ω-05). `callModel(modelo, messages)` é injetável p/ teste.
 * Devolve opiniões e falhas honestas; quem grava na inbox é a borda. */
export async function runCouncil({ pergunta, contexto = "", agents, callModel, timeoutMs = COUNCIL_TIMEOUT_MS }) {
  const opinions = [];
  for (const agent of agents) {
    const prompt = "Você é " + agent.nome + ", membro consultivo da equipe NASH Ω. " +
      "Opine em pt-BR, direto e curto (máx. 120 palavras): avaliação, risco principal e próximo passo. " +
      "Você não executa nada; só opina para o dono decidir." +
      (contexto ? "\n\nContexto:\n" + contexto.slice(0, 2000) : "") +
      "\n\nPergunta:\n" + pergunta;
    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await Promise.race([
          callModel(agent.modelo, [{ role: "user", content: prompt }]),
          sleep(timeoutMs).then(() => { throw new Error("timeout do conselho (" + timeoutMs + "ms)"); }),
        ]);
        const texto = extractText(response);
        if (!texto) throw new Error("Workers AI não retornou texto");
        opinions.push({
          agente: agent.id, nome: agent.nome, modelo: agent.modelo, ok: true,
          texto: texto.slice(0, 4000),
          neuronsEstimados: estimateNeurons(agent, prompt.length, texto.length),
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (attempt >= 2 || !isTransientAiError(error)) break;
        await sleep(1000);
      }
    }
    if (lastError) {
      opinions.push({
        agente: agent.id, nome: agent.nome, modelo: agent.modelo, ok: false,
        erro: String(lastError?.message || lastError).replace(/\s+/g, " ").slice(0, 180),
        neuronsEstimados: 0,
      });
    }
  }
  return opinions;
}
