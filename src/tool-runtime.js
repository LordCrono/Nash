import { isNashCheckpointTruncatedMarker } from "./checkpoints.js";
import { canAdvanceMission, getNextMissionStep, hasMissionEvidence, isMissionStepCountValid, isRecordedMissionStepCompleted, withMissionStepAuthorship } from "./mission-sequencer.js";
import { fetchAuthorizedNetwork } from "./network.js";
import { buildComfyTxt2ImgWorkflow, getComfyHistory, submitComfyWorkflow } from "./comfyui.js";
import { transcribeAsset, synthesizeSpeech, createRealtimeVoiceSession } from "./audio.js";
import { listAssets, readAsset, readAssetText, convertTextAsset, removeAsset, putAsset, putTextAsset, updateTextAsset, normalizeAssetName, normalizeAssetMime } from "./assets.js";
import { googleToolStatus, searchGoogleGmail, searchGoogleDrive } from "./google-tools.js";
import { buildForceDeltaPlan } from "./force-delta.js";
import { buildSingularityPlan } from "./singularity.js";
import { inspectRepository, evaluateStudyReport } from "./evolver.js";
import { runIsolatedJavaScript, validateSandboxCode } from "./sandbox.js";
import { classifyDurableTaskFailure } from "./durable-task-policy.js";

const MAX_COMMAND_CHARS = 4000;

export const TOOL_CONTRACT_VERSION = 1;

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

// Mission checkpoints are small durable markers (the 8 KB tool-run record
// and the checkpoint compaction rules only keep tiny structured values), so a
// raw tool output — e.g. a 10-field Delta plan — would be replaced wholesale
// by a truncation marker and the checkpoint would lose what the step
// produced. Keep a compact structured summary instead: at most 4 short
// scalar identity fields, no nested values, no credential-bearing keys.
// The full output stays in the tool-run record; the summary keeps the
// checkpoint (and mission resume, which reads step outputs from it) useful.
const CHECKPOINT_SUMMARY_SENSITIVE_KEY = /(?:datauri|binary|audioBytes|secret|password|credential|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization)/i;

function summarizeMissionStepOutput(output) {
  if (!isRecord(output)) return output;
  const summary = {};
  for (const [key, value] of Object.entries(output)) {
    if (Object.keys(summary).length >= 4) break;
    if (CHECKPOINT_SUMMARY_SENSITIVE_KEY.test(key)) continue;
    if (typeof value === "string" && value.length <= 100) summary[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) summary[key] = value;
    else if (typeof value === "boolean") summary[key] = value;
  }
  return summary;
}

export function resolveMissionReferences(value, results) {
  if (Array.isArray(value)) return value.map(item => resolveMissionReferences(item, results));
  if (!isRecord(value)) return value;
  if (Object.keys(value).length === 1 && typeof value.$ref === "string") {
    const match = value.$ref.match(/^steps\.(0|[1-7])\.(runId|status|output(?:\.[A-Za-z0-9_-]+)*)$/);
    if (!match) throw new Error("Referência de etapa inválida.");
    const index = Number(match[1]);
    if (index >= results.length) throw new Error("A missão tentou usar uma etapa que ainda não foi concluída.");
    let resolved = results[index];
    if (isNashCheckpointTruncatedMarker(resolved)) throw new Error("O resultado da etapa foi truncado e não pode ser usado como referência.");
    for (const key of match[2].split(".")) {
      if (!resolved || typeof resolved !== "object" || !Object.prototype.hasOwnProperty.call(resolved, key)) throw new Error("A referência da etapa não existe no resultado anterior.");
      resolved = resolved[key];
      if (isNashCheckpointTruncatedMarker(resolved)) throw new Error("O resultado da etapa foi truncado e não pode ser usado como referência.");
    }
    return resolved;
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveMissionReferences(item, results)]));
}


export function validateToolRequest(value) {
  if (!isRecord(value) || typeof value.toolId !== "string" ||
      !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(value.toolId) ||
      !isRecord(value.input || {})) {
    return { valid: false, error: "Contrato de execução inválido." };
  }
  const input = value.input || {};
  const maxInputBytes = value.toolId === "video.submit" ? 52000 : value.toolId === "mission.run" ? 16000 : 6000;
  if (JSON.stringify(input).length > maxInputBytes) return { valid: false, error: "Entrada acima do limite permitido para esta ferramenta." };
  if (value.toolId === "singularity.plan") {
    if (Object.keys(input).some(key => !["objective", "tasks"].includes(key)) || typeof input.objective !== "string" || !input.objective.trim() || input.objective.length > 2000 || !Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > 20) {
      return { valid: false, error: "singularity.plan exige objective e de 1 a 20 tarefas para priorização." };
    }
  } else if (value.toolId === "core.plan") {
    if (typeof input.command !== "string" || !input.command.trim() || input.command.length > MAX_COMMAND_CHARS) {
      return { valid: false, error: "core.plan exige command com até 4.000 caracteres." };
    }
  } else if (value.toolId === "delta.plan") {
    if (Object.keys(input).some(key => !["mode", "objective"].includes(key)) || !["direct", "reverse", "inverse"].includes(input.mode) || typeof input.objective !== "string" || !input.objective.trim() || input.objective.length > 500) {
      return { valid: false, error: "delta.plan exige mode direct/reverse/inverse e objective com até 500 caracteres." };
    }
  } else if (value.toolId === "delta.audit") {
    if (Object.keys(input).some(key => key !== "focus") || typeof input.focus !== "string" || !input.focus.trim() || input.focus.length > 500) {
      return { valid: false, error: "delta.audit exige focus com até 500 caracteres." };
    }
  } else if (value.toolId === "compute.inspect") {
    if (Object.keys(input).length) return { valid: false, error: "compute.inspect não aceita parâmetros." };
  } else if (value.toolId === "code.sandbox") {
    if (Object.keys(input).some(key => key !== "code")) return { valid: false, error: "code.sandbox aceita somente o campo code." };
    const sandboxValidation = validateSandboxCode(input.code);
    if (!sandboxValidation.valid) return { valid: false, error: sandboxValidation.error };
  } else if (value.toolId === "network.fetch") {
    if (typeof input.url !== "string" || !input.url.trim() || input.url.length > 2048) return { valid: false, error: "network.fetch exige uma URL HTTP(S) autorizada com até 2.048 caracteres." };
  } else if (value.toolId === "comfyui.status") {
    if (typeof input.promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(input.promptId)) {
      return { valid: false, error: "comfyui.status exige um promptId válido." };
    }
  } else if (value.toolId === "audio.transcribe") {
    if (typeof input.assetId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.assetId)) return { valid: false, error: "audio.transcribe exige o ID de um arquivo de áudio da biblioteca." };
    if (input.confirmed !== true) return { valid: false, error: "O envio do áudio ao provedor externo exige confirmação explícita." };
  } else if (value.toolId === "audio.synthesize") {
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 4000) return { valid: false, error: "audio.synthesize exige texto com até 4.000 caracteres." };
    if (input.confirmed !== true) return { valid: false, error: "O envio do texto ao provedor externo exige confirmação explícita." };
    if (input.voice !== undefined && !["alloy", "echo", "fable", "onyx", "nova", "shimmer"].includes(input.voice)) return { valid: false, error: "Voz de síntese não reconhecida." };
  } else if (value.toolId === "video.submit") {
    if (input.confirmed !== true || !input.workflow || typeof input.workflow !== "object" || Array.isArray(input.workflow) || !Object.keys(input.workflow).length) return { valid: false, error: "video.submit exige workflow e confirmação explícita." };
  } else if (value.toolId === "video.status") {
    if (typeof input.promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(input.promptId)) return { valid: false, error: "video.status exige um promptId válido." };
  } else if (value.toolId === "video.retrieve") {
    if (typeof input.promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(input.promptId) || !isRecord(input.file)) return { valid: false, error: "video.retrieve exige promptId e metadados do arquivo." };
  } else if (value.toolId === "library.upload") {
    if (!normalizeAssetName(input.name) || !normalizeAssetMime(input.mimeType)) return { valid: false, error: "library.upload exige nome e tipo de arquivo permitidos." };
  } else if (value.toolId === "library.writetext") {
    if (Object.keys(input).some(key => !["name", "mimeType", "content"].includes(key)) ||
        !normalizeAssetName(input.name) || !["text/plain", "text/markdown", "text/csv", "application/json"].includes(String(input.mimeType || "").split(";")[0].trim().toLowerCase()) ||
        typeof input.content !== "string" || !input.content.trim() || new TextEncoder().encode(input.content).byteLength > 4000) {
      return { valid: false, error: "library.writetext exige nome, MIME de texto permitido e conteúdo UTF-8 de até 4 KB." };
    }
  } else if (value.toolId === "library.edittext") {
    if (Object.keys(input).some(key => !["assetId", "content", "expectedEtag"].includes(key)) ||
        typeof input.assetId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.assetId) ||
        typeof input.expectedEtag !== "string" || !input.expectedEtag.trim() || input.expectedEtag.length > 200 ||
        typeof input.content !== "string" || !input.content.trim() || new TextEncoder().encode(input.content).byteLength > 4000) {
      return { valid: false, error: "library.edittext exige assetId, expectedEtag e conteúdo UTF-8 de até 4 KB." };
    }
  } else if (value.toolId === "library.converttext") {
    if (Object.keys(input).some(key => !["assetId", "targetMimeType"].includes(key)) ||
        typeof input.assetId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.assetId) ||
        !["text/plain", "text/markdown", "text/csv", "application/json"].includes(String(input.targetMimeType || "").split(";")[0].trim().toLowerCase())) {
      return { valid: false, error: "library.converttext exige assetId e formato de destino textual permitido." };
    }
  } else if (value.toolId === "library.readtext") {
    if (Object.keys(input).some(key => key !== "assetId") || typeof input.assetId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.assetId)) {
      return { valid: false, error: "library.readtext exige o ID válido de um documento." };
    }
  } else if (value.toolId === "library.list") {
    if (input.cursor !== undefined && (typeof input.cursor !== "string" || input.cursor.length > 512)) return { valid: false, error: "Cursor da biblioteca inválido." };
  } else if (value.toolId === "library.read" || value.toolId === "library.delete") {
    if (typeof input.assetId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.assetId)) return { valid: false, error: "A operação exige um ID válido da biblioteca." };
    if (value.toolId === "library.delete" && input.confirmed !== true) return { valid: false, error: "A exclusão exige confirmação explícita." };
  } else if (value.toolId === "voice.realtime" || value.toolId === "google.status") {
    if (Object.keys(input).length) return { valid: false, error: "google.status não aceita parâmetros." };
  } else if (value.toolId === "google.gmail.search" || value.toolId === "google.drive.search") {
    if (typeof input.query !== "string" || !input.query.trim() || input.query.length > 300) return { valid: false, error: "A pesquisa Google exige query com até 300 caracteres." };
  } else if (value.toolId === "tasks.manage") {
    const action = input.action;
    const keys = Object.keys(input);
    if (action === "list") {
      if (keys.some(key => key !== "action")) return { valid: false, error: "tasks.manage list aceita somente action." };
    } else if (action === "create") {
      if (keys.some(key => !["action", "title", "task"].includes(key)) ||
          typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
          typeof input.task !== "string" || !input.task.trim() || input.task.trim().length > 2000) {
        return { valid: false, error: "tasks.manage create exige title e task; limites: 120 e 2.000 caracteres." };
      }
    } else if (action === "cancel" || action === "retry") {
      if (keys.some(key => !["action", "id"].includes(key)) || typeof input.id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)) {
        return { valid: false, error: "tasks.manage cancel/retry exige o ID válido da tarefa." };
      }
    } else return { valid: false, error: "Ação tasks.manage inválida. Use create, list, cancel ou retry." };
  } else if (value.toolId === "mission.run") {
    if (Object.keys(input).some(key => key !== "steps") || !Array.isArray(input.steps) || !isMissionStepCountValid(input.steps.length) || input.steps.some(step => !isRecord(step) || typeof step.toolId !== "string" || !isRecord(step.input || {}))) return { valid: false, error: "mission.run exige de 1 a 8 etapas válidas." };
    const allowed = new Set(["network.fetch", "code.sandbox", "core.plan", "singularity.plan", "delta.plan", "delta.audit", "compute.inspect", "comfyui.status", "comfyui.generate", "video.status", "video.submit", "video.retrieve", "image.generate", "audio.synthesize", "library.list", "library.read", "library.writetext", "library.readtext", "library.edittext", "library.converttext", "google.status", "google.gmail.search", "google.drive.search"]);
    if (input.steps.some(step => !allowed.has(step.toolId))) return { valid: false, error: "A missão contém uma ferramenta não permitida ou ainda não conectada." };
  } else if (value.toolId === "mission.resume") {
    if (Object.keys(input).some(key => key !== "runId") || typeof input.runId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.runId)) {
      return { valid: false, error: "mission.resume exige o ID válido de uma missão anterior." };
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
    if (value.toolId === "image.generate" && input.approvePaidInference !== undefined && typeof input.approvePaidInference !== "boolean") {
      return { valid: false, error: "A autorização de inferência paga deve ser booleana." };
    }
  } else {
    return { valid: false, unsupported: true, error: "Esta ferramenta ainda não possui executor conectado ao despacho central." };
  }
  return { valid: true, toolId: value.toolId, input };
}

function getSupportedImageMimeType(value) {
  if (typeof value !== "string" || !value || value.length > 12000000 ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
    if (bytes.length < 12) return null;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const png = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const webp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    return jpeg ? "image/jpeg" : png ? "image/png" : webp ? "image/webp" : null;
  } catch {
    return null;
  }
}

export function normalizeToolResult({ runId, toolId, status, output = null, error = null, failure = null, startedAt, completedAt }) {
  const result = {
    contractVersion: TOOL_CONTRACT_VERSION,
    runId,
    toolId,
    status,
    output,
    error,
    timestamps: { startedAt, completedAt },
  };
  if (failure && typeof failure.kind === "string" && typeof failure.reason === "string") {
    result.failure = { kind: failure.kind, reason: failure.reason };
  }
  return result;
}

export async function dispatchTool(request, { env, buildNashPlan, probeComputePlan, createId = () => crypto.randomUUID(), onCheckpoint = null, assetBytes = null, resumeState = null }) {
  const validation = validateToolRequest(request);
  const runId = createId();
  const startedAt = new Date().toISOString();
  let missionResumeLease = null;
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
    let dispatchStatus = "completed";
    let dispatchFailure = null;
    if (validation.toolId === "singularity.plan") {
      output = buildSingularityPlan(validation.input);
      if (output.status === "invalid") throw new Error(output.error || "Não foi possível priorizar a missão.");
    }
    else if (validation.toolId === "core.plan") output = buildNashPlan(validation.input.command, env);
    else if (validation.toolId === "delta.plan") output = buildForceDeltaPlan(validation.input);
    else if (validation.toolId === "delta.audit") {
      const audit = await inspectRepository(env, validation.input.focus);
      if (audit.error) throw new Error(audit.error);
      output = {
        engine: "NASH Force Delta",
        mode: "reverse",
        ...audit,
        evaluation: evaluateStudyReport(audit.report),
        executionClaim: "read_only_audit",
      };
    }
    else if (validation.toolId === "compute.inspect") output = await probeComputePlan(env);
    else if (validation.toolId === "code.sandbox") output = await runIsolatedJavaScript(env, validation.input.code);
    else if (validation.toolId === "network.fetch") {
      output = await fetchAuthorizedNetwork(validation.input.url, env);
      if (output.error) throw Object.assign(new Error(output.error), { status: Number(output.status) || 0, retryable: output.retryable === true });
    }
    else if (validation.toolId === "audio.transcribe") {
      output = await transcribeAsset(env, validation.input.assetId);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "audio.synthesize") {
      output = await synthesizeSpeech(env, validation.input.text, validation.input.voice || "alloy");
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "video.submit") {
      const submitted = await submitComfyWorkflow(env, validation.input.workflow);
      if (submitted.error) throw new Error(submitted.error);
      output = { executor: "comfyui-video-workflow", ...submitted };
      if (submitted.state === "failed") dispatchStatus = "failed";
      else if (submitted.state !== "completed") dispatchStatus = "pending";
    } else if (validation.toolId === "video.status") {
      const history = await getComfyHistory(env, validation.input.promptId);
      output = { executor: "comfyui-video-workflow", promptId: validation.input.promptId, ...history };
      if (history.error || history.state === "failed") {
        dispatchStatus = "failed";
        dispatchFailure = history.error
          ? classifyDurableTaskFailure(Object.assign(new Error(history.error), { status: Number(history.status) || 0, retryable: history.retryable === true }))
          : { kind: "permanent", reason: "external_executor_failed" };
      } else if (history.state !== "completed") dispatchStatus = "pending";
    } else if (validation.toolId === "video.retrieve") {
      const history = await getComfyHistory(env, validation.input.promptId);
      if (history.error) throw new Error(history.error);
      const file = history.outputs.find(item => item.filename === validation.input.file.filename && item.subfolder === (validation.input.file.subfolder || "") && item.type === (validation.input.file.type || "output"));
      if (!file) throw new Error("O arquivo não pertence às saídas conhecidas deste workflow.");
      const params = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder, type: file.type });
      output = { executor: "comfyui-video-workflow", promptId: validation.input.promptId, file, downloadPath: "/api/comfyui/output?" + params.toString() };
    } else if (validation.toolId === "library.upload") {
      output = await putAsset(env.NASH_R2, assetBytes, { name: validation.input.name, mimeType: validation.input.mimeType });
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.writetext") {
      output = await putTextAsset(env.NASH_R2, validation.input.content, { name: validation.input.name, mimeType: validation.input.mimeType });
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.edittext") {
      output = await updateTextAsset(env.NASH_R2, validation.input.assetId, validation.input.content, validation.input.expectedEtag);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.converttext") {
      output = await convertTextAsset(env.NASH_R2, validation.input.assetId, validation.input.targetMimeType);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.readtext") {
      output = await readAssetText(env.NASH_R2, validation.input.assetId);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.list") {
      output = await listAssets(env.NASH_R2, validation.input.cursor);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "library.read") {
      const asset = await readAsset(env.NASH_R2, validation.input.assetId);
      if (asset.error) throw new Error(asset.error);
      output = { id: validation.input.assetId, name: asset.name, mimeType: asset.mimeType, size: asset.size, downloadPath: "/api/assets/" + validation.input.assetId };
    } else if (validation.toolId === "library.delete") {
      output = await removeAsset(env.NASH_R2, validation.input.assetId);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "voice.realtime") {
      output = await createRealtimeVoiceSession(env);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "google.status") {
      output = await googleToolStatus(env);
      if (!output.connected) throw Object.assign(new Error(output.reason || "Conta Google não conectada."), { status: Number(output.status) || 0, retryable: output.retryable === true });
    } else if (validation.toolId === "google.gmail.search") {
      output = await searchGoogleGmail(env, validation.input.query);
      if (output.error) throw Object.assign(new Error(output.error), { status: Number(output.status) || 0, retryable: output.retryable === true });
    } else if (validation.toolId === "google.drive.search") {
      output = await searchGoogleDrive(env, validation.input.query);
      if (output.error) throw Object.assign(new Error(output.error), { status: Number(output.status) || 0, retryable: output.retryable === true });
    } else if (validation.toolId === "tasks.manage") {
      if (!env.NASH_MEMORY || typeof env.NASH_MEMORY.get !== "function") throw new Error("Memória persistente indisponível; gerenciador de tarefas bloqueado.");
      const queueStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
      const readQueue = async () => {
        const response = await queueStub.fetch("https://nash-memory.internal/jobs");
        if (!response.ok) throw new Error("Não foi possível consultar a fila de tarefas.");
        return response.json();
      };
      const action = validation.input.action;
      const queue = await readQueue();
      if (action === "list") {
        output = { jobs: (queue.jobs || []).slice(-10).reverse(), version: queue.version };
      } else if (action === "create") {
        const response = await queueStub.fetch("https://nash-memory.internal/jobs", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedVersion: queue.version, task: { title: validation.input.title.trim(), input: validation.input.task.trim() } }),
        });
        const updated = await response.json();
        if (!response.ok) throw new Error(updated.error || "Não foi possível enfileirar a tarefa.");
        output = { queued: true, job: updated.jobs.at(-1), version: updated.version };
      } else {
        const job = (queue.jobs || []).find(item => item.id === validation.input.id);
        if (!job) throw new Error("Tarefa não encontrada.");
        let status;
        if (action === "cancel") {
          if (!["queued", "running", "retrying"].includes(job.status)) throw new Error("Somente tarefas pendentes ou em execução podem ser canceladas.");
          status = "cancelled";
        } else {
          if (job.status !== "failed") throw new Error("Somente tarefas com falha podem ser retomadas.");
          const failureText = JSON.stringify({ error: job.error, checkpoint: job.checkpoint }).toLowerCase();
          if (/quota|cota|allocation|429|rate.?limit/.test(failureText)) throw new Error("Retomada bloqueada: a tarefa falhou por limite de quota. Aguarde a renovação ou ajuste um provedor autorizado.");
          status = "retrying";
        }
        const response = await queueStub.fetch("https://nash-memory.internal/jobs", {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedVersion: queue.version, id: job.id, status }),
        });
        const updated = await response.json();
        if (!response.ok) throw new Error(updated.error || "Não foi possível atualizar a tarefa.");
        output = { job: updated.jobs.find(item => item.id === job.id), version: updated.version };
      }
    } else if (validation.toolId === "mission.run") {
      const results = Array.isArray(resumeState?.results) ? [...resumeState.results] : [];
      const completedSteps = new Set(results
        .filter(item => isRecordedMissionStepCompleted(item))
        .map(item => item.stepIndex));
      for (let index = 0; index < validation.input.steps.length; index++) {
        if (completedSteps.has(index)) continue;
        const states = validation.input.steps.map((_, stepIndex) =>
          completedSteps.has(stepIndex) ? { status: "verified" } : { status: "not_started" });
        const nextStep = getNextMissionStep(states);
        if (nextStep.status !== "execute" || nextStep.nextIndex !== index) {
          dispatchStatus = "failed";
          output = { completed: false, stoppedAt: index, steps: results, reason: "O sequenciador bloqueou um avanço fora de ordem." };
          break;
        }
        const step = validation.input.steps[index];
        if (typeof onCheckpoint === "function") await onCheckpoint(withMissionStepAuthorship({ stage: "step_started", stepIndex: index, totalSteps: validation.input.steps.length, toolId: step.toolId }));
        const resolvedInput = resolveMissionReferences(step.input || {}, results);
        const stepResult = await dispatchTool({ toolId: step.toolId, input: resolvedInput }, { env, buildNashPlan, probeComputePlan, createId });
        const evidenceVerified = stepResult.status === "completed" && hasMissionEvidence(stepResult.output);
        const stepStatus = stepResult.status === "completed" && !evidenceVerified ? "failed" : stepResult.status;
        const evidenceError = stepResult.status === "completed" && !evidenceVerified
          ? { code: "MISSION_EVIDENCE_MISSING", message: "O executor retornou conclusão sem evidência verificável; a missão não avançará." }
          : stepResult.error;
        const nextStates = [...states];
        nextStates[index] = { status: stepStatus === "completed" ? "verified" : stepStatus };
        const canAdvance = stepStatus === "completed" && canAdvanceMission(nextStates, index, evidenceVerified);
        const finalStatus = stepStatus === "completed" && !canAdvance ? "failed" : stepStatus;
        const finalError = finalStatus === "failed" && !evidenceError
          ? { code: "MISSION_SEQUENCE_BLOCKED", message: "A etapa não satisfez os critérios de avanço do sequenciador." }
          : evidenceError;
        const recordedResult = { ...stepResult, status: finalStatus, error: finalError };
        if (finalStatus !== "completed" && stepResult.failure) dispatchFailure = stepResult.failure;
        results.push(withMissionStepAuthorship({ stepIndex: index, ...recordedResult }));
        const keepStatusOutput = ["comfyui.status", "video.status"].includes(step.toolId);
        if (typeof onCheckpoint === "function") await onCheckpoint(withMissionStepAuthorship({
          stage: "step_finished", stepIndex: index, totalSteps: validation.input.steps.length,
          toolId: step.toolId, status: finalStatus, runId: stepResult.runId,
          // Status tools keep the full output: resume needs their promptId.
          // Other steps store the compact structured summary so the checkpoint
          // preserves what the step produced instead of a truncation marker.
          result: ["completed", "pending"].includes(finalStatus) || keepStatusOutput
            ? (keepStatusOutput ? stepResult.output : summarizeMissionStepOutput(stepResult.output))
            : null,
          error: finalError,
        }));
        if (finalStatus === "pending") {
          dispatchStatus = "pending";
          output = { completed: false, pending: true, stoppedAt: index, steps: results, reason: "Uma etapa ainda está em execução. A missão pode ser retomada sem reenviar a operação." };
          break;
        }
        if (finalStatus !== "completed") {
          dispatchStatus = "failed";
          output = { completed: false, stoppedAt: index, steps: results, reason: finalError?.message || "A missão foi interrompida porque uma etapa não foi concluída." };
          break;
        }
        completedSteps.add(index);
      }
      if (!output) output = { completed: true, steps: results };
    } else if (validation.toolId === "mission.resume") {
      if (!env.NASH_MEMORY || typeof env.NASH_MEMORY.get !== "function") throw new Error("Memória persistente indisponível; retomada bloqueada.");
      const memoryStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
      const historyResponse = await memoryStub.fetch("https://nash-memory.internal/tool-runs");
      if (!historyResponse.ok) throw new Error("Não foi possível consultar o histórico de missões.");
      let history = await historyResponse.json();
      let requestedRun = history.runs?.find(item => item.runId === validation.input.runId);
      if (!requestedRun) throw new Error("A missão original não foi encontrada.");
      const findRootMission = record => {
        let current = record;
        const visited = new Set();
        while (current?.toolId === "mission.resume" && typeof current.input?.runId === "string" && !visited.has(current.runId)) {
          visited.add(current.runId);
          current = history.runs.find(item => item.runId === current.input.runId);
        }
        return current?.toolId === "mission.run" ? current : null;
      };
      let rootRun = findRootMission(requestedRun);
      if (!rootRun) throw new Error("O registro não pertence a uma missão recuperável.");
      const leaseId = crypto.randomUUID();
      const leaseResponse = await memoryStub.fetch("https://nash-memory.internal/tool-runs/lease", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rootRunId: rootRun.runId, leaseId, ttlMs: 300000 }),
      });
      const leaseBody = await leaseResponse.json().catch(() => ({}));
      if (!leaseResponse.ok || leaseBody.claimed !== true) {
        throw new Error("Esta missão já está sendo retomada por outra execução. Aguarde a lease expirar e tente novamente.");
      }
      missionResumeLease = { memoryStub, rootRunId: rootRun.runId, leaseId };
      // The first history read can race with a previous resume finishing and
      // releasing its lease. Re-read after acquiring the lease so this worker
      // never resumes from a snapshot captured before the previous checkpoint.
      const refreshedHistoryResponse = await memoryStub.fetch("https://nash-memory.internal/tool-runs");
      if (!refreshedHistoryResponse.ok) throw new Error("Não foi possível atualizar o histórico após adquirir a proteção da missão.");
      history = await refreshedHistoryResponse.json();
      requestedRun = history.runs?.find(item => item.runId === validation.input.runId);
      if (!requestedRun) throw new Error("A referência da missão não está mais disponível no histórico atualizado.");
      rootRun = findRootMission(requestedRun);
      if (!rootRun || rootRun.runId !== missionResumeLease.rootRunId) {
        throw new Error("A missão mudou durante a aquisição da proteção; a retomada foi bloqueada.");
      }
      const continuationRuns = (history.runs || []).filter(item =>
        item.runId !== runId &&
        item.toolId === "mission.resume" &&
        findRootMission(item)?.runId === rootRun.runId);
      const latestContinuation = continuationRuns.at(-1);
      const stateRecord = latestContinuation || requestedRun;
      const originalSteps = rootRun.input?.steps;
      if (!Array.isArray(originalSteps) || !isMissionStepCountValid(originalSteps.length)) throw new Error("O registro original não contém uma missão recuperável.");
      const latestCheckpointByStep = new Map();
      for (const record of [rootRun, ...continuationRuns]) {
        for (const checkpoint of record.checkpoints || []) {
          if (Number.isInteger(checkpoint.stepIndex)) latestCheckpointByStep.set(checkpoint.stepIndex, checkpoint);
        }
      }
      const completed = new Set(Array.from(latestCheckpointByStep.values())
        .filter(item => isRecordedMissionStepCompleted(item))
        .map(item => item.stepIndex));
      const nextIndex = originalSteps.findIndex((step, index) => !completed.has(index));
      if (nextIndex < 0) {
        output = { completed: true, parentRunId: rootRun.runId, resumedFromStep: originalSteps.length, message: "Todas as etapas já estavam concluídas." };
      } else {
        const staleRunning = stateRecord.status === "running" && Date.now() - Date.parse(stateRecord.timestamps?.startedAt || "") > 120000;
        if (!["failed", "pending"].includes(stateRecord.status) && !staleRunning) throw new Error("Só é possível retomar uma missão pendente, falha ou interrompida há mais de 2 minutos.");
        const restoredResults = [];
        for (const item of latestCheckpointByStep.values()) {
          if (isRecordedMissionStepCompleted(item) && Number.isInteger(item.stepIndex)) {
            restoredResults[item.stepIndex] = { stepIndex: item.stepIndex, runId: item.runId || null, status: "completed", output: item.result ?? null, error: null };
          }
        }
        const resumeSteps = originalSteps.map(step => ({ ...step, input: { ...(step.input || {}) } }));
        const pendingCheckpoint = latestCheckpointByStep.get(nextIndex);
        const pendingToolId = resumeSteps[nextIndex]?.toolId;
        const generationTools = new Set(["image.generate", "comfyui.generate", "video.submit"]);
        const nonIdempotentTools = new Set(["audio.transcribe", "audio.synthesize", "voice.realtime", "library.writetext", "library.edittext", "library.converttext"]);
        if (generationTools.has(pendingToolId)) {
          const promptId = pendingCheckpoint?.result?.promptId;
          const isConfirmedPendingSubmit = pendingCheckpoint?.status === "pending" && pendingCheckpoint.toolId === pendingToolId;
          const isResumedStatusCheck = ["comfyui.status", "video.status"].includes(pendingCheckpoint?.toolId);
          if ((!isConfirmedPendingSubmit && !isResumedStatusCheck) || typeof promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(promptId)) {
            throw new Error("A geração anterior não possui promptId confirmado. O NASH não reenviará a geração automaticamente para evitar cobrança ou duplicação; verifique o executor antes de iniciar uma nova missão.");
          }
          resumeSteps[nextIndex] = {
            toolId: pendingToolId === "video.submit" ? "video.status" : "comfyui.status",
            input: { promptId },
          };
        } else if (nonIdempotentTools.has(pendingToolId)) {
          throw new Error("A etapa pode gerar cobrança ou alterar estado externo e não possui chave de idempotência. A retomada automática foi bloqueada para evitar repetição.");
        } else if (pendingCheckpoint?.status === "pending" && !["comfyui.status", "video.status"].includes(pendingToolId)) {
          throw new Error("A etapa pendente não possui uma consulta idempotente. A retomada automática foi bloqueada.");
        }
        const persistResumedCheckpoint = async checkpoint => {
          const resumedStep = resumeSteps[checkpoint.stepIndex];
          const promptId = ["comfyui.status", "video.status"].includes(resumedStep?.toolId)
            ? resumedStep.input?.promptId
            : null;
          const checkpointToPersist = checkpoint.stage === "step_started" && promptId
            ? { ...checkpoint, result: { promptId } }
            : checkpoint;
          const renewed = await memoryStub.fetch("https://nash-memory.internal/tool-runs/lease", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ rootRunId: rootRun.runId, leaseId, ttlMs: 300000 }),
          });
          const renewal = await renewed.json().catch(() => ({}));
          if (!renewed.ok || renewal.claimed !== true) throw new Error("A proteção contra retomada concorrente expirou; a missão foi interrompida com segurança.");
          if (typeof onCheckpoint === "function") {
            await onCheckpoint({ ...checkpointToPersist, stepIndex: checkpoint.stepIndex, totalSteps: originalSteps.length });
          }
        };
        const resumed = await dispatchTool({ toolId: "mission.run", input: { steps: resumeSteps } }, {
          env, buildNashPlan, probeComputePlan, createId, resumeState: { results: restoredResults },
          onCheckpoint: persistResumedCheckpoint,
        });
        if (resumed.status === "pending") dispatchStatus = "pending";
        else if (resumed.status !== "completed") {
          dispatchStatus = "failed";
          dispatchFailure = resumed.failure || null;
        }
        output = { parentRunId: rootRun.runId, resumedFromStep: nextIndex, totalSteps: originalSteps.length, ...resumed };
      }
    }
    else if (validation.toolId === "image.generate") {
      const engine = validation.input.engine || "auto";
      const prompt = validation.input.prompt.trim();
      let comfyFailure = null;
      if (engine === "auto") {
        const workflow = buildComfyTxt2ImgWorkflow(prompt, env.COMFYUI_CHECKPOINT);
        if (workflow) {
          const submitted = await submitComfyWorkflow(env, workflow);
          if (!submitted.error) {
            output = { executor: "comfyui", ...submitted };
            if (submitted.state === "failed") dispatchStatus = "failed";
            else if (submitted.state !== "completed") dispatchStatus = "pending";
          } else {
            comfyFailure = submitted.error;
          }
        } else {
          comfyFailure = "Nenhum executor ComfyUI está configurado.";
        }
      }
      if (!output) {
        if (!env.AI || typeof env.AI.run !== "function") {
          throw new Error(comfyFailure || "Nenhum executor de imagem está disponível.");
        }
        if (validation.input.approvePaidInference !== true) {
          throw Object.assign(new Error("ComfyUI não aceitou o workflow. O fallback FLUX/Workers AI pode gerar cobrança conforme o plano e a cota; autorize esta imagem para continuar."), {
            code: "PAID_INFERENCE_CONSENT_REQUIRED",
          });
        }
        const generated = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps: 4 });
        const mimeType = getSupportedImageMimeType(generated?.image);
        if (!mimeType) throw new Error("FLUX não retornou uma imagem válida.");
        output = {
          executor: "cloudflare-workers-ai",
          model: "@cf/black-forest-labs/flux-1-schnell",
          mimeType,
          dataUri: "data:" + mimeType + ";base64," + generated.image,
          ...(comfyFailure ? { fallbackFrom: "comfyui", fallbackReason: comfyFailure } : {}),
        };
      }
    } else if (validation.toolId === "comfyui.status") {
      const history = await getComfyHistory(env, validation.input.promptId);
      output = { executor: "comfyui", promptId: validation.input.promptId, ...history };
      if (history.error || history.state === "failed") {
        dispatchStatus = "failed";
        dispatchFailure = history.error
          ? classifyDurableTaskFailure(Object.assign(new Error(history.error), { status: Number(history.status) || 0, retryable: history.retryable === true }))
          : { kind: "permanent", reason: "external_executor_failed" };
      } else if (history.state !== "completed") dispatchStatus = "pending";
    } else if (validation.toolId === "comfyui.generate") {
      const workflow = buildComfyTxt2ImgWorkflow(validation.input.prompt, env.COMFYUI_CHECKPOINT);
      const submitted = await submitComfyWorkflow(env, workflow);
      if (submitted.error) throw new Error("ComfyUI submission failed");
      output = { executor: "comfyui", ...submitted };
      if (submitted.state === "failed") dispatchStatus = "failed";
      else if (submitted.state !== "completed") dispatchStatus = "pending";
    }
    if (missionResumeLease) {
      try {
        await missionResumeLease.memoryStub.fetch("https://nash-memory.internal/tool-runs/lease", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rootRunId: missionResumeLease.rootRunId, leaseId: missionResumeLease.leaseId }),
        });
      } catch {}
      missionResumeLease = null;
    }
    return normalizeToolResult({
      runId, toolId: validation.toolId, status: dispatchStatus, output, failure: dispatchFailure,
      startedAt, completedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (missionResumeLease) {
      try {
        await missionResumeLease.memoryStub.fetch("https://nash-memory.internal/tool-runs/lease", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rootRunId: missionResumeLease.rootRunId, leaseId: missionResumeLease.leaseId }),
        });
      } catch {}
    }
    if (error?.code === "PAID_INFERENCE_CONSENT_REQUIRED") {
      return normalizeToolResult({
        runId, toolId: validation.toolId, status: "blocked",
        error: { code: "PAID_INFERENCE_CONSENT_REQUIRED", message: error.message },
        startedAt, completedAt: new Date().toISOString(),
      });
    }
    const failure = classifyDurableTaskFailure(error);
    return normalizeToolResult({
      runId, toolId: validation.toolId, status: "failed",
      error: { code: "EXECUTOR_FAILED", message: "O executor falhou. Nenhum resultado foi confirmado." },
      failure,
      startedAt, completedAt: new Date().toISOString(),
    });
  }
}
