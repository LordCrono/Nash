const MAX_COMMAND_CHARS = 4000;

export const TOOL_CONTRACT_VERSION = 1;

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function validateToolRequest(value) {
  if (!isRecord(value) || typeof value.toolId !== "string" ||
      !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(value.toolId) ||
      !isRecord(value.input || {})) {
    return { valid: false, error: "Contrato de execução inválido." };
  }
  const input = value.input || {};
  if (JSON.stringify(input).length > 6000) return { valid: false, error: "Entrada acima do limite de 6 KB." };
  if (value.toolId === "core.plan") {
    if (typeof input.command !== "string" || !input.command.trim() || input.command.length > MAX_COMMAND_CHARS) {
      return { valid: false, error: "core.plan exige command com até 4.000 caracteres." };
    }
  } else if (value.toolId === "compute.inspect") {
    if (Object.keys(input).length) return { valid: false, error: "compute.inspect não aceita parâmetros." };
  } else {
    return { valid: false, unsupported: true, error: "Esta ferramenta ainda não possui executor conectado ao despacho central." };
  }
  return { valid: true, toolId: value.toolId, input };
}

export function normalizeToolResult({ runId, toolId, status, output = null, error = null, startedAt, completedAt }) {
  return {
    contractVersion: TOOL_CONTRACT_VERSION,
    runId,
    toolId,
    status,
    output,
    error,
    timestamps: { startedAt, completedAt },
  };
}

export async function dispatchTool(request, { env, buildNashPlan, probeComputePlan, createId = () => crypto.randomUUID() }) {
  const validation = validateToolRequest(request);
  const runId = createId();
  const startedAt = new Date().toISOString();
  if (!validation.valid) {
    return normalizeToolResult({
      runId, toolId: typeof request?.toolId === "string" ? request.toolId : "unknown",
      status: validation.unsupported ? "unsupported" : "invalid",
      error: { code: validation.unsupported ? "EXECUTOR_NOT_CONNECTED" : "INVALID_INPUT", message: validation.error },
      startedAt, completedAt: new Date().toISOString(),
    });
  }

  try {
    let output;
    if (validation.toolId === "core.plan") output = buildNashPlan(validation.input.command, env);
    else if (validation.toolId === "compute.inspect") output = await probeComputePlan(env);
    return normalizeToolResult({
      runId, toolId: validation.toolId, status: "completed", output,
      startedAt, completedAt: new Date().toISOString(),
    });
  } catch {
    return normalizeToolResult({
      runId, toolId: validation.toolId, status: "failed",
      error: { code: "EXECUTOR_FAILED", message: "O executor falhou. Nenhum resultado foi confirmado." },
      startedAt, completedAt: new Date().toISOString(),
    });
  }
}
