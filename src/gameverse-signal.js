// NASH Gameverse — sinalização WebRTC no Worker (Wukong Cloud Stream).
//
// O Worker é o único que fala com o gateway do host: ele guarda o
// GAMEVERSE_HOST_TOKEN como segredo e faz o proxy de SDP/ICE. O navegador
// nunca vê o token nem a URL do host.
//
// ARQUITETURA HONESTA (auditoria FORÇA DELTA Ω, §6.1):
// - O caminho WebRTC no navegador precisa de um AGENTE HOST WebRTC no PC
//   Windows (captura + encode + WebRTC) que AINDA NÃO EXISTE. A sinalização
//   abaixo fala com esse gateway QUANDO configurado; sem ele, o módulo
//   responde 503 com o motivo verdadeiro e o player mostra "sem host".
// - Sunshine NÃO fala WebRTC com navegador: ele fala GameStream com os apps
//   Moonlight (nativos). É um caminho separado e legítimo — ver
//   public/GAMEVERSE-SETUP.md — e NÃO é o alvo desta sinalização.
//
// Módulo puro, sem imports do repo: o validador de rede e o fetch são
// injetados (src/index.js passa validateNetworkTarget de ./network.js).
// Isso permite testar o módulo sem executar o Worker inteiro.

export const GAMEVERSE_GAME_ID = "black-myth-wukong";
export const GAMEVERSE_GAME_NAME = "Black Myth: Wukong";
export const GAMEVERSE_SIGNAL_TIMEOUT_MS = 10000;
export const GAMEVERSE_MAX_SIGNAL_BYTES = 65536;
export const GAMEVERSE_MAX_SDP_BYTES = 32768;
export const GAMEVERSE_MAX_ICE_BYTES = 8192;

const HOST_NOT_CONFIGURED_REASON =
  "Nenhum host WebRTC configurado para o Gameverse. Conecte um PC hospedeiro " +
  "seguindo o guia em GAMEVERSE-SETUP.md — sem host, não há transmissão.";

export function isGameverseHostConfigured(env = {}) {
  return typeof env.GAMEVERSE_HOST_URL === "string" && Boolean(env.GAMEVERSE_HOST_URL.trim()) &&
    typeof env.GAMEVERSE_HOST_TOKEN === "string" && Boolean(env.GAMEVERSE_HOST_TOKEN.trim());
}

// GET /api/gameverse/status — nunca vaza token nem URL do host.
export function getGameverseStatus(env = {}) {
  const hostConfigured = isGameverseHostConfigured(env);
  return {
    game: GAMEVERSE_GAME_ID,
    gameName: GAMEVERSE_GAME_NAME,
    configured: hostConfigured,
    hostConfigured,
    sessionActive: false,
    ...(hostConfigured ? {} : { reason: HOST_NOT_CONFIGURED_REASON }),
  };
}

export function validateSignalBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Corpo da sinalização inválido." };
  }
  if (body.type === "offer" || body.type === "answer") {
    if (typeof body.sdp !== "string" || !body.sdp || body.sdp.length > GAMEVERSE_MAX_SDP_BYTES) {
      return { ok: false, error: "SDP inválido ou acima do limite." };
    }
    return { ok: true, kind: body.type };
  }
  if (body.type === "ice") {
    const candidate = body.candidate;
    const text = typeof candidate === "string" ? candidate : candidate && typeof candidate.candidate === "string" ? candidate.candidate : "";
    if (!text || text.length > GAMEVERSE_MAX_ICE_BYTES) {
      return { ok: false, error: "Candidato ICE inválido ou acima do limite." };
    }
    return { ok: true, kind: "ice" };
  }
  return { ok: false, error: "Tipo de sinalização desconhecido." };
}

// POST /api/gameverse/signal — proxy autenticado para o gateway do host.
// deps: { validateTarget(rawUrl, env), fetchImpl(url, init) }
// - validateTarget: validateNetworkTarget de ./network.js (allowlist).
// - fetchImpl: opcional; sem ele, usa o fetch global para escopo público e o
//   binding privado (NASH_PRIVATE_SERVICE / NASH_PRIVATE_NETWORK) para escopo
//   privado. O token vai SOMENTE no header Authorization para o host.
export async function proxyGameverseSignal(env = {}, body = {}, deps = {}) {
  if (!isGameverseHostConfigured(env)) {
    return { status: 503, error: HOST_NOT_CONFIGURED_REASON };
  }
  const checked = validateSignalBody(body);
  if (!checked.ok) return { status: 400, error: checked.error };
  if (typeof deps.validateTarget !== "function") {
    return { status: 503, error: "Validador de rede não configurado no servidor." };
  }
  const target = deps.validateTarget(env.GAMEVERSE_HOST_URL, env);
  if (!target?.valid) {
    return { status: 403, error: typeof target?.error === "string" ? target.error : "Destino do host não autorizado." };
  }
  let signalUrl;
  try {
    signalUrl = new URL("/signal", target.url).toString();
  } catch {
    return { status: 403, error: "URL do host inválida." };
  }
  const fetcher = typeof deps.fetchImpl === "function"
    ? deps.fetchImpl
    : target.scope === "private"
      ? (env.NASH_PRIVATE_SERVICE || env.NASH_PRIVATE_NETWORK)?.fetch?.bind(env.NASH_PRIVATE_SERVICE || env.NASH_PRIVATE_NETWORK)
      : fetch;
  if (typeof fetcher !== "function") {
    return { status: 503, error: "Transporte de rede do host não configurado." };
  }
  let response;
  try {
    response = await fetcher(signalUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: "Bearer " + env.GAMEVERSE_HOST_TOKEN,
      },
      body: JSON.stringify(checked.kind === "ice" ? { type: "ice", candidate: body.candidate } : { type: checked.kind, sdp: body.sdp }),
      signal: AbortSignal.timeout(GAMEVERSE_SIGNAL_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { status: 502, error: timedOut ? "O host não respondeu a tempo." : "Não foi possível alcançar o host do Gameverse." };
  }
  let text = "";
  try {
    const reader = response.body?.getReader?.();
    if (reader) {
      const decoder = new TextDecoder();
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > GAMEVERSE_MAX_SIGNAL_BYTES) {
          await reader.cancel();
          return { status: 502, error: "Resposta do host acima do limite." };
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } else {
      text = await response.text();
      if (text.length > GAMEVERSE_MAX_SIGNAL_BYTES) {
        return { status: 502, error: "Resposta do host acima do limite." };
      }
    }
  } catch {
    return { status: 502, error: "Não foi possível ler a resposta do host." };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { status: 502, error: "O host devolveu uma resposta inválida." };
  }
  if (!response.ok) {
    return { status: response.status, error: typeof data?.error === "string" ? data.error : "O host recusou a sinalização." };
  }
  // Nunca devolve nada que pareça credencial do host.
  if (data && typeof data === "object") {
    delete data.token;
    delete data.GAMEVERSE_HOST_TOKEN;
  }
  return { status: 200, data };
}

// POST /api/gameverse/session/end — v1 sem estado no servidor: a sessão vive
// no navegador; o Worker apenas confirma o encerramento. A persistência de
// sessão no Durable Object (padrão do ciclo de vida do runner Kaggle) é o
// lote G2 do plano da auditoria — não fingir que existe agora.
export function endGameverseSession(env = {}) {
  void env;
  return { ended: true, game: GAMEVERSE_GAME_ID };
}
