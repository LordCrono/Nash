import { redactSecrets } from "../evolver.js";

const MAX_BODY_BYTES = 24_000;
const MAX_RUN_STEPS = 32;
const MAX_PARALLEL = 2;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function safeErrorMessage(error, fallback) {
  let message = typeof fallback === "string" && fallback ? fallback : "Falha na operação.";
  try {
    if (typeof error === "string" && error) {
      message = error;
    } else if (error && typeof error.message === "string" && error.message) {
      message = error.message;
    }
  } catch {
    // Provedor/adaptador pode lançar objetos com getters hostis.
    // A mensagem padrão é preferível a propagar outra exceção.
  }
  try {
    const redacted = redactSecrets(message.slice(0, 500)).slice(0, 500);
    return redacted || fallback;
  } catch {
    return fallback;
  }
}

async function readJson(request) {
  const type = (request.headers.get("content-type") || "").toLowerCase();
  if (!type.includes("application/json")) return { error: "Envie os dados no formato JSON.", status: 415 };
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) {
    return { error: "Corpo inválido ou acima do limite.", status: 413 };
  }
  if (!request.body) return { error: "JSON inválido.", status: 400 };
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { error: "Corpo acima do limite permitido.", status: 413 };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("shape");
    return { value };
  } catch {
    return { error: "JSON inválido.", status: 400 };
  } finally {
    reader.releaseLock();
  }
}

/**
 * Authenticated, same-origin Worker surface for CORE MissionEnvelope.
 * The caller must enforce owner session, origin and rate limits before use.
 */
export async function handleCoreMissionApi(request, url, core) {
  const root = "/api/core/missions";
  if (!core?.missions?.create || !core?.missions?.get || !core?.missions?.list || !core?.agents?.run) {
    return json({ error: "CORE Mission API indisponível neste ambiente." }, 503);
  }

  if (url.pathname === root) {
    if (request.method === "GET") {
      const allMissions = await core.missions.list();
      const missions = allMissions.slice(-50);
      return json({ missions, count: missions.length, total: allMissions.length });
    }
    if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    try {
      // Creation persists the envelope but does not enqueue or execute it.
      const mission = await core.missions.create(parsed.value, { schedule: false });
      return json({ mission, execution: "not_started" }, 201);
    } catch (error) {
      return json({ error: safeErrorMessage(error, "Não foi possível criar a missão.") }, 400);
    }
  }

  const match = /^\/api\/core\/missions\/([A-Za-z0-9][A-Za-z0-9._:-]{0,127})(\/run)?$/.exec(url.pathname);
  if (!match) return json({ error: "Rota CORE Mission não encontrada." }, 404);
  const [, missionId, runSuffix] = match;

  if (!runSuffix && request.method === "GET") {
    const mission = await core.missions.get(missionId);
    return mission ? json({ mission }) : json({ error: "Missão não encontrada." }, 404);
  }

  if (runSuffix && request.method === "POST") {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    if (parsed.value.approveExecution !== true) {
      return json({ error: "Confirme explicitamente a execução desta missão.", blockedBy: "execution_consent" }, 403);
    }
    const maxSteps = parsed.value.maxSteps ?? 16;
    const maxParallel = parsed.value.maxParallel ?? 1;
    if (!Number.isSafeInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_RUN_STEPS ||
        !Number.isSafeInteger(maxParallel) || maxParallel < 1 || maxParallel > MAX_PARALLEL) {
      return json({ error: "Limites inválidos.", limits: { maxSteps: MAX_RUN_STEPS, maxParallel: MAX_PARALLEL } }, 400);
    }
    try {
      const result = await core.agents.run(missionId, { maxSteps, maxParallel });
      return json({ ...result, execution: "finished_or_checkpointed" });
    } catch (error) {
      const message = safeErrorMessage(error, "Falha na execução da missão.");
      return json({ error: message }, /não encontrada/i.test(message) ? 404 : 409);
    }
  }

  return json({ error: "Método não permitido." }, 405);
}
