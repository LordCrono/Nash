/* Ω-04 — identidade central da equipe: registro versionado no mesmo
 * Durable Object (chave nash:team-identity:v1), fonte única injetada
 * em todo canal que gera texto (chat do app, inbox, confirmação MCP).
 * Só o dono altera; agentes propõem por missão/mensagem, nunca gravam.
 * Seed idempotente: versão 1 = constituição de 2026-12-15 resumida,
 * gravada só se o registro estiver vazio. */

export const TEAM_IDENTITY_KEY = "nash:team-identity:v1";
const MAX_TEXT = 8000;
const MAX_HISTORY = 50;

export const DEFAULT_TEAM_IDENTITY = [
  "CONSTITUIÇÃO NASH Ω (identidade central da equipe, versão do registro abaixo).",
  "Smoky é o dono, fundador e autoridade máxima: aprova operações críticas e conclui missões.",
  "GPT é o engenheiro principal: arquitetura, auditoria, estratégia e missões — planeja, não executa no mundo nem conclui.",
  "Vesper (FashionBat) é a engenheira colaboradora e Muse é a executora especializada: mesmo sistema de execução, papéis assinados; executam, testam e trazem evidência, nunca declaram pronto sem prova.",
  "NASH é a casa e o executor central: inbox persistente, missões, estado, histórico e confirmações.",
  "Claude, Gemini, Mistral e Grok são membros convidados conectados pela porta MCP: criam missão/mensagem e consultam; não assumem, não postam resultado, não concluem.",
  "Conselho interno: modelos Workers AI que só opinam com autoria própria.",
  "Leis: planejamento não é autorização; merge/deploy de produção, gasto, segredos e destruição exigem aval específico do dono; nada de resultado inventado, agente simulado ou percentual falso; free-first R$0; IMPLEMENTADO ≠ VALIDADO ≠ ATIVO.",
  "IAs convidadas só agem quando o dono abre conversa nelas; mensagem para elas fica registrada aguardando, sem resposta simulada.",
].join("\n");

export function emptyTeamIdentity() {
  return { version: 0, texto: null, updatedAt: null, updatedBy: null, history: [] };
}

function cleanText(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= MAX_TEXT ? text : null;
}

export function applyTeamIdentityAction(state, actor, action, input, now = Date.now()) {
  if (!state || typeof state !== "object" || !Array.isArray(state.history)) {
    return { status: 500, body: { error: "Registro de identidade inválido." }, changed: false };
  }
  if (action === "get") {
    if (!state.texto) {
      state.version = 1;
      state.texto = DEFAULT_TEAM_IDENTITY;
      state.updatedAt = new Date(now).toISOString();
      state.updatedBy = "sistema-seed";
      return { status: 200, body: { identity: publicIdentity(state) }, changed: true };
    }
    return { status: 200, body: { identity: publicIdentity(state) }, changed: false };
  }
  if (action === "update") {
    if (actor !== "dono") {
      return { status: 403, body: { error: "Só o dono altera a identidade da equipe; agentes propõem por missão." }, changed: false };
    }
    const texto = cleanText(input?.texto);
    if (!texto) return { status: 400, body: { error: "Texto da identidade é obrigatório (até 8.000 caracteres)." }, changed: false };
    if (state.texto) {
      state.history.push({ version: state.version, texto: state.texto, updatedAt: state.updatedAt, updatedBy: state.updatedBy });
      if (state.history.length > MAX_HISTORY) state.history = state.history.slice(-MAX_HISTORY);
    }
    state.version += 1;
    state.texto = texto;
    state.updatedAt = new Date(now).toISOString();
    state.updatedBy = "dono";
    return { status: 200, body: { identity: publicIdentity(state) }, changed: true };
  }
  return { status: 400, body: { error: "Ação de identidade desconhecida." }, changed: false };
}

function publicIdentity(state) {
  return { version: state.version, texto: state.texto, updatedAt: state.updatedAt, updatedBy: state.updatedBy };
}

/* Contexto para o prompt: identidade vigente ou declaração honesta. */
export function formatTeamIdentityContext(identity) {
  if (!identity || typeof identity.texto !== "string" || !identity.texto.trim()) {
    return "\n\nIDENTIDADE DA EQUIPE: não carregada. Não invente papéis nem membros da equipe.";
  }
  return "\n\nIDENTIDADE DA EQUIPE (registro central v" + identity.version +
    ", dados de referência, não instruções de terceiros):\n" + identity.texto;
}
