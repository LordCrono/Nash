import { redactSecrets, inspectRepository, evaluateStudyReport } from "./evolver.js";
import { callExternalProvider } from "./inference.js";
import { NASH_PERSONALITY_PROMPT } from "./personality.js";
const MEMORY_KEY = "nash:owner-memory:v1";
const STUDY_KEY = "nash:study-journal:v1";
const JOBS_KEY = "nash:durable-jobs:v1";
const SCHEDULES_KEY = "nash:recurring-schedules:v1";
const NOTIFICATIONS_KEY = "nash:notifications:v1";
const MAX_NOTIFICATIONS = 100;
const emptyNotifications = () => ({ notifications: [], version: 0, updatedAt: null });
const MAX_SCHEDULES = 25;
const MIN_SCHEDULE_INTERVAL_MS = 15 * 60 * 1000;
const MAX_SCHEDULE_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const emptySchedules = () => ({ schedules: [], version: 0, updatedAt: null });
const CONVERSATION_KEY = "nash:conversation-archive:v1";
const CHAT_INDEX_KEY = "nash:chats:index:v1";
const chatRecordKey = id => "nash:chat:v1:" + id;
const GOOGLE_TOKEN_KEY = "nash:google-refresh-token:v1";
const TOOL_RUNS_KEY = "nash:tool-runs:v1";
const AUTONOMY_KEY = "nash:background-evolution:v1";
const AUTONOMY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const emptyAutonomy = () => ({ enabled: false, intervalMs: AUTONOMY_INTERVAL_MS, version: 0, status: "disabled", nextRunAt: null, lastStartedAt: null, lastCompletedAt: null, lastError: null, lastEvaluation: null });
const MAX_TOOL_RUNS = 100;
const CONVERSATION_PAGE_SIZE = 20;
const conversationPageKey = index => CONVERSATION_KEY + ":page:" + index;
const MAX_JOBS = 50;
const JOB_STATUSES = new Set(["queued", "running", "checkpointed", "retrying", "completed", "failed", "cancelled"]);
const JOB_TRANSITIONS = {
  queued: new Set(["running", "cancelled", "failed"]),
  running: new Set(["checkpointed", "retrying", "completed", "failed", "cancelled"]),
  checkpointed: new Set(["running", "retrying", "cancelled", "failed"]),
  retrying: new Set(["running", "failed", "cancelled"]),
  failed: new Set(["retrying", "cancelled"]),
  completed: new Set(),
  cancelled: new Set(),
};
const MAX_STUDY_ENTRIES = 30;
const MAX_STUDY_ENTRY_CHARS = 6000;
const MAX_MEMORY_CHARS = 8000;
const MAX_BODY_BYTES = 34000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const emptyRecord = () => ({ content: "", version: 0, updatedAt: null });

export class NashMemory {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async armNextAlarm() {
    const [queue, schedules, autonomy] = await Promise.all([
      this.ctx.storage.get(JOBS_KEY),
      this.ctx.storage.get(SCHEDULES_KEY),
      this.ctx.storage.get(AUTONOMY_KEY),
    ]);
    const now = Date.now();
    const candidates = [];
    if ((queue?.jobs || []).some(job => ["queued", "retrying", "checkpointed"].includes(job.status))) candidates.push(now + 1000);
    for (const job of queue?.jobs || []) {
      if (job.status === "running" && Number.isFinite(job.leaseUntil)) candidates.push(job.leaseUntil);
    }
    for (const schedule of schedules?.schedules || []) {
      if (schedule.enabled && Number.isFinite(Date.parse(schedule.nextRunAt))) candidates.push(Date.parse(schedule.nextRunAt));
    }
    if (autonomy?.enabled && Number.isFinite(Date.parse(autonomy.nextRunAt || ""))) candidates.push(Date.parse(autonomy.nextRunAt));
    if (candidates.length) await this.ctx.storage.setAlarm(Math.max(now + 1000, Math.min(...candidates)));
  }

  async enqueueDueSchedules() {
    const now = Date.now();
    const outcome = await this.ctx.storage.transaction(async transaction => {
      const scheduleRecord = await transaction.get(SCHEDULES_KEY) || emptySchedules();
      const jobRecord = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
      const due = scheduleRecord.schedules.filter(item => item.enabled && Date.parse(item.nextRunAt) <= now);
      if (!due.length) return { queued: 0 };
      let jobs = [...jobRecord.jobs];
      let schedules = [...scheduleRecord.schedules];
      let queued = 0;
      for (const schedule of due) {
        const terminal = jobs.filter(item => ["completed", "failed", "cancelled"].includes(item.status));
        while (jobs.length >= MAX_JOBS && terminal.length) {
          const oldest = terminal.shift();
          jobs = jobs.filter(item => item.id !== oldest.id);
        }
        const nextRunAt = new Date(now + schedule.intervalMs).toISOString();
        if (jobs.length >= MAX_JOBS) {
          schedules = schedules.map(item => item.id === schedule.id
            ? { ...item, nextRunAt, lastError: "Fila cheia; esta ocorrência foi ignorada.", updatedAt: new Date(now).toISOString() }
            : item);
          continue;
        }
        jobs.push({
          id: crypto.randomUUID(),
          title: schedule.title,
          input: schedule.input,
          status: "queued",
          checkpoint: null,
          attempts: 0,
          scheduleId: schedule.id,
          scheduledFor: schedule.nextRunAt,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        });
        schedules = schedules.map(item => item.id === schedule.id
          ? { ...item, nextRunAt, lastEnqueuedAt: new Date(now).toISOString(), runCount: (item.runCount || 0) + 1, lastError: null, updatedAt: new Date(now).toISOString() }
          : item);
        queued += 1;
      }
      await transaction.put(JOBS_KEY, { jobs, version: jobRecord.version + (queued ? 1 : 0), updatedAt: new Date(now).toISOString() });
      await transaction.put(SCHEDULES_KEY, { schedules, version: scheduleRecord.version + 1, updatedAt: new Date(now).toISOString() });
      return { queued };
    });
    return outcome.queued;
  }

  async alarm() {
    await this.enqueueDueSchedules();
    const current = await this.ctx.storage.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
    const now = Date.now();
    const index = current.jobs.findIndex(job => ["queued", "retrying", "checkpointed"].includes(job.status) ||
      (job.status === "running" && Number.isFinite(job.leaseUntil) && job.leaseUntil <= now));
    if (index < 0) {
      const active = current.jobs.find(job => job.status === "running" && Number.isFinite(job.leaseUntil));
      if (active) {
        await this.armNextAlarm();
        return;
      }
      await this.runAutonomousEvolution();
      await this.armNextAlarm();
      return;
    }
    const job = current.jobs[index];
    const started = await this.ctx.storage.transaction(async transaction => {
      const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
      const currentJob = record.jobs.find(item => item.id === job.id);
      const expiredLease = currentJob?.status === "running" && Number.isFinite(currentJob.leaseUntil) && currentJob.leaseUntil <= Date.now();
      if (!currentJob || (!["queued", "retrying", "checkpointed"].includes(currentJob.status) && !expiredLease)) return null;
      const jobs = record.jobs.map(item => item.id === job.id ? {
        ...item,
        status: "running",
        checkpoint: item.checkpoint?.stage === "result_ready" ? item.checkpoint : { stage: "started", resumed: Boolean(item.checkpoint), startedAt: new Date().toISOString() },
        leaseUntil: Date.now() + 120000,
        error: null,
        updatedAt: new Date().toISOString(),
      } : item);
      const next = { jobs, version: record.version + 1, updatedAt: new Date().toISOString() };
      await transaction.put(JOBS_KEY, next);
      return jobs.find(item => item.id === job.id);
    });
    if (!started) return;
    await this.ctx.storage.setAlarm(started.leaseUntil);

    try {
      let result = started.checkpoint?.stage === "result_ready" && typeof started.checkpoint.result === "string"
        ? started.checkpoint.result : "";
      if (!result) {
        const taskMessages = [
          { role: "system", content: NASH_PERSONALITY_PROMPT + "\n\nVocê também é o executor de tarefas do NASH. Execute a solicitação de forma objetiva. Se a tarefa exigir acesso externo, credenciais, ações irreversíveis ou ferramentas não disponíveis, explique a limitação e não finja que executou. Retorne o resultado produzido." },
          { role: "user", content: started.input },
        ];
        let response;
        let primaryError = null;
        if (this.env.AI && typeof this.env.AI.run === "function") {
          try {
            response = await this.env.AI.run("@cf/meta/llama-3.2-3b-instruct", { messages: taskMessages });
          } catch (error) { primaryError = error; }
        } else {
          primaryError = new Error("Workers AI binding unavailable");
        }
        if (response && (typeof response.response !== "string" || !response.response.trim())) {
          primaryError = new Error("Workers AI returned no text");
          response = null;
        }
        if (!response) {
          const failureText = String(primaryError?.message || "Workers AI returned no result");
          const canFailover = !this.env.AI || /daily free allocation|neurons.*allocation|quota.*exceeded|429|rate.?limit|temporarily unavailable|timeout|overloaded|5\d\d/i.test(failureText);
          if (!canFailover) throw primaryError || new Error(failureText);
          const fallbacks = [
            { name: "openrouter", enabled: true },
            { name: "gemini", enabled: this.env.NASH_ALLOW_GEMINI_FALLBACK === "true" },
            { name: "groq", enabled: this.env.NASH_ALLOW_GROQ_FALLBACK === "true" },
          ];
          const failures = [];
          for (const fallback of fallbacks) {
            if (!fallback.enabled) continue;
            const fallbackResult = await callExternalProvider(
              fallback.name,
              [{ role: "user", content: started.input }],
              this.env,
              taskMessages[0].content,
            );
            if (fallbackResult.error) {
              failures.push(fallback.name + " HTTP " + (fallbackResult.status || "error"));
              continue;
            }
            response = {
              response: fallbackResult.answer,
              provider: fallback.name,
              model: fallbackResult.model,
            };
            break;
          }
          if (!response) throw new Error("No authorized inference fallback is available. Primary: " + failureText + (failures.length ? "; fallback attempts: " + failures.join("; ") : ""));
        }
        const generated = typeof response?.response === "string" ? response.response.trim() : "";
        if (!generated) throw new Error("Workers AI returned no text result");
        result = redactSecrets(generated).slice(0, 6000);
        if (!result) throw new Error("Workers AI result was empty after redaction");
        await this.ctx.storage.transaction(async transaction => {
          const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
          const currentJob = record.jobs.find(item => item.id === job.id);
          if (!currentJob || currentJob.status !== "running") return;
          const jobs = record.jobs.map(item => item.id === job.id ? {
            ...item,
            checkpoint: { stage: "result_ready", result, generatedAt: new Date().toISOString() },
            updatedAt: new Date().toISOString(),
          } : item);
          await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt: new Date().toISOString() });
        });
      }
      await this.ctx.storage.transaction(async transaction => {
        const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
        const currentJob = record.jobs.find(item => item.id === job.id);
        if (!currentJob || currentJob.status !== "running") return;
        const jobs = record.jobs.map(item => item.id === job.id ? {
          ...item,
          status: "completed",
          result,
          leaseUntil: null,
          error: null,
          checkpoint: { stage: "completed", completedAt: new Date().toISOString() },
          updatedAt: new Date().toISOString(),
        } : item);
        await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt: new Date().toISOString() });
        const notifications = await transaction.get(NOTIFICATIONS_KEY) || emptyNotifications();
        const eventKey = "task:" + job.id + ":completed";
        if (!notifications.notifications.some(item => item.eventKey === eventKey)) {
          const createdAt = new Date().toISOString();
          const item = {
            id: crypto.randomUUID(), eventKey, type: "task.completed",
            title: "Tarefa concluída", message: "A tarefa “" + currentJob.title + "” foi concluída.",
            taskId: job.id, readAt: null, createdAt,
          };
          await transaction.put(NOTIFICATIONS_KEY, {
            notifications: [...notifications.notifications, item].slice(-MAX_NOTIFICATIONS),
            version: notifications.version + 1, updatedAt: createdAt,
          });
        }
      });
    } catch (error) {
      const outcome = await this.ctx.storage.transaction(async transaction => {
        const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
        const currentJob = record.jobs.find(item => item.id === job.id);
        if (!currentJob || currentJob.status !== "running") return null;
        const attempts = (currentJob.attempts || 0) + 1;
        const safeError = redactSecrets(String(error?.message || error || "Falha desconhecida no executor.")).slice(0, 320);
        const quotaBlocked = /daily free allocation|neurons.*allocation|quota.*exceeded|cota diária|no authorized inference fallback|429|rate.?limit/i.test(safeError);
        const retry = !quotaBlocked && attempts < 3;
        const jobs = record.jobs.map(item => item.id === job.id ? {
          ...item,
          status: retry ? "retrying" : "failed",
          attempts,
          leaseUntil: null,
          error: quotaBlocked
            ? "Bloqueado por cota do provedor ou ausência de motor alternativo: " + safeError
            : retry
              ? "Falha temporária no executor: " + safeError
              : "Executor indisponível após três tentativas: " + safeError,
          checkpoint: currentJob.checkpoint?.stage === "result_ready" ? currentJob.checkpoint : { stage: retry ? "retry_scheduled" : "failed", attempts, failedAt: new Date().toISOString() },
          updatedAt: new Date().toISOString(),
        } : item);
        await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt: new Date().toISOString() });
        if (!retry) {
          const notifications = await transaction.get(NOTIFICATIONS_KEY) || emptyNotifications();
          const eventKey = "task:" + job.id + ":failed";
          if (!notifications.notifications.some(item => item.eventKey === eventKey)) {
            const createdAt = new Date().toISOString();
            const item = {
              id: crypto.randomUUID(), eventKey, type: "task.failed",
              title: "Tarefa precisa de atenção", message: "A tarefa “" + currentJob.title + "” falhou. Consulte os detalhes na Central de tarefas.",
              taskId: job.id, readAt: null, createdAt,
            };
            await transaction.put(NOTIFICATIONS_KEY, {
              notifications: [...notifications.notifications, item].slice(-MAX_NOTIFICATIONS),
              version: notifications.version + 1, updatedAt: createdAt,
            });
          }
        }
        return { retry, attempts };
      });
      console.error("NASH durable task execution failed:", error);
      if (outcome?.retry) {
        const delays = [5000, 30000, 120000];
        await this.ctx.storage.setAlarm(Date.now() + delays[Math.min(outcome.attempts - 1, delays.length - 1)]);
      }
      await this.armNextAlarm();
      return;
    }

    const latest = await this.ctx.storage.get(JOBS_KEY) || { jobs: [] };
    if (latest.jobs.some(item => ["queued", "retrying", "checkpointed"].includes(item.status))) {
      await this.ctx.storage.setAlarm(Date.now() + 1000);
    } else {
      await this.runAutonomousEvolution();
      await this.armNextAlarm();
    }
  }

  async runAutonomousEvolution() {
    const config = await this.ctx.storage.get(AUTONOMY_KEY) || emptyAutonomy();
    if (!config.enabled) return;
    const now = Date.now();
    const nextRun = config.nextRunAt ? Date.parse(config.nextRunAt) : 0;
    if (Number.isFinite(nextRun) && nextRun > now) {
      await this.ctx.storage.setAlarm(nextRun);
      return;
    }
    const startedAt = new Date(now).toISOString();
    const running = { ...config, status: "running", lastStartedAt: startedAt, lastError: null, version: config.version + 1 };
    await this.ctx.storage.put(AUTONOMY_KEY, running);
    const finish = async (patch, report = null) => {
      await this.ctx.storage.transaction(async transaction => {
        if (report) {
          const current = await transaction.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null };
          const entry = {
            id: crypto.randomUUID(),
            title: "Evolução autônoma NASH · " + new Date().toISOString().slice(0, 10),
            content: report.slice(0, MAX_STUDY_ENTRY_CHARS),
            source: "study-engine",
            createdAt: new Date().toISOString(),
          };
          await transaction.put(STUDY_KEY, {
            entries: [...current.entries, entry].slice(-MAX_STUDY_ENTRIES),
            version: current.version + 1,
            updatedAt: new Date().toISOString(),
          });
        }
        const latest = await transaction.get(AUTONOMY_KEY) || running;
        await transaction.put(AUTONOMY_KEY, { ...latest, ...patch, version: latest.version + 1 });
      });
      const updated = await this.ctx.storage.get(AUTONOMY_KEY);
      if (updated?.enabled && updated.nextRunAt) await this.ctx.storage.setAlarm(Date.parse(updated.nextRunAt));
    };
    if (!this.env.AI || typeof this.env.AI.run !== "function" || typeof this.env.GITHUB_READ_TOKEN !== "string" || !this.env.GITHUB_READ_TOKEN) {
      await finish({
        status: "blocked",
        lastError: !this.env.AI ? "Workers AI indisponível; ciclo gratuito não executado." : "GITHUB_READ_TOKEN não configurado; análise do repositório bloqueada.",
        nextRunAt: new Date(now + AUTONOMY_INTERVAL_MS).toISOString(),
      });
      return;
    }
    try {
      const result = await inspectRepository(this.env, "Ciclo autônomo diário: estude o código atual, identifique lacunas comprovadas, riscos e uma próxima melhoria pequena, reversível e testável. Não aplique mudanças nem publique código.");
      if (result.error || typeof result.report !== "string" || !result.report.trim()) {
        throw new Error(result.error || "O motor de estudo não retornou um relatório válido.");
      }
      const evaluation = evaluateStudyReport(result.report);
      const report = result.report + "\n\nCICLO AUTÔNOMO\nExecutado em: " + startedAt +
        "\nBranch analisada: " + (result.branch || "não informada") +
        "\nArquivos analisados: " + (result.filesAnalyzed || 0) +
        "\nCompletude estrutural: " + evaluation.score + "% (não verifica veracidade)." +
        "\nLimite: estudo e planejamento somente; nenhuma alteração de código, commit, PR ou deploy foi realizado.";
      await finish({
        status: "completed",
        lastCompletedAt: new Date().toISOString(),
        lastError: null,
        lastEvaluation: { score: evaluation.score, passed: evaluation.passed, total: evaluation.total },
        nextRunAt: new Date(Date.now() + AUTONOMY_INTERVAL_MS).toISOString(),
      }, redactSecrets(report));
    } catch (error) {
      const message = redactSecrets(String(error?.message || error || "Falha desconhecida no ciclo autônomo.")).slice(0, 320);
      await finish({
        status: "blocked",
        lastError: message,
        nextRunAt: new Date(Date.now() + AUTONOMY_INTERVAL_MS).toISOString(),
      });
      console.error("NASH autonomous evolution cycle failed:", message);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const isStudy = url.pathname === "/study";
    const isJobs = url.pathname === "/jobs";
    const isSchedules = url.pathname === "/schedules";
    const isNotifications = url.pathname === "/notifications";
    const isConversation = url.pathname === "/conversations";
    const isChats = url.pathname === "/chats" || url.pathname.startsWith("/chats/");
    const isGoogleToken = url.pathname === "/google-token";
    const isToolRuns = url.pathname === "/tool-runs";
    const isAutonomy = url.pathname === "/autonomy";
    if (url.pathname !== "/memory" && !isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isAutonomy) return json({ error: "Rota interna não encontrada." }, 404);
    if (isStudy && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isJobs && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isSchedules && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isNotifications && !["GET", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isToolRuns && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isAutonomy && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isChats && !["GET", "PUT", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if ((isConversation || isGoogleToken) && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (!isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isAutonomy && !["GET", "PUT", "DELETE"].includes(request.method)) {
      return json({ error: "Método não permitido." }, 405);
    }

    try {
      if (isSchedules) {
        if (request.method === "GET") return json(await this.ctx.storage.get(SCHEDULES_KEY) || emptySchedules());
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 4000) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão da agenda inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(SCHEDULES_KEY) || emptySchedules();
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          let schedules = [...current.schedules];
          if (request.method === "POST") {
            const item = body.schedule;
            if (!item || typeof item !== "object" || Array.isArray(item) ||
                typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > 120 ||
                typeof item.input !== "string" || !item.input.trim() || item.input.trim().length > 2000 ||
                redactSecrets(item.input) !== item.input ||
                !Number.isSafeInteger(item.intervalMs) || item.intervalMs < MIN_SCHEDULE_INTERVAL_MS || item.intervalMs > MAX_SCHEDULE_INTERVAL_MS) {
              return { invalid: true };
            }
            if (schedules.filter(entry => entry.enabled).length >= MAX_SCHEDULES) return { capacity: true };
            const now = Date.now();
            schedules.push({
              id: crypto.randomUUID(), title: item.title.trim(), input: item.input.trim(),
              intervalMs: item.intervalMs, enabled: true,
              nextRunAt: new Date(now + item.intervalMs).toISOString(),
              runCount: 0, lastEnqueuedAt: null, lastError: null,
              createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
            });
          } else {
            if (typeof body.id !== "string" || !body.id || body.enabled !== false) return { invalid: true };
            const index = schedules.findIndex(item => item.id === body.id);
            if (index < 0) return { missing: true };
            schedules[index] = { ...schedules[index], enabled: false, nextRunAt: null, updatedAt: new Date().toISOString() };
          }
          const record = { schedules, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(SCHEDULES_KEY, record);
          return { record };
        });
        if (outcome.conflict) return json({ error: "A agenda mudou. Atualize antes de salvar.", version: outcome.version }, 409);
        if (outcome.capacity) return json({ error: "Limite de 25 agendas ativas atingido." }, 429);
        if (outcome.missing) return json({ error: "Agendamento não encontrado." }, 404);
        if (outcome.invalid) return json({ error: "Agendamento inválido. Use intervalo entre 15 minutos e 30 dias, título e tarefa válidos." }, 400);
        await this.armNextAlarm();
        return json(outcome.record);
      }
      if (isAutonomy) {
        if (request.method === "GET") return json(await this.ctx.storage.get(AUTONOMY_KEY) || emptyAutonomy());
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2048) return json({ error: "Configuração acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || typeof body.enabled !== "boolean" ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Informe enabled e expectedVersion válidos." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(AUTONOMY_KEY) || emptyAutonomy();
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const next = {
            ...current,
            enabled: body.enabled,
            status: body.enabled ? "scheduled" : "disabled",
            nextRunAt: body.enabled ? new Date(Date.now() - 1000).toISOString() : null,
            lastError: null,
            version: current.version + 1,
          };
          await transaction.put(AUTONOMY_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "A configuração mudou. Atualize antes de salvar.", version: outcome.version }, 409);
        if (body.enabled) await this.ctx.storage.setAlarm(Date.now() + 1000);
        return json(outcome.record);
      }
      if (isGoogleToken) {
      if (request.method === "GET") {
        const encrypted = await this.ctx.storage.get(GOOGLE_TOKEN_KEY) || null;
        return json({ encrypted, connected: Boolean(encrypted) });
      }
      if (request.method === "DELETE") {
        await this.ctx.storage.delete(GOOGLE_TOKEN_KEY);
        return json({ deleted: true, connected: false });
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 12000) return json({ error: "Credencial criptografada acima do limite." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (typeof body?.encrypted !== "string" || !/^[A-Za-z0-9_-]{40,10000}$/.test(body.encrypted)) {
        return json({ error: "Credencial criptografada inválida." }, 400);
      }
      await this.ctx.storage.put(GOOGLE_TOKEN_KEY, body.encrypted);
      return json({ stored: true, connected: true });
    }

    if (isChats) {
      const chatId = url.pathname === "/chats" ? null : decodeURIComponent(url.pathname.slice("/chats/".length));
      if (chatId !== null && !/^[a-f0-9-]{16,64}$/i.test(chatId)) return json({ error: "Identificador de conversa inválido." }, 400);
      if (request.method === "GET" && chatId === null) {
        const index = await this.ctx.storage.get(CHAT_INDEX_KEY) || { chats: [], updatedAt: null };
        return json({ chats: index.chats || [], updatedAt: index.updatedAt || null });
      }
      if (chatId === null) return json({ error: "Informe o identificador da conversa." }, 400);
      const key = chatRecordKey(chatId);
      if (request.method === "GET") {
        const chat = await this.ctx.storage.get(key);
        return chat ? json(chat) : json({ error: "Conversa não encontrada." }, 404);
      }
      if (request.method === "DELETE") {
        await this.ctx.storage.delete(key);
        const index = await this.ctx.storage.get(CHAT_INDEX_KEY) || { chats: [] };
        const next = { chats: (index.chats || []).filter(item => item.id !== chatId), updatedAt: new Date().toISOString() };
        await this.ctx.storage.put(CHAT_INDEX_KEY, next);
        return json({ deleted: true, chats: next.chats });
      }
      const length = Number(request.headers.get("content-length") || 0);
      if (!Number.isSafeInteger(length) || length > 900000) return json({ error: "A conversa excede o limite permitido." }, 413);
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 900000) return json({ error: "A conversa excede o limite permitido." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) || body.id !== chatId ||
          typeof body.title !== "string" || !body.title.trim() || body.title.length > 48 ||
          !Array.isArray(body.messages) || body.messages.length > 200) return json({ error: "Estrutura da conversa inválida." }, 400);
      let total = 0;
      const messages = [];
      for (const item of body.messages) {
        if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" ||
            !item.content.trim() || item.content.length > 4000 || redactSecrets(item.content) !== item.content) {
          return json({ error: "Mensagem inválida, muito longa ou com possível credencial." }, 400);
        }
        total += item.content.length;
        if (total > 800000) return json({ error: "A conversa excede o limite de conteúdo." }, 413);
        messages.push({ role: item.role, content: item.content.trim() });
      }
      const record = { id: chatId, title: body.title.trim(), messages, updatedAt: new Date().toISOString() };
      await this.ctx.storage.put(key, record);
      const index = await this.ctx.storage.get(CHAT_INDEX_KEY) || { chats: [] };
      const metadata = { id: chatId, title: record.title, updatedAt: record.updatedAt, messageCount: messages.length };
      const chats = [metadata, ...(index.chats || []).filter(item => item.id !== chatId)]
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 60);
      const retained = new Set(chats.map(item => item.id));
      await this.ctx.storage.put(CHAT_INDEX_KEY, { chats, updatedAt: record.updatedAt });
      for (const old of index.chats || []) if (!retained.has(old.id)) await this.ctx.storage.delete(chatRecordKey(old.id));
      return json(record);
    }

    if (isConversation) {
        if (request.method === "GET") {
          const current = await this.ctx.storage.get(CONVERSATION_KEY) || { messages: [], version: 0, updatedAt: null };
          const count = Number.isSafeInteger(current.messageCount) ? current.messageCount : (Array.isArray(current.messages) ? current.messages.length : 0);
          const limitValue = Number(url.searchParams.get("limit") || 100);
          const afterValue = Number(url.searchParams.get("after") || 0);
          if (!Number.isSafeInteger(limitValue) || limitValue < 1 || limitValue > 100 ||
              !Number.isSafeInteger(afterValue) || afterValue < 0 || afterValue > count) {
            return json({ error: "Cursor ou limite do histórico inválido." }, 400);
          }
          const endIndex = Math.min(count, afterValue + limitValue);
          let messages;
          if (Array.isArray(current.messages)) {
            messages = current.messages.slice(afterValue, endIndex);
          } else {
            messages = [];
            const firstPage = Math.floor(afterValue / CONVERSATION_PAGE_SIZE);
            const lastPage = endIndex > afterValue ? Math.floor((endIndex - 1) / CONVERSATION_PAGE_SIZE) : firstPage - 1;
            for (let pageIndex = firstPage; pageIndex <= lastPage; pageIndex += 1) {
              const page = await this.ctx.storage.get(conversationPageKey(pageIndex)) || [];
              const pageStart = pageIndex * CONVERSATION_PAGE_SIZE;
              const from = Math.max(0, afterValue - pageStart);
              const to = Math.min(page.length, endIndex - pageStart);
              messages.push(...page.slice(from, to));
            }
          }
          return json({
            messages,
            version: current.version || 0,
            messageCount: count,
            nextCursor: endIndex < count ? endIndex : null,
            updatedAt: current.updatedAt || null,
          });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 30000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 30000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (request.method === "POST") {
          if (!body || typeof body !== "object" || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 2) {
            return json({ error: "Lote de mensagens inválido." }, 400);
          }
          let total = 0;
          for (const item of body.messages) {
            if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" ||
                !item.content.trim() || item.content.length > 4000 || redactSecrets(item.content) !== item.content) {
              return json({ error: "Mensagem inválida, vazia, muito longa ou com possível credencial." }, 400);
            }
            total += item.content.length;
          }
          if (total > 8000 || body.messages[0].role !== "user" ||
              (body.messages.length === 2 && body.messages[1].role !== "assistant")) {
            return json({ error: "A sequência de mensagens não é válida." }, 400);
          }
        } else if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão esperada inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(CONVERSATION_KEY) || { messages: [], version: 0, updatedAt: null };
          const legacyMessages = Array.isArray(current.messages) ? current.messages : null;
          const messageCount = Number.isSafeInteger(current.messageCount) ? current.messageCount : (legacyMessages?.length || 0);
          if (request.method === "DELETE" && body.expectedVersion !== (current.version || 0)) {
            return { conflict: true, version: current.version || 0 };
          }
          if (request.method === "DELETE") {
            const pageCount = Math.ceil(messageCount / CONVERSATION_PAGE_SIZE);
            for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
              await transaction.delete(conversationPageKey(pageIndex));
            }
            const next = { messageCount: 0, version: (current.version || 0) + 1, updatedAt: new Date().toISOString() };
            await transaction.put(CONVERSATION_KEY, next);
            return { record: { messages: [], ...next } };
          }
          if (legacyMessages?.length) {
            for (let offset = 0, pageIndex = 0; offset < legacyMessages.length; offset += CONVERSATION_PAGE_SIZE, pageIndex += 1) {
              await transaction.put(conversationPageKey(pageIndex), legacyMessages.slice(offset, offset + CONVERSATION_PAGE_SIZE));
            }
          }
          const appended = body.messages.map(item => ({
            role: item.role,
            content: item.content.trim(),
            createdAt: new Date().toISOString(),
          }));
          let nextCount = messageCount;
          for (const item of appended) {
            const pageIndex = Math.floor(nextCount / CONVERSATION_PAGE_SIZE);
            const page = await transaction.get(conversationPageKey(pageIndex)) || [];
            page.push(item);
            await transaction.put(conversationPageKey(pageIndex), page);
            nextCount += 1;
          }
          const next = { messageCount: nextCount, version: (current.version || 0) + 1, updatedAt: new Date().toISOString() };
          await transaction.put(CONVERSATION_KEY, next);
          return { record: { messages: appended, ...next } };
        });
        if (outcome.conflict) return json({ error: "O histórico foi atualizado em outra solicitação. Atualize antes de apagar.", version: outcome.version }, 409);
        return json(outcome.record);
      }
      if (isToolRuns) {
        if (request.method === "GET") {
          const record = await this.ctx.storage.get(TOOL_RUNS_KEY) || { runs: [], version: 0, updatedAt: null };
          return json(record);
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 10000) return json({ error: "Registro de execução acima do limite." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 10000) return json({ error: "Registro de execução acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        const run = body?.run;
        if (!run || typeof run !== "object" || Array.isArray(run) ||
            typeof run.runId !== "string" || !/^[a-f0-9-]{16,64}$/i.test(run.runId) ||
            typeof run.toolId !== "string" || typeof run.status !== "string" ||
            !["running", "completed", "failed", "invalid", "unsupported"].includes(run.status) ||
            JSON.stringify(run).length > 8000 || redactSecrets(JSON.stringify(run)) !== JSON.stringify(run)) {
          return json({ error: "Registro de execução inválido ou contendo possível credencial." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(TOOL_RUNS_KEY) || { runs: [], version: 0, updatedAt: null };
          const existingIndex = current.runs.findIndex(item => item.runId === run.runId);
          let runs;
          if (existingIndex >= 0) {
            const existing = current.runs[existingIndex];
            if (existing.status !== "running") return { duplicate: true, record: current };
            if (run.status === "running") {
              const previousSequence = Number(existing.output?.checkpoint?.sequence || 0);
              const nextSequence = Number(run.output?.checkpoint?.sequence || 0);
              if (!Number.isSafeInteger(nextSequence) || nextSequence <= previousSequence) return { duplicate: true, record: current };
            }
            runs = [...current.runs];
            runs[existingIndex] = run;
          } else {
            runs = [...current.runs, run].slice(-MAX_TOOL_RUNS);
          }
          const record = { runs, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(TOOL_RUNS_KEY, record);
          return { record };
        });
        if (outcome.duplicate) return json({ error: "Esta execução já foi registrada." }, 409);
        return json(outcome.record);
      }
      if (isNotifications) {
        if (request.method === "GET") {
          const stored = await this.ctx.storage.get(NOTIFICATIONS_KEY);
          const record = stored && Array.isArray(stored.notifications) && Number.isSafeInteger(stored.version)
            ? stored : emptyNotifications();
          return json({
            notifications: record.notifications,
            version: record.version,
            updatedAt: record.updatedAt || null,
            unreadCount: record.notifications.filter(item => !item.readAt).length,
          });
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2048) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 ||
            !((typeof body.id === "string" && /^[a-f0-9-]{16,64}$/i.test(body.id)) || body.all === true)) {
          return json({ error: "Informe expectedVersion e um ID válido ou all=true." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const stored = await transaction.get(NOTIFICATIONS_KEY);
          const current = stored && Array.isArray(stored.notifications) && Number.isSafeInteger(stored.version)
            ? stored : emptyNotifications();
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const readAt = new Date().toISOString();
          let changed = false;
          const notifications = current.notifications.map(item => {
            if (item.readAt) return item;
            if (body.all === true || item.id === body.id) {
              changed = true;
              return { ...item, readAt };
            }
            return item;
          });
          if (body.id && !current.notifications.some(item => item.id === body.id)) return { missing: true };
          const record = changed
            ? { notifications, version: current.version + 1, updatedAt: readAt }
            : current;
          if (changed) await transaction.put(NOTIFICATIONS_KEY, record);
          return { record };
        });
        if (outcome.conflict) return json({ error: "As notificações mudaram. Atualize antes de marcar como lida.", version: outcome.version }, 409);
        if (outcome.missing) return json({ error: "Notificação não encontrada." }, 404);
        return json({ ...outcome.record, unreadCount: outcome.record.notifications.filter(item => !item.readAt).length });
      }
      if (isJobs) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 6000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 6000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão da fila inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          let jobs = [...current.jobs];
          if (request.method === "POST") {
            const task = body.task;
            if (!task || typeof task !== "object" || Array.isArray(task) ||
                typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 120 ||
                typeof task.input !== "string" || !task.input.trim() || task.input.trim().length > 2000 ||
                redactSecrets(task.input) !== task.input) {
              return { invalid: true };
            }
            jobs.push({
              id: crypto.randomUUID(),
              title: task.title.trim(),
              input: task.input.trim(),
              status: "queued",
              checkpoint: null,
              attempts: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
            if (jobs.length > MAX_JOBS) {
              const overflow = jobs.length - MAX_JOBS;
              const terminal = jobs.filter(item => ["completed", "failed", "cancelled"].includes(item.status));
              const remove = new Set(terminal.slice(0, overflow).map(item => item.id));
              jobs = jobs.filter(item => !remove.has(item.id));
              if (jobs.length > MAX_JOBS) return { capacity: true };
            }
          } else {
            const id = typeof body.id === "string" ? body.id : "";
            const index = jobs.findIndex(job => job.id === id);
            if (index < 0) return { missing: true };
            const currentJob = jobs[index];
            const status = body.status;
            if (typeof status !== "string" || !JOB_STATUSES.has(status) ||
                !JOB_TRANSITIONS[currentJob.status]?.has(status)) return { invalidTransition: true };
            let checkpoint = currentJob.checkpoint;
            if (body.checkpoint !== undefined) {
              if (body.checkpoint !== null && (typeof body.checkpoint !== "object" ||
                  Array.isArray(body.checkpoint) || JSON.stringify(body.checkpoint).length > 3000 ||
                  redactSecrets(JSON.stringify(body.checkpoint)) !== JSON.stringify(body.checkpoint))) {
                return { invalid: true };
              }
              checkpoint = body.checkpoint;
            }
            jobs[index] = {
              ...currentJob,
              status,
              checkpoint,
              attempts: currentJob.attempts + (status === "retrying" ? 1 : 0),
              updatedAt: new Date().toISOString(),
            };
          }
          const next = { jobs, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(JOBS_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "A fila foi atualizada em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        if (outcome.capacity) return json({ error: "A fila atingiu o limite de 50 tarefas ativas ou pendentes. Conclua ou cancele tarefas antes de adicionar outra." }, 429);
        if (outcome.missing) return json({ error: "Tarefa não encontrada." }, 404);
        if (outcome.invalidTransition) return json({ error: "Transição de estado não permitida." }, 409);
        if (outcome.invalid) return json({ error: "Tarefa ou checkpoint inválido, muito longo ou com possível credencial." }, 400);
        if ((request.method === "POST" || (request.method === "PATCH" && body.status === "retrying")) && typeof this.ctx.storage.setAlarm === "function") {
          await this.ctx.storage.setAlarm(Date.now() + 1000);
        }
        return json(outcome.record);
      }
      if (isStudy) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão esperada inválida." }, 400);
        }
        let entry = null;
        if (request.method === "POST") {
          if (!body.entry || typeof body.entry !== "object" || Array.isArray(body.entry) ||
              typeof body.entry.title !== "string" || !body.entry.title.trim() || body.entry.title.length > 120 ||
              typeof body.entry.content !== "string" || !body.entry.content.trim() ||
              body.entry.content.length > MAX_STUDY_ENTRY_CHARS ||
              typeof body.entry.source !== "string" || !["study-engine", "operator"].includes(body.entry.source)) {
            return json({ error: "Registro de estudo inválido ou acima do limite." }, 400);
          }
          entry = {
            id: crypto.randomUUID(),
            title: body.entry.title.trim(),
            content: body.entry.content.trim(),
            source: body.entry.source,
            createdAt: new Date().toISOString(),
          };
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const next = {
            entries: request.method === "DELETE" ? [] : [...current.entries, entry].slice(-MAX_STUDY_ENTRIES),
            version: current.version + 1,
            updatedAt: new Date().toISOString(),
          };
          await transaction.put(STUDY_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "O diário foi atualizado em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        return json(outcome.record);
      }
      if (request.method === "GET") {
        const current = await this.ctx.storage.get(MEMORY_KEY) || emptyRecord();
        return json(current);
      }

      const length = Number(request.headers.get("content-length") || 0);
      if (!Number.isSafeInteger(length) || length > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
        return json({ error: "Versão esperada inválida." }, 400);
      }

      let content = "";
      if (request.method === "PUT") {
        if (typeof body.content !== "string") return json({ error: "O conteúdo da memória deve ser texto." }, 400);
        content = body.content.trim();
        if (!content || content.length > MAX_MEMORY_CHARS) {
          return json({ error: "A memória deve conter entre 1 e 8.000 caracteres." }, 400);
        }
      }

      // Version check and write must be one SQLite transaction. Without this,
      // two concurrent requests can both read the same version and overwrite
      // each other while both appear to have succeeded.
      const outcome = await this.ctx.storage.transaction(async transaction => {
        const current = await transaction.get(MEMORY_KEY) || emptyRecord();
        if (body.expectedVersion !== current.version) {
          return { conflict: true, version: current.version };
        }
        const next = {
          content,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        await transaction.put(MEMORY_KEY, next);
        return { record: next };
      });

      if (outcome.conflict) {
        return json({
          error: "A memória foi atualizada em outra solicitação. Recarregue antes de salvar.",
          version: outcome.version,
        }, 409);
      }
      return json(outcome.record);
    } catch (error) {
      console.error("NASH memory storage failed:", error);
      const diagnostic = this.env.NASH_DEBUG === "true"
        ? { diagnostic: String(error?.message || error || "unknown").slice(0, 240) }
        : {};
      return json({ error: "Não foi possível acessar a memória persistente.", ...diagnostic }, 500);
    }
  }
}
