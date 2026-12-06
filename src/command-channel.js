/* NASH — Canal de comando Vesper → Nash (command-channel v1).
 *
 * Quem comanda: Vesper (Muse), source "vesper". O usuário (Havoc) NÃO usa
 * este canal: ele usa a sessão do navegador (/api/chat, /api/tools/execute).
 *
 * Por que um canal novo, e não /api/command:
 * - /api/command JÁ EXISTE em src/index.js (~linha 2615, base 3a3b518): é o
 *   roteador de comandos de chat, autenticado por sessão de navegador
 *   (cookie nash_session) e com exigência de mesma origem (sameOrigin).
 *   Reutilizá-lo para um chamador servidor-a-servidor quebraria o chat
 *   ou o canal — um precisa de cookie+origem, o outro de Bearer token.
 * - /api/control/* JÁ EXISTE como namespace de controle
 *   (/api/control/preview-deploy). O canal vive nele:
 *   POST /api/control/command, GET /api/control/command/:id,
 *   POST /api/control/command/:id/cancel.
 *
 * O que este módulo FAZ e o que ele NÃO faz:
 * - FAZ: autenticação por Bearer token (NASH_COMMAND_TOKEN), validação do
 *   comando, idempotência, gating por allowlist e por aprovação, registro
 *   de auditoria. NÃO executa ferramentas diretamente: delega tudo a
 *   dispatchTool({ toolId: "mission.run" }) — o mesmo despacho central de
 *   /api/tools/execute. Nenhuma ferramenta nova é criada aqui.
 * - NÃO cria segredo, NÃO mescla PR, NÃO dispara deploy, NÃO altera
 *   produção. As travas existentes (validateToolRequest, mission.run,
 *   confirmed/approvePaidInference, lease de retomada) continuam valendo:
 *   o canal só as alcança, nunca as contorna.
 *
 * Dependências injetadas (o módulo é puro e testável sem Worker):
 * - store: { findByIdempotencyKey, findByCommandId, save } — na fiação
 *   real, é o NashMemory DO via /tool-runs (mesmo histórico de
 *   /api/tools/runs); nos testes, um Map em memória.
 * - dispatch: ({ steps, missionRunId, onCheckpoint }) => resultado do
 *   dispatchTool mission.run — na fiação real, envolve dispatchTool com
 *   createId fixo e coleta de checkpoints; nos testes, um fake.
 * - rateLimiter: { limit(key) } — na fiação real, env.LOGIN_RATE_LIMITER.
 * - redactSecrets: função opcional; na fiação real, a de ./evolver.js.
 *   Sem ela, cai num detector local conservador (containsLikelySecret).
 * - createId: () => crypto.randomUUID() por padrão.
 *
 * Compatibilidade: Workers (sem imports Node, sem crypto de Node) e Node
 * >= 20 para os testes. Nenhum segredo é logado, devolvido ou persistido
 * por este módulo: o registro de auditoria guarda source, task (texto do
 * comando, já verificado), toolIds das etapas e status — nunca o token.
 */

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

export const COMMAND_CHANNEL_VERSION = 1;
export const COMMAND_SOURCE = "vesper";
export const MAX_COMMAND_TASK_CHARS = 4000;
export const MAX_COMMAND_BODY_BYTES = 20000;
export const MAX_MISSION_STEPS = 8;
export const MIN_COMMAND_TOKEN_LENGTH = 32;

/* Allowlist de mission.run — ESPELHO EXATO da allowlist vigente na branch
 * (src/tool-runtime.js, head ed7c1fd7, 19 → 23 ferramentas). NÃO ampliar
 * aqui: qualquer divergência é bug, e mission.run revalida no despacho
 * (defesa em profundidade). Se a allowlist da branch mudar, esta lista
 * DEVE mudar junto — o teste "allowlist espelha a branch" trava isso. */
export const MISSION_ALLOWLIST = Object.freeze([
  "network.fetch",
  "code.sandbox",
  "core.plan",
  "singularity.plan",
  "delta.plan",
  "delta.audit",
  "compute.inspect",
  "comfyui.status",
  "comfyui.generate",
  "video.status",
  "video.submit",
  "video.retrieve",
  "image.generate",
  "audio.synthesize",
  "library.list",
  "library.read",
  "library.writetext",
  "library.readtext",
  "library.edittext",
  "library.converttext",
  "google.status",
  "google.gmail.search",
  "google.drive.search",
]);

/* Somente leitura: liberadas com approveExecution=false. */
export const READ_ONLY_MISSION_TOOLS = Object.freeze([
  "network.fetch",
  "core.plan",
  "singularity.plan",
  "delta.plan",
  "delta.audit",
  "compute.inspect",
  "comfyui.status",
  "video.status",
  "video.retrieve",
  "library.list",
  "library.read",
  "library.readtext",
  "google.status",
  "google.gmail.search",
  "google.drive.search",
]);

/* Escrita/efeito externo: exigem approveExecution=true. Nenhuma delas é
 * destrutiva irreversível (library.delete NÃO está na allowlist de missão;
 * merge de PR, deploy e escrita de segredo não são ferramentas). */
export const MUTATING_MISSION_TOOLS = Object.freeze([
  "code.sandbox",
  "library.writetext",
  "library.edittext",
  "library.converttext",
  "comfyui.generate",
  "video.submit",
  "image.generate",
  "audio.synthesize",
]);

/* Ferramentas que, ALÉM de approveExecution=true, exigem um flag de
 * confirmação explícito na etapa E uma referência de aprovação humana
 * (humanApprovalRef) no comando. O canal NUNCA preenche esses flags: eles
 * só existem quando Havoc já aprovou aquela ação específica no chat, e a
 * Vesper apenas os repassa com a referência. Sem o flag, o passo retorna
 * "blocked_confirmation" e NADA é executado. */
export const CONFIRMATION_REQUIRED_TOOLS = Object.freeze({
  "comfyui.generate": "confirmed",
  "video.submit": "confirmed",
  "audio.synthesize": "confirmed",
  "image.generate": "approvePaidInference",
});

export const COMMAND_STATUSES = Object.freeze([
  "queued",
  "running",
  "completed",
  "pending",
  "failed",
  "cancelled",
  "blocked",
]);

const TOOL_ID_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const COMMAND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KNOWN_COMMAND_KEYS = new Set([
  "source",
  "task",
  "steps",
  "idempotencyKey",
  "approveExecution",
  "humanApprovalRef",
]);

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

// ---------------------------------------------------------------------------
// Comparação em tempo constante + autenticação por token
// ---------------------------------------------------------------------------

/* Mesmo algoritmo de safeEqual() de src/index.js: percorre todos os bytes
 * mesmo quando já houve diferença, para não vazar a posição do erro. */
export function safeEqualStrings(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* Verifica o header Authorization contra o token esperado.
 * - Token esperado ausente ou curto (< 32): canal não configurado (503).
 *   O token é criado pelo dono DEPOIS, fora do código (ver ESPECIFICACAO).
 * - Header ausente, malformado ou diferente: 401. Não distingue os casos.
 * Nunca devolve o token, nem parte dele. */
export function verifyCommandToken(authorizationHeader, expectedToken) {
  if (typeof expectedToken !== "string" || expectedToken.length < MIN_COMMAND_TOKEN_LENGTH) {
    return { ok: false, status: 503, code: "COMMAND_CHANNEL_NOT_CONFIGURED", error: "O canal de comando ainda não está configurado neste ambiente." };
  }
  const match = typeof authorizationHeader === "string"
    ? /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim())
    : null;
  if (!match || !safeEqualStrings(match[1], expectedToken)) {
    return { ok: false, status: 401, code: "UNAUTHORIZED", error: "Token de comando inválido." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Detecção local de credencial (fallback quando redactSecrets não é injetado)
// ---------------------------------------------------------------------------

const LIKELY_SECRET_PATTERNS = [
  /sk-[A-Za-z0-9]{16,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:api[_-]?key|client[_-]?secret|password|passwd|access[_-]?token)\s*[:=]\s*\S{8,}/i,
];

export function containsLikelySecret(text) {
  if (typeof text !== "string") return false;
  return LIKELY_SECRET_PATTERNS.some(pattern => pattern.test(text));
}

// ---------------------------------------------------------------------------
// Classificação e gating das etapas
// ---------------------------------------------------------------------------

export function classifyMissionStep(toolId) {
  if (!MISSION_ALLOWLIST.includes(toolId)) return "forbidden";
  if (Object.prototype.hasOwnProperty.call(CONFIRMATION_REQUIRED_TOOLS, toolId)) return "confirmation";
  if (MUTATING_MISSION_TOOLS.includes(toolId)) return "mutating";
  return "read_only";
}

/* Expande o comando em etapas de missão. Sem steps explícitos, o comando
 * vira UMA etapa de planejamento (core.plan): o Nash propõe o plano, a
 * Vesper revisa, e só um SEGUNDO comando — com steps explícitos e
 * approveExecution — executa. O Worker nunca inventa etapas a partir de
 * prosa: quem planeja é a Vesper, fora do Worker. */
export function buildMissionSteps(task, steps) {
  if (steps === undefined) return [{ toolId: "core.plan", input: { command: task } }];
  return steps.map(step => ({ toolId: step.toolId, input: { ...(step.input || {}) } }));
}

// ---------------------------------------------------------------------------
// Validação do comando
// ---------------------------------------------------------------------------

/* Valida o corpo do comando ANTES de qualquer execução. Ordem fail-closed:
 * forma → origem → tarefa → chave de idempotência → etapas → gating →
 * credenciais. Retorna { valid: true, command } ou
 * { valid: false, status, code, error }. */
export function validateCommandRequest(body, options = {}) {
  const fail = (status, code, error) => ({ valid: false, status, code, error });
  if (!isRecord(body)) return fail(400, "INVALID_COMMAND", "O comando deve ser um objeto JSON.");
  for (const key of Object.keys(body)) {
    if (!KNOWN_COMMAND_KEYS.has(key)) return fail(400, "INVALID_COMMAND", "Campo desconhecido no comando: " + key + ".");
  }
  if (body.source !== COMMAND_SOURCE) {
    return fail(403, "FORBIDDEN_SOURCE", "Este canal aceita comandos somente de source \"vesper\".");
  }
  if (typeof body.task !== "string" || !body.task.trim() || body.task.length > MAX_COMMAND_TASK_CHARS) {
    return fail(400, "INVALID_TASK", "O comando exige task com 1 a 4.000 caracteres.");
  }
  const task = body.task.trim();
  if (typeof body.idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(body.idempotencyKey)) {
    return fail(400, "INVALID_IDEMPOTENCY_KEY", "O comando exige idempotencyKey com 8 a 128 caracteres [A-Za-z0-9_-].");
  }
  if (body.approveExecution !== undefined && typeof body.approveExecution !== "boolean") {
    return fail(400, "INVALID_COMMAND", "approveExecution deve ser booleano.");
  }
  if (body.humanApprovalRef !== undefined &&
      (typeof body.humanApprovalRef !== "string" || !body.humanApprovalRef.trim() || body.humanApprovalRef.length > 200)) {
    return fail(400, "INVALID_COMMAND", "humanApprovalRef deve ter 1 a 200 caracteres.");
  }
  const approveExecution = body.approveExecution === true;
  const humanApprovalRef = typeof body.humanApprovalRef === "string" ? body.humanApprovalRef.trim() : null;

  let steps = body.steps;
  if (steps !== undefined) {
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_MISSION_STEPS) {
      return fail(400, "INVALID_STEPS", "steps exige de 1 a 8 etapas.");
    }
    for (const step of steps) {
      if (!isRecord(step) || typeof step.toolId !== "string" || !TOOL_ID_PATTERN.test(step.toolId) || !isRecord(step.input || {})) {
        return fail(400, "INVALID_STEPS", "Cada etapa exige toolId válido e input objeto.");
      }
      if (!MISSION_ALLOWLIST.includes(step.toolId)) {
        return fail(400, "FORBIDDEN_TOOL", "Ferramenta fora da allowlist de missão: " + step.toolId + ".");
      }
    }
    // Gating: mutação exige approveExecution; confirmação exige flag + ref humana.
    for (const step of steps) {
      const kind = classifyMissionStep(step.toolId);
      if (kind === "mutating" && !approveExecution) {
        return fail(403, "APPROVAL_REQUIRED", "A etapa " + step.toolId + " exige approveExecution=true.");
      }
      if (kind === "confirmation") {
        if (!approveExecution) {
          return fail(403, "APPROVAL_REQUIRED", "A etapa " + step.toolId + " exige approveExecution=true.");
        }
        const flag = CONFIRMATION_REQUIRED_TOOLS[step.toolId];
        if (step.input?.[flag] !== true) {
          return { valid: false, status: 403, code: "CONFIRMATION_REQUIRED", error: "A etapa " + step.toolId + " exige " + flag + "=true na etapa.", blocked: true, toolId: step.toolId };
        }
        if (!humanApprovalRef) {
          return fail(400, "HUMAN_APPROVAL_REQUIRED", "A etapa " + step.toolId + " exige humanApprovalRef: a confirmação humana que a autorizou.");
        }
      }
    }
  }

  // Credenciais no comando: rejeita antes de persistir ou executar.
  const redactSecrets = typeof options.redactSecrets === "function" ? options.redactSecrets : null;
  const serialized = JSON.stringify({ task, steps: steps || [] });
  const looksSecret = redactSecrets ? redactSecrets(serialized) !== serialized : containsLikelySecret(serialized);
  if (looksSecret) {
    return fail(400, "CREDENTIAL_IN_COMMAND", "O comando parece conter uma credencial. Remova senhas e tokens antes de enviar.");
  }

  return {
    valid: true,
    command: {
      source: COMMAND_SOURCE,
      task,
      steps: steps === undefined ? undefined : steps.map(step => ({ toolId: step.toolId, input: { ...(step.input || {}) } })),
      idempotencyKey: body.idempotencyKey,
      approveExecution,
      humanApprovalRef,
    },
  };
}

// ---------------------------------------------------------------------------
// Registro de auditoria (persistido no histórico /tool-runs, toolId próprio)
// ---------------------------------------------------------------------------

/* Trunca a saída para auditoria: nunca persiste blobs (dataUri, áudio,
 * binário) nem JSON longo no histórico. Mesmo padrão de storedOutput() /
 * compact() de /api/tools/execute, em forma pura e testável. */
export function truncateForAudit(value, maxChars = 4000) {
  const compact = item => {
    if (typeof item === "string") return item.length > 1200 ? item.slice(0, 1200) + "…" : item;
    if (Array.isArray(item)) return item.slice(0, 8).map(compact);
    if (!item || typeof item !== "object") return item;
    const next = {};
    for (const [key, entry] of Object.entries(item)) {
      if (["dataUri", "clientSecret", "audioBytes", "binary"].includes(key)) {
        next.artifactOmitted = true;
        continue;
      }
      next[key] = compact(entry);
    }
    return next;
  };
  const safe = compact(value);
  const serialized = JSON.stringify(safe);
  return serialized && serialized.length > maxChars
    ? { truncated: true, excerpt: serialized.slice(0, maxChars) }
    : safe;
}

export function buildCommandRecord({ commandId, missionRunId, command, status, missionStatus = null, missionOutput = null, error = null, replayed = false }) {
  const now = new Date().toISOString();
  return {
    contractVersion: COMMAND_CHANNEL_VERSION,
    runId: commandId,
    toolId: "command.channel",
    source: COMMAND_SOURCE,
    status,
    input: {
      task: command.task,
      idempotencyKey: command.idempotencyKey,
      approveExecution: command.approveExecution,
      humanApprovalRef: command.humanApprovalRef,
      steps: (command.steps || []).map(step => step.toolId),
    },
    output: {
      commandId,
      status,
      missionId: missionRunId || null,
      missionStatus,
      ...(missionOutput !== null ? { missionOutput: truncateForAudit(missionOutput) } : {}),
      ...(replayed ? { replayed: true } : {}),
    },
    error,
    timestamps: { startedAt: now, completedAt: status === "running" || status === "queued" ? null : now },
  };
}

/* Visão pública do comando: o que GET /status devolve. Nunca inclui token
 * (ele nem existe no registro) nem inputs completos das etapas. */
export function publicCommandView(record) {
  if (!record || typeof record !== "object") return null;
  return {
    commandId: record.runId,
    source: record.source || COMMAND_SOURCE,
    status: record.status,
    missionId: record.output?.missionId || null,
    missionStatus: record.output?.missionStatus || null,
    task: record.input?.task || null,
    steps: Array.isArray(record.input?.steps) ? [...record.input.steps] : [],
    approveExecution: record.input?.approveExecution === true,
    createdAt: record.timestamps?.startedAt || null,
    updatedAt: record.timestamps?.completedAt || record.timestamps?.startedAt || null,
    ...(record.output?.replayed ? { replayed: true } : {}),
    ...(record.error ? { error: record.error } : {}),
  };
}

export function parseCommandId(pathname) {
  const prefix = "/api/control/command/";
  if (typeof pathname !== "string" || !pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  if (rest.includes("/")) return null;
  return COMMAND_ID_PATTERN.test(rest) ? rest : null;
}

// ---------------------------------------------------------------------------
// Núcleo do canal (submit / status / cancel) — depende de store + dispatch
// ---------------------------------------------------------------------------

function result(status, body) {
  return { status, body };
}

/* POST /api/control/command. Executa de forma síncrona via mission.run
 * (mesmo modelo de /api/tools/execute): se uma etapa ficar "pending"
 * (ex.: ComfyUI aguardando executor), o comando volta "pending" com o
 * missionId, e a retomada é feita por mission.resume — nunca reenviando
 * a geração. */
export async function submitCommand({ body, authorization, expectedToken, store, dispatch, rateLimiter, redactSecrets, createId = () => crypto.randomUUID() }) {
  const auth = verifyCommandToken(authorization, expectedToken);
  if (!auth.ok) return result(auth.status, { error: auth.error, code: auth.code });
  if (rateLimiter && typeof rateLimiter.limit === "function") {
    let limited;
    try {
      limited = await rateLimiter.limit({ key: "nash-command:vesper" });
    } catch {
      return result(503, { error: "O controle de frequência está indisponível.", code: "RATE_LIMIT_UNAVAILABLE" });
    }
    if (!limited?.success) return result(429, { error: "Muitos comandos em sequência. Aguarde um minuto.", code: "RATE_LIMITED" });
  }
  const validation = validateCommandRequest(body, { redactSecrets });
  if (!validation.valid) {
    const payload = { error: validation.error, code: validation.code };
    if (validation.blocked) { payload.status = "blocked"; payload.toolId = validation.toolId; }
    return result(validation.status, payload);
  }
  const command = validation.command;

  // Idempotência: mesma chave + mesma task → replay, sem reexecutar.
  // Mesma chave + task diferente → 409 (a chave foi reutilizada).
  const previous = store && typeof store.findByIdempotencyKey === "function"
    ? await store.findByIdempotencyKey(command.idempotencyKey)
    : null;
  if (previous) {
    if (previous.input?.task !== command.task) {
      return result(409, { error: "idempotencyKey já usada com outra task. Use uma chave nova.", code: "IDEMPOTENCY_KEY_REUSED" });
    }
    if (previous.status === "running" || previous.status === "queued") {
      return result(409, { error: "Um comando com esta idempotencyKey ainda está em execução.", code: "COMMAND_IN_FLIGHT" });
    }
    return result(200, { ...publicCommandView(previous), replayed: true });
  }

  const commandId = createId();
  const missionRunId = createId();
  const missionSteps = buildMissionSteps(command.task, command.steps);
  const initial = buildCommandRecord({ commandId, missionRunId, command, status: "running" });
  if (store && typeof store.save === "function") await store.save(initial);

  let missionResult;
  try {
    missionResult = await dispatch({
      steps: missionSteps,
      missionRunId,
      onCheckpoint: null,
      commandId,
    });
  } catch (error) {
    const failed = buildCommandRecord({
      commandId, missionRunId, command, status: "failed",
      missionStatus: "failed",
      error: { code: "DISPATCH_FAILED", message: "O despacho da missão falhou antes de produzir resultado." },
    });
    if (store && typeof store.save === "function") await store.save(failed);
    return result(502, { ...publicCommandView(failed), diagnostic: String(error?.message || error).slice(0, 180) });
  }

  const missionStatus = typeof missionResult?.status === "string" ? missionResult.status : "failed";
  const commandStatus = missionStatus === "completed" ? "completed"
    : missionStatus === "pending" ? "pending"
    : missionStatus === "blocked" ? "blocked" : "failed";
  const final = buildCommandRecord({
    commandId, missionRunId, command, status: commandStatus,
    missionStatus,
    missionOutput: missionResult?.output !== undefined ? missionResult.output : null,
    error: missionResult?.error || null,
  });
  if (store && typeof store.save === "function") await store.save(final);
  const httpStatus = commandStatus === "failed" ? 502 : commandStatus === "blocked" ? 402 : 200;
  return result(httpStatus, { ...publicCommandView(final), mission: missionResult || null });
}

export async function getCommandStatus({ commandId, authorization, expectedToken, store }) {
  const auth = verifyCommandToken(authorization, expectedToken);
  if (!auth.ok) return result(auth.status, { error: auth.error, code: auth.code });
  if (!COMMAND_ID_PATTERN.test(commandId || "")) {
    return result(400, { error: "ID de comando inválido.", code: "INVALID_COMMAND_ID" });
  }
  const record = store && typeof store.findByCommandId === "function"
    ? await store.findByCommandId(commandId)
    : null;
  if (!record) return result(404, { error: "Comando não encontrado.", code: "COMMAND_NOT_FOUND" });
  return result(200, publicCommandView(record));
}

/* Cancelamento v1: marca o registro como cancelado. NÃO interrompe um
 * despacho síncrono já em voo e NÃO cancela um prompt ComfyUI já enviado
 * — não existe kill-switch no executor atual, e fingir que existe seria
 * pior que admitir o limite. O que o cancelamento garante: o comando não
 * será retomado pelo canal (uma futura rota de resume DEVE recusar
 * commandId cancelado) e o status fica visível como cancelado na
 * auditoria. Comandos em estado terminal não podem ser cancelados. */
export async function cancelCommand({ commandId, authorization, expectedToken, store }) {
  const auth = verifyCommandToken(authorization, expectedToken);
  if (!auth.ok) return result(auth.status, { error: auth.error, code: auth.code });
  if (!COMMAND_ID_PATTERN.test(commandId || "")) {
    return result(400, { error: "ID de comando inválido.", code: "INVALID_COMMAND_ID" });
  }
  const record = store && typeof store.findByCommandId === "function"
    ? await store.findByCommandId(commandId)
    : null;
  if (!record) return result(404, { error: "Comando não encontrado.", code: "COMMAND_NOT_FOUND" });
  if (["completed", "failed", "cancelled", "blocked"].includes(record.status)) {
    return result(409, { error: "Comando em estado terminal (" + record.status + ") não pode ser cancelado.", code: "COMMAND_TERMINAL" });
  }
  const cancelled = {
    ...record,
    status: "cancelled",
    output: { ...(record.output || {}), status: "cancelled" },
    timestamps: { ...(record.timestamps || {}), completedAt: new Date().toISOString() },
  };
  if (store && typeof store.save === "function") await store.save(cancelled);
  return result(200, publicCommandView(cancelled));
}
