import { fetchAuthorizedNetwork } from "./network.js";
import { buildComfyTxt2ImgWorkflow, getComfyHistory, submitComfyWorkflow } from "./comfyui.js";
import { transcribeAsset, synthesizeSpeech, createRealtimeVoiceSession } from "./audio.js";
import { listAssets, readAsset, readAssetText, convertTextAsset, removeAsset, putAsset, putTextAsset, updateTextAsset, normalizeAssetName, normalizeAssetMime } from "./assets.js";
import { googleToolStatus, searchGoogleGmail, searchGoogleDrive } from "./google-tools.js";
import { buildForceDeltaPlan } from "./force-delta.js";
import { inspectRepository, evaluateStudyReport } from "./evolver.js";

const MAX_COMMAND_CHARS = 4000;

export const TOOL_CONTRACT_VERSION = 1;

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
function resolveMissionReferences(value, results) {
  if (Array.isArray(value)) return value.map(item => resolveMissionReferences(item, results));
  if (!isRecord(value)) return value;
  if (Object.keys(value).length === 1 && typeof value.$ref === "string") {
    const match = value.$ref.match(/^steps\.(0|[1-7])\.(runId|status|output(?:\.[A-Za-z0-9_-]+)*)$/);
    if (!match) throw new Error("Referência de etapa inválida.");
    const index = Number(match[1]);
    if (index >= results.length) throw new Error("A missão tentou usar uma etapa que ainda não foi concluída.");
    let resolved = results[index];
    for (const key of match[2].split(".")) {
      if (!resolved || typeof resolved !== "object" || !Object.prototype.hasOwnProperty.call(resolved, key)) throw new Error("A referência da etapa não existe no resultado anterior.");
      resolved = resolved[key];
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
  if (value.toolId === "core.plan") {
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
  } else if (value.toolId === "schedules.manage") {
    const action = input.action;
    const keys = Object.keys(input);
    if (action === "list") {
      if (keys.some(key => key !== "action")) return { valid: false, error: "schedules.manage list aceita somente action." };
    } else if (action === "create") {
      if (keys.some(key => !["action", "title", "task", "intervalMs"].includes(key)) ||
          typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
          typeof input.task !== "string" || !input.task.trim() || input.task.trim().length > 2000 ||
          !Number.isSafeInteger(input.intervalMs) || input.intervalMs < 900000 || input.intervalMs > 2592000000) {
        return { valid: false, error: "schedules.manage create exige title, task e intervalo entre 15 minutos e 30 dias." };
      }
    } else if (action === "disable") {
      if (keys.some(key => !["action", "id"].includes(key)) || typeof input.id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)) {
        return { valid: false, error: "schedules.manage disable exige o ID válido do agendamento." };
      }
    } else return { valid: false, error: "Ação schedules.manage inválida. Use list, create ou disable." };
  } else if (value.toolId === "notifications.manage") {
    const action = input.action;
    const keys = Object.keys(input);
    if (action === "list" || action === "mark_all_read") {
      if (keys.some(key => key !== "action")) return { valid: false, error: "notifications.manage aceita somente action para esta operação." };
    } else if (action === "mark_read") {
      if (keys.some(key => !["action", "id"].includes(key)) || typeof input.id !== "string" ||
          !/^[a-f0-9-]{16,64}$/i.test(input.id)) {
        return { valid: false, error: "notifications.manage mark_read exige o ID válido da notificação." };
      }
    } else return { valid: false, error: "Ação notifications.manage inválida. Use list, mark_read ou mark_all_read." };
  } else if (value.toolId === "mission.run") {
    if (Object.keys(input).some(key => key !== "steps") || !Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 8 || input.steps.some(step => !isRecord(step) || typeof step.toolId !== "string" || !isRecord(step.input || {}))) return { valid: false, error: "mission.run exige de 1 a 8 etapas válidas." };
    const allowed = new Set(["network.fetch", "core.plan", "delta.plan", "delta.audit", "compute.inspect", "image.generate", "comfyui.generate", "comfyui.status", "voice.realtime", "audio.transcribe", "audio.synthesize", "video.submit", "video.status", "video.retrieve", "library.list", "library.read", "library.writetext", "library.readtext", "library.edittext", "library.converttext", "google.status", "google.gmail.search", "google.drive.search"]);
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

export async function dispatchTool(request, { env, buildNashPlan, probeComputePlan, createId = () => crypto.randomUUID(), onCheckpoint = null, assetBytes = null }) {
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
    let dispatchStatus = "completed";
    if (validation.toolId === "core.plan") output = buildNashPlan(validation.input.command, env);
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
    else if (validation.toolId === "network.fetch") {
      output = await fetchAuthorizedNetwork(validation.input.url, env);
      if (output.error) throw new Error(output.error);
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
    } else if (validation.toolId === "video.status") {
      const history = await getComfyHistory(env, validation.input.promptId);
      if (history.error) throw new Error(history.error);
      output = { executor: "comfyui-video-workflow", ...history };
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
      if (!output.connected) throw new Error(output.reason || "Conta Google não conectada.");
    } else if (validation.toolId === "google.gmail.search") {
      output = await searchGoogleGmail(env, validation.input.query);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "google.drive.search") {
      output = await searchGoogleDrive(env, validation.input.query);
      if (output.error) throw new Error(output.error);
    } else if (validation.toolId === "schedules.manage") {
      if (!env.NASH_MEMORY || typeof env.NASH_MEMORY.get !== "function") throw new Error("Memória persistente indisponível; agenda bloqueada.");
      const scheduleStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
      const readSchedules = async () => {
        const response = await scheduleStub.fetch("https://nash-memory.internal/schedules");
        if (!response.ok) throw new Error("Não foi possível consultar a agenda.");
        return response.json();
      };
      const action = validation.input.action;
      const schedules = await readSchedules();
      if (action === "list") {
        output = { schedules: (schedules.schedules || []).slice(-10).reverse(), version: schedules.version };
      } else if (action === "create") {
        const response = await scheduleStub.fetch("https://nash-memory.internal/schedules", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedVersion: schedules.version, schedule: {
            title: validation.input.title.trim(), input: validation.input.task.trim(), intervalMs: validation.input.intervalMs,
          } }),
        });
        const updated = await response.json();
        if (!response.ok) throw new Error(updated.error || "Não foi possível criar o agendamento.");
        output = { created: true, schedule: updated.schedules.at(-1), version: updated.version };
      } else {
        const schedule = (schedules.schedules || []).find(item => item.id === validation.input.id);
        if (!schedule) throw new Error("Agendamento não encontrado.");
        if (!schedule.enabled) throw new Error("Este agendamento já está desativado.");
        const response = await scheduleStub.fetch("https://nash-memory.internal/schedules", {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedVersion: schedules.version, id: schedule.id, enabled: false }),
        });
        const updated = await response.json();
        if (!response.ok) throw new Error(updated.error || "Não foi possível desativar o agendamento.");
        output = { disabled: true, schedule: updated.schedules.find(item => item.id === schedule.id), version: updated.version };
      }
    } else if (validation.toolId === "notifications.manage") {
      if (!env.NASH_MEMORY || typeof env.NASH_MEMORY.get !== "function") throw new Error("Memória persistente indisponível; notificações bloqueadas.");
      const notificationStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
      const readNotifications = async () => {
        const response = await notificationStub.fetch("https://nash-memory.internal/notifications");
        if (!response.ok) throw new Error("Não foi possível consultar as notificações.");
        return response.json();
      };
      const notifications = await readNotifications();
      if (validation.input.action === "list") {
        output = { notifications: (notifications.notifications || []).slice(-20).reverse(), unreadCount: notifications.unreadCount, version: notifications.version };
      } else {
        const body = {
          expectedVersion: notifications.version,
          ...(validation.input.action === "mark_all_read" ? { all: true } : { id: validation.input.id }),
        };
        const response = await notificationStub.fetch("https://nash-memory.internal/notifications", {
          method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        });
        const updated = await response.json();
        if (!response.ok) throw new Error(updated.error || "Não foi possível atualizar a notificação.");
        output = { updated: true, unreadCount: updated.unreadCount, version: updated.version };
      }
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
      const results = [];
      for (let index = 0; index < validation.input.steps.length; index++) {
        const step = validation.input.steps[index];
        if (typeof onCheckpoint === "function") await onCheckpoint({ stage: "step_started", stepIndex: index, totalSteps: validation.input.steps.length, toolId: step.toolId });
        const resolvedInput = resolveMissionReferences(step.input || {}, results);
        const stepResult = await dispatchTool({ toolId: step.toolId, input: resolvedInput }, { env, buildNashPlan, probeComputePlan, createId });
        results.push({ stepIndex: index, ...stepResult });
        if (typeof onCheckpoint === "function") await onCheckpoint({ stage: "step_finished", stepIndex: index, totalSteps: validation.input.steps.length, toolId: step.toolId, status: stepResult.status, result: stepResult.status === "completed" ? stepResult.output : null, error: stepResult.error });
        if (stepResult.status !== "completed") {
          dispatchStatus = "failed";
          output = { completed: false, stoppedAt: index, steps: results, reason: "A missão foi interrompida porque uma etapa não foi concluída." };
          break;
        }
      }
      if (!output) output = { completed: true, steps: results };
    } else if (validation.toolId === "mission.resume") {
      if (!env.NASH_MEMORY || typeof env.NASH_MEMORY.get !== "function") throw new Error("Memória persistente indisponível; retomada bloqueada.");
      const memoryStub = env.NASH_MEMORY.get(env.NASH_MEMORY.idFromName("nash-owner-memory"));
      const historyResponse = await memoryStub.fetch("https://nash-memory.internal/tool-runs");
      if (!historyResponse.ok) throw new Error("Não foi possível consultar o histórico de missões.");
      const history = await historyResponse.json();
      const previous = history.runs?.find(item => item.runId === validation.input.runId);
      if (!previous || previous.toolId !== "mission.run") throw new Error("A missão original não foi encontrada.");
      const staleRunning = previous.status === "running" && Date.now() - Date.parse(previous.timestamps?.startedAt || "") > 120000;
      if (previous.status !== "failed" && !staleRunning) throw new Error("Só é possível retomar uma missão falha ou interrompida há mais de 2 minutos.");
      const originalSteps = previous.input?.steps;
      if (!Array.isArray(originalSteps) || !originalSteps.length || originalSteps.length > 3) throw new Error("O registro original não contém uma missão recuperável.");
      const completed = new Set((previous.checkpoints || [])
        .filter(item => item.stage === "step_finished" && item.status === "completed")
        .map(item => item.stepIndex));
      const nextIndex = originalSteps.findIndex((step, index) => !completed.has(index));
      if (nextIndex < 0) {
        output = { completed: true, parentRunId: previous.runId, resumedFromStep: originalSteps.length, message: "Todas as etapas já estavam concluídas." };
      } else {
        const remainingSteps = originalSteps.slice(nextIndex);
        const resumed = await dispatchTool({ toolId: "mission.run", input: { steps: remainingSteps } }, {
          env, buildNashPlan, probeComputePlan, createId,
          onCheckpoint: typeof onCheckpoint === "function" ? checkpoint => onCheckpoint({ ...checkpoint, stepIndex: checkpoint.stepIndex + nextIndex, totalSteps: originalSteps.length }) : null,
        });
        if (resumed.status !== "completed") dispatchStatus = "failed";
        output = { parentRunId: previous.runId, resumedFromStep: nextIndex, totalSteps: originalSteps.length, ...resumed };
      }
    }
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
      runId, toolId: validation.toolId, status: dispatchStatus, output,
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
