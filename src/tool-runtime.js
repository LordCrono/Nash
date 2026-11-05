import { buildComfyTxt2ImgWorkflow, getComfyHistory, submitComfyWorkflow } from "./comfyui.js";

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
  } else if (value.toolId === "comfyui.status") {
    if (typeof input.promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(input.promptId)) {
      return { valid: false, error: "comfyui.status exige um promptId válido." };
    }
  } else if (value.toolId === "image.generate" || value.toolId === "comfyui.generate") {
    if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 2048) {
      return { valid: false, error: "A ferramenta criativa exige prompt com até 2.048 caracteres." };
    }
    if (value.toolId === "comfyui.generate" && input.confirmed !== true) {
      return { valid: false, error: "A execução ComfyUI exige confirmação explícita do usuário." };
    }
    if (value.toolId === "image.generate" && input.engine !== undefined && input.engine !== "auto" && input.engine !== "flux") {
      return { valid: false, error: "Motor de imagem não reconhecido." };
    }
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
    else if (validation.toolId === "image.generate") {
      let fluxImage = null;
      if (env.AI && typeof env.AI.run === "function") {
        try {
          const generated = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt: validation.input.prompt.trim(), steps: 4 });
          if (typeof generated?.image === "string" && generated.image && generated.image.length <= 12000000 && /^[A-Za-z0-9+/]+={0,2}$/.test(generated.image)) {
            fluxImage = generated.image;
          }
        } catch {}
      }
      if (fluxImage) {
        output = { executor: "cloudflare-workers-ai", model: "@cf/black-forest-labs/flux-1-schnell", mimeType: "image/jpeg", dataUri: "data:image/jpeg;base64," + fluxImage };
      } else {
        const workflow = buildComfyTxt2ImgWorkflow(validation.input.prompt, env.COMFYUI_CHECKPOINT);
        if (!workflow) throw new Error("No configured image executor is available");
        const submitted = await submitComfyWorkflow(env, workflow);
        if (submitted.error) throw new Error("FLUX failed and ComfyUI fallback could not accept the workflow");
        output = { executor: "comfyui", fallbackFrom: "cloudflare-workers-ai", ...submitted };
      }
    } else if (validation.toolId === "comfyui.status") {
      const history = await getComfyHistory(env, validation.input.promptId);
      if (history.error) throw new Error("ComfyUI status check failed");
      output = { executor: "comfyui", ...history };
    } else if (validation.toolId === "comfyui.generate") {
      const workflow = buildComfyTxt2ImgWorkflow(validation.input.prompt, env.COMFYUI_CHECKPOINT);
      const submitted = await submitComfyWorkflow(env, workflow);
      if (submitted.error) throw new Error("ComfyUI submission failed");
      output = { executor: "comfyui", ...submitted };
    }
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
