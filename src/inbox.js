/* OPERAÇÃO PONTE — OPERAÇÃO TWO: NASH INBOX (fatia 1+2).
 * Registro único de missões e mensagens da casa, persistido no Durable
 * Object existente (NashMemory) sob uma chave própria — módulo com
 * fronteira, sem motor novo. A lógica aqui é pura sobre o estado
 * { missions, messages, version }; o DO aplica cada ação dentro de uma
 * transação, o que torna claim e idempotência atômicos.
 *
 * Identidades: "dono" (login existente, acesso total) e "muse" (token
 * próprio, escopos limitados: ler, postar missão/mensagem, assumir,
 * postar resultado — nunca concluir, aprovar ou administrar) e "gpt"
 * (MISSÃO Ω-02, via MCP OAuth: cria missão/mensagem e lê — nunca
 * claim, resultado, transição, concluir ou aprovar). Nenhuma missão é apagada: cancelamento e falha
 * são estados terminais consultáveis. */

export const INBOX_KEY = "nash:inbox:v1";
export const MAX_INBOX_MISSIONS = 500;
export const MAX_INBOX_MESSAGES = 1000;
const MAX_TITLE = 160;
const MAX_TEXT = 4000;
const MAX_IDEMPOTENCY_KEY = 200;
const MAX_EVIDENCE_ITEMS = 20;
const MAX_EVIDENCE_TEXT = 500;
const LEASE_MS = 15 * 60 * 1000;

export const MISSION_STATES = [
  "RECEIVED", "QUEUED", "RUNNING", "REVIEW", "COMPLETED",
  "PAUSED", "BLOCKED", "FAILED", "CANCELLED",
];

/* Transições genéricas (endpoint /transition). Claim e resultado têm
 * rotas próprias porque carregam lease e conteúdo. */
const TRANSITIONS = {
  RECEIVED: ["QUEUED", "BLOCKED", "PAUSED", "CANCELLED"],
  QUEUED: ["BLOCKED", "PAUSED", "CANCELLED"],
  RUNNING: ["QUEUED", "BLOCKED", "PAUSED", "FAILED", "CANCELLED"],
  REVIEW: ["COMPLETED", "QUEUED"],
  PAUSED: ["QUEUED", "CANCELLED"],
  BLOCKED: ["QUEUED", "CANCELLED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};
/* Só o dono conclui, pausa, retoma, cancela ou devolve para ajuste. */
const OWNER_ONLY_TARGETS = new Set(["COMPLETED", "PAUSED", "CANCELLED"]);

export function emptyInbox() {
  return { missions: [], messages: [], version: 0, updatedAt: null };
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}
function fail(status, error) {
  return { status, body: { error }, changed: false };
}
function event(actor, tipo, detalhe, now) {
  return { em: new Date(now).toISOString(), ator: actor, tipo, ...(detalhe ? { detalhe } : {}) };
}
function fingerprint(parts) {
  return parts.join("\u0000");
}

function createMission(state, actor, input, now) {
  if (!isRecord(input)) return fail(400, "Missão inválida.");
  const titulo = cleanText(input.titulo, MAX_TITLE);
  const descricao = cleanText(input.descricao, MAX_TEXT);
  const key = cleanText(input.idempotencyKey, MAX_IDEMPOTENCY_KEY);
  if (!titulo) return fail(400, "Título da missão é obrigatório (até 160 caracteres).");
  if (!descricao) return fail(400, "Descrição da missão é obrigatória (até 4.000 caracteres).");
  if (!key) return fail(400, "idempotencyKey é obrigatória para não duplicar a missão.");
  const prioridade = ["P0", "P1", "P2", "P3"].includes(input.prioridade) ? input.prioridade : "P2";
  if (prioridade === "P0" && actor !== "dono") return fail(403, "Só o dono cria missão P0.");
  const print = fingerprint([titulo, descricao, prioridade]);
  const existing = state.missions.find(m => m.origem === actor && m.idempotencyKey === key);
  if (existing) {
    if (existing.fingerprint !== print) {
      return fail(409, "idempotencyKey já usada com conteúdo diferente.");
    }
    return { status: 200, body: { mission: existing, duplicated: true }, changed: false };
  }
  if (state.missions.length >= MAX_INBOX_MISSIONS) {
    return fail(429, "A inbox atingiu o limite de missões registradas.");
  }
  const em = new Date(now).toISOString();
  const mission = {
    id: "msn_" + crypto.randomUUID(),
    idempotencyKey: key,
    fingerprint: print,
    origem: actor,
    criadaPor: actor,
    recebidaEm: em,
    prioridade,
    titulo,
    descricao,
    estado: "QUEUED",
    responsavel: null,
    lease: null,
    tentativas: 0,
    resultado: null,
    respostaNash: null,
    evidencias: [],
    bloqueio: null,
    eventos: [
      event(actor, "criada", "RECEIVED", now),
      event("nash", "enfileirada", "RECEIVED → QUEUED (validada)", now),
    ],
    atualizadaEm: em,
  };
  state.missions.push(mission);
  return { status: 201, body: { mission }, changed: true };
}

function findMission(state, id) {
  return typeof id === "string" ? state.missions.find(m => m.id === id) || null : null;
}

function claimMission(state, actor, input, now) {
  const mission = findMission(state, input?.id);
  if (!mission) return fail(404, "Missão não encontrada.");
  const leaseExpired = mission.estado === "RUNNING" && mission.lease &&
    Date.parse(mission.lease.expiraEm) <= now;
  if (mission.estado !== "QUEUED" && !leaseExpired) {
    return fail(409, mission.estado === "RUNNING"
      ? "Missão já assumida por " + (mission.responsavel || "outro agente") + "."
      : "Missão em estado " + mission.estado + " não pode ser assumida.");
  }
  if (leaseExpired) {
    mission.eventos.push(event("nash", "lease_expirado", "responsável anterior: " + mission.responsavel, now));
    mission.tentativas += 1;
  }
  mission.estado = "RUNNING";
  mission.responsavel = actor;
  mission.lease = { dono: actor, expiraEm: new Date(now + LEASE_MS).toISOString() };
  mission.atualizadaEm = new Date(now).toISOString();
  mission.eventos.push(event(actor, "assumida", "QUEUED → RUNNING", now));
  return { status: 200, body: { mission }, changed: true };
}

function resultMission(state, actor, input, now) {
  const mission = findMission(state, input?.id);
  if (!mission) return fail(404, "Missão não encontrada.");
  if (mission.estado !== "RUNNING") {
    return fail(409, "Só missão RUNNING recebe resultado (estado atual: " + mission.estado + ").");
  }
  if (actor !== "dono" && mission.responsavel !== actor) {
    return fail(403, "Só o responsável atual posta resultado nesta missão.");
  }
  const resumo = cleanText(input.resumo, MAX_TEXT);
  if (!resumo) return fail(400, "Resumo do resultado é obrigatório (até 4.000 caracteres).");
  let evidencias = [];
  if (input.evidencias !== undefined) {
    if (!Array.isArray(input.evidencias) || input.evidencias.length > MAX_EVIDENCE_ITEMS ||
        input.evidencias.some(item => !cleanText(item, MAX_EVIDENCE_TEXT))) {
      return fail(400, "Evidências inválidas (até 20 itens de 500 caracteres).");
    }
    evidencias = input.evidencias.map(item => item.trim());
  }
  const em = new Date(now).toISOString();
  mission.resultado = { resumo, entreguePor: actor, em };
  mission.evidencias = evidencias.map(ref => ({ ref, autor: actor, em }));
  mission.estado = "REVIEW";
  mission.lease = null;
  mission.atualizadaEm = em;
  mission.eventos.push(event(actor, "resultado", "RUNNING → REVIEW", now));
  return { status: 200, body: { mission }, changed: true };
}

function transitionMission(state, actor, input, now) {
  const mission = findMission(state, input?.id);
  if (!mission) return fail(404, "Missão não encontrada.");
  const para = input?.para;
  if (!MISSION_STATES.includes(para)) return fail(400, "Estado de destino inválido.");
  if (actor !== "dono" && (OWNER_ONLY_TARGETS.has(para) ||
      (mission.estado === "REVIEW" && para === "QUEUED") ||
      (mission.estado === "PAUSED" && para === "QUEUED") ||
      (mission.estado === "BLOCKED" && para === "QUEUED"))) {
    return fail(403, "Essa transição é só do dono. Convidada posta resultado; concluir é ato do dono.");
  }
  if (!TRANSITIONS[mission.estado].includes(para)) {
    return fail(409, "Transição inválida: " + mission.estado + " → " + para + ".");
  }
  const de = mission.estado;
  mission.estado = para;
  if (para === "BLOCKED") {
    mission.bloqueio = {
      motivo: cleanText(input.motivo, MAX_EVIDENCE_TEXT) || "bloqueio declarado",
      classe: ["credencial", "quota", "autorizacao", "externo"].includes(input.classe) ? input.classe : "externo",
      desde: new Date(now).toISOString(),
    };
  } else if (de === "BLOCKED") {
    mission.bloqueio = null;
  }
  if (para !== "RUNNING") mission.lease = null;
  if (para === "QUEUED" && de === "REVIEW") mission.responsavel = null;
  mission.atualizadaEm = new Date(now).toISOString();
  mission.eventos.push(event(actor, "transicao", de + " → " + para, now));
  return { status: 200, body: { mission }, changed: true };
}

export const MESSAGE_RECIPIENTS = ["equipe", "nash", "muse", "vesper", "gpt", "claude", "gemini", "mistral", "grok", "huggingchat", "perplexity", "cursor", "antigravity"];

/* Broadcast Equipe: mandar a info pras IAs e receber a resposta de
 * cada uma de volta. Só agentes conectados/provados entram na lista
 * de aguardando (o Nash responde pelo caminho automático próprio);
 * quem não agir fica visível como pendente — nada simulado. */
export const BROADCAST_AGENTS = ["muse", "gpt", "claude", "gemini", "mistral", "grok"];

function createMessage(state, actor, input, now) {
  if (!isRecord(input)) return fail(400, "Mensagem inválida.");
  /* Team Chat Etapa 4: destinatário explícito (roteamento
   * determinístico). Default "equipe" preserva o comportamento
   * anterior; só nash/equipe geram resposta automática do Nash —
   * os demais ficam registrados aguardando o agente real. */
  const destinatario = input.destinatario === undefined ? "equipe" : input.destinatario;
  if (!MESSAGE_RECIPIENTS.includes(destinatario)) {
    return fail(400, "Destinatário inválido.");
  }
  const texto = cleanText(input.texto, MAX_TEXT);
  if (!texto) return fail(400, "Texto da mensagem é obrigatório (até 4.000 caracteres).");
  const key = input.idempotencyKey === undefined
    ? null
    : cleanText(input.idempotencyKey, MAX_IDEMPOTENCY_KEY);
  if (input.idempotencyKey !== undefined && !key) return fail(400, "idempotencyKey inválida.");
  if (key) {
    const existing = state.messages.find(m => m.origem === actor && m.idempotencyKey === key);
    if (existing) {
      if (existing.texto !== texto || (existing.destinatario || "equipe") !== destinatario) return fail(409, "idempotencyKey já usada com conteúdo diferente.");
      return { status: 200, body: { message: existing, duplicated: true }, changed: false };
    }
  }
  if (state.messages.length >= MAX_INBOX_MESSAGES) {
    return fail(429, "A inbox atingiu o limite de mensagens registradas.");
  }
  const message = {
    id: "msg_" + crypto.randomUUID(),
    idempotencyKey: key,
    origem: actor,
    destinatario,
    texto,
    estado: "registrada",
    respostaId: null,
    erro: null,
    em: new Date(now).toISOString(),
    ...(destinatario === "equipe" ? {
      broadcast: {
        aguardando: BROADCAST_AGENTS.filter(a => a !== actor),
        respostas: {},
      },
    } : {}),
  };
  state.messages.push(message);
  return { status: 201, body: { message }, changed: true };
}

/* Resposta vinculada de um agente (broadcast ou direta). Idempotente
 * por agente+original: reenvio devolve a resposta já registrada. */
function replyMessage(state, actor, input, now) {
  if (!BROADCAST_AGENTS.includes(actor)) {
    return fail(403, "Só agentes da equipe respondem pela inbox.");
  }
  const original = state.messages.find(m => m.id === input?.id);
  if (!original) return fail(404, "Mensagem não encontrada.");
  const isBroadcast = Boolean(original.broadcast);
  if (!isBroadcast && original.destinatario !== actor) {
    return fail(403, "Esta mensagem não foi endereçada a você nem à equipe.");
  }
  if (isBroadcast && original.broadcast.respostas?.[actor]) {
    const existing = state.messages.find(m => m.id === original.broadcast.respostas[actor]);
    return { status: 200, body: { message: original, reply: existing || null, duplicated: true }, changed: false };
  }
  const texto = cleanText(input?.texto, MAX_TEXT);
  if (!texto) return fail(400, "Texto da resposta é obrigatório (até 4.000 caracteres).");
  if (state.messages.length >= MAX_INBOX_MESSAGES) {
    return fail(429, "A inbox atingiu o limite de mensagens registradas.");
  }
  const reply = {
    id: "msg_" + crypto.randomUUID(),
    idempotencyKey: null,
    origem: actor,
    destinatario: original.origem,
    texto,
    estado: "registrada",
    respostaA: original.id,
    em: new Date(now).toISOString(),
  };
  state.messages.push(reply);
  if (isBroadcast) {
    original.broadcast.respostas = original.broadcast.respostas || {};
    original.broadcast.respostas[actor] = reply.id;
    original.broadcast.aguardando = (original.broadcast.aguardando || []).filter(a => a !== actor);
  } else {
    original.estado = "respondida";
    original.respostaId = reply.id;
  }
  return { status: 201, body: { message: original, reply }, changed: true };
}

/* Registra a resposta do Nash (origem nash) e fecha o estado da mensagem
 * original. Ação interna: só o próprio Worker chama, após a IA responder
 * ou falhar — nunca inventa resposta. */
function completeMessage(state, input, now) {
  const original = state.messages.find(m => m.id === input?.id);
  if (!original) return fail(404, "Mensagem não encontrada.");
  if (original.estado !== "registrada" && original.estado !== "falha_resposta") {
    return { status: 200, body: { message: original, duplicated: true }, changed: false };
  }
  let reply = null;
  if (typeof input.replyText === "string" && input.replyText.trim()) {
    if (state.messages.length >= MAX_INBOX_MESSAGES) {
      return fail(429, "A inbox atingiu o limite de mensagens registradas.");
    }
    reply = {
      id: "msg_" + crypto.randomUUID(),
      idempotencyKey: null,
      origem: "nash",
      texto: input.replyText.trim().slice(0, MAX_TEXT),
      estado: "registrada",
      respostaA: original.id,
      modelo: typeof input.model === "string" ? input.model.slice(0, 120) : null,
      em: new Date(now).toISOString(),
    };
    state.messages.push(reply);
    original.estado = "respondida";
    original.respostaId = reply.id;
    original.erro = null;
  } else {
    original.estado = "falha_resposta";
    original.erro = cleanText(input.error, MAX_EVIDENCE_TEXT) ||
      "O Nash não conseguiu responder agora.";
  }
  return { status: 200, body: { message: original, reply }, changed: true };
}

/* Aplica uma ação sobre o estado (mutando a cópia do DO) e devolve
 * { status, body, changed }. `actor` é "dono" | "muse" já autenticado
 * pela borda; ações internas do sistema usam actor "nash". */
export function applyInboxAction(state, actor, action, input, now = Date.now()) {
  if (!isRecord(state) || !Array.isArray(state.missions) || !Array.isArray(state.messages)) {
    return fail(500, "Estado da inbox inválido.");
  }
  if ((["gpt", "claude", "grok", "mistral", "gemini", "huggingchat", "perplexity", "cursor", "antigravity"].includes(actor) || actor.startsWith("conselho-")) && ["claim-mission", "result-mission", "transition-mission"].includes(action)) {
    return fail(403, "As IAs convidadas planejam e consultam; executar, postar resultado e concluir não são delas.");
  }
  switch (action) {
    case "create-mission": return createMission(state, actor, input, now);
    case "list-missions": {
      const estado = typeof input?.estado === "string" ? input.estado : null;
      const missions = estado
        ? state.missions.filter(m => m.estado === estado)
        : state.missions;
      return { status: 200, body: { missions }, changed: false };
    }
    case "get-mission": {
      const mission = findMission(state, input?.id);
      return mission
        ? { status: 200, body: { mission }, changed: false }
        : fail(404, "Missão não encontrada.");
    }
    case "claim-mission": return claimMission(state, actor, input, now);
    case "result-mission": return resultMission(state, actor, input, now);
    case "transition-mission": return transitionMission(state, actor, input, now);
    case "create-message": return createMessage(state, actor, input, now);
    case "reply-message": return replyMessage(state, actor, input, now);
    case "complete-message":
      if (actor !== "nash") return fail(403, "Ação interna do Nash.");
      return completeMessage(state, input, now);
    case "mission-reply": {
      if (actor !== "nash") return fail(403, "Ação interna do Nash.");
      const mission = findMission(state, input?.id);
      if (!mission) return fail(404, "Missão não encontrada.");
      if (mission.respostaNash?.texto) return { status: 200, body: { mission, duplicated: true }, changed: false };
      const texto = cleanText(input.texto, MAX_TEXT);
      /* origem "sistema": confirmação determinística sem IA (cota
       * 4006). Só a ação interna (actor nash) grava; nunca se passa
       * por resposta do Nash. */
      const origem = input.origem === "sistema" ? "sistema" : "nash";
      mission.respostaNash = texto
        ? { texto, origem, modelo: origem === "sistema" ? null : typeof input.modelo === "string" ? input.modelo.slice(0, 120) : null, em: new Date(now).toISOString() }
        : { texto: null, origem, erro: cleanText(input.erro, MAX_EVIDENCE_TEXT) || "O Nash não conseguiu confirmar agora.", em: new Date(now).toISOString() };
      mission.eventos.push(event(origem, texto ? (origem === "sistema" ? "confirmacao_sistema" : "confirmacao") : "confirmacao_falhou", texto ? "recebimento confirmado" : mission.respostaNash.erro, now));
      mission.atualizadaEm = new Date(now).toISOString();
      return { status: 200, body: { mission }, changed: true };
    }
    case "council-opinion": {
      /* Opinião do Conselho de IAs (modelos Workers AI): ação interna,
       * gravada com autoria própria do agente-modelo. Só opina — não
       * altera missão nenhuma. */
      if (actor !== "nash") return fail(403, "Ação interna do Nash.");
      const agente = typeof input?.agente === "string" && /^conselho-[a-z]+$/.test(input.agente)
        ? input.agente : null;
      const texto = cleanText(input?.texto, MAX_TEXT);
      if (!agente || !texto) return fail(400, "Opinião do conselho inválida.");
      if (state.messages.length >= MAX_INBOX_MESSAGES) {
        return fail(429, "A inbox atingiu o limite de mensagens registradas.");
      }
      const message = {
        id: "msg_" + crypto.randomUUID(),
        idempotencyKey: null,
        origem: agente,
        texto,
        estado: input?.ok === false ? "falha_resposta" : "registrada",
        respostaId: null,
        erro: input?.ok === false ? cleanText(input?.erro, MAX_EVIDENCE_TEXT) : null,
        modelo: typeof input?.modelo === "string" ? input.modelo.slice(0, 120) : null,
        missaoId: typeof input?.missaoId === "string" ? input.missaoId.slice(0, 80) : null,
        em: new Date(now).toISOString(),
      };
      state.messages.push(message);
      return { status: 201, body: { message }, changed: true };
    }
    case "list-messages": {
      const limit = Number.isSafeInteger(input?.limit)
        ? Math.min(Math.max(input.limit, 1), 200)
        : 50;
      /* pendentesPara: o que este agente ainda deve responder
       * (broadcast aguardando ele, ou direta sem resposta). */
      const pendentesPara = typeof input?.pendentesPara === "string" ? input.pendentesPara : null;
      const all = pendentesPara
        ? state.messages.filter(m =>
            (m.broadcast?.aguardando || []).includes(pendentesPara) ||
            (m.destinatario === pendentesPara && m.estado === "registrada" && !m.respostaId))
        : state.messages;
      return { status: 200, body: { messages: all.slice(-limit) }, changed: false };
    }
    default: return fail(400, "Ação da inbox desconhecida.");
  }
}
