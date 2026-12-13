"use strict";
/* NASH OPERATIONS CENTER Ω — somente leitura.
   Lê ../state/missions.json via fetch. Sem backend, sem segredos, sem CDN.
   Botões são desabilitados de propósito: nada aqui inicia/pausa/retoma/cancela. */

const STATE_URL = "../state/missions.json";
const PENDING_LABEL = "(pendente — sem backend conectado)";
const WAITING_STATES = new Set(["WAITING", "QUEUED"]);
const RUNNING_STATES = new Set(["RUNNING", "RETRYING", "VALIDATING"]);
const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 };

// Mesmos padrões de src/redact.js: o painel nunca exibe segredo, mesmo se
// o estado versionado contiver um por engano. Chave sensível é detectada
// por segmento (separadores _/-/. ou camelCase), nunca substring solta:
// senha/secret_key/authToken/session_id casam; author/secretaria não.
const ci = (word) =>
  word.split("").map((letter) => `[${letter.toLowerCase()}${letter.toUpperCase()}]`).join("");
const ciAny = (words) => `(?:${words.map(ci).join("|")})`;
const REDACT_CORE = ciAny([
  "authorization", "oauth", "password", "passwd", "passphrase", "senha",
  "secret", "token", "credential", "session", "cookie", "apikey", "pwd",
  "auth",
]);
const REDACT_KEY = String.raw`(?:` +
  String.raw`(?:[A-Za-z][A-Za-z0-9]*[_.\-])*${REDACT_CORE}(?:[sS]|[eE][sS])?\d*(?:[_-][A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*|[A-Z][A-Za-z0-9]*)?` +
  String.raw`|[A-Za-z][a-z0-9]*(?:Password|Passwd|Passphrase|Senha|Secret|Token|Session|Credential|Authorization|Cookie|Oauth|Auth)(?:[A-Z][A-Za-z0-9]*|\d*)?` +
  String.raw`|(?:[A-Za-z][A-Za-z0-9]*[_.\-])*${ciAny(["api", "private", "access", "encryption", "signing", "master", "ssh", "pgp", "gpg", "client", "server"])}[_-]?${ci("key")}(?:[_-][A-Za-z0-9]+|[A-Z][A-Za-z0-9]*)?` +
  String.raw`|[A-Za-z]+${ciAny(["password", "passwd", "passphrase", "senha", "secret", "token", "session", "credential", "credentials"])}` +
  String.raw`)`;
const REDACT_VALUE = String.raw`(?:\\?"[^"\n]*\\?"|\\?'[^'\n]*\\?'|"[^\"]*"|'[^']*'|[^\s,;}\]<]+)`;
const REDACT_PATTERNS = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, () => "[REDACTED]"],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g, () => "[REDACTED]"],
  [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, () => "[REDACTED]"],
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]+/g, () => "[REDACTED]"],
  [/\b(?:sk|sb_secret)[-_][A-Za-z0-9._~+/=-]+/g, () => "[REDACTED]"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, () => "[REDACTED]"],
  [/\bxox[baprs]-[A-Za-z0-9-]+/g, () => "[REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, () => "[REDACTED]"],
  [new RegExp(String.raw`([?&])(${REDACT_KEY})=([^&\s]*)`, "g"),
    (_match, prefix, key) => `${prefix}${key}=[REDACTED]`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+(@)/gi, (_match, prefix, suffix) => `${prefix}[REDACTED]${suffix}`],
  [new RegExp(String.raw`<(${REDACT_KEY})(\s[^>]*)?>([^<]*)<\/\1>`, "g"),
    (_match, tag, attributes = "") => `<${tag}${attributes}>[REDACTED]</${tag}>`],
  [new RegExp(String.raw`(?<![A-Za-z0-9_-])(--${REDACT_KEY})(\s*=\s*|\s+)(?!\[REDACTED\]|--)(${REDACT_VALUE})`, "g"),
    (_match, flag, separator) => `${flag}${separator}[REDACTED]`],
  [new RegExp(String.raw`(?<![A-Za-z0-9_-])(\\?["']?)(${REDACT_KEY})(\\?["']?\s*[:=]\s*)(?!\[REDACTED\])(${REDACT_VALUE})`, "g"),
    (_match, prefix, key, separator) => `${prefix}${key}${separator}[REDACTED]`],
];

function redactText(value) {
  return REDACT_PATTERNS.reduce(
    (text, [pattern, replacer]) => text.replace(pattern, replacer),
    String(value),
  );
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = redactText(text);
  if (className) node.className = className;
  return node;
}

function formatDate(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
  }).format(date);
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return `${formatted} (checkpoint no futuro em relação a este aparelho)`;
  const minutes = Math.floor(diffMs / 60000);
  const relative = minutes < 1 ? "agora há pouco"
    : minutes < 60 ? `há ${minutes} min`
    : minutes < 1440 ? `há ${Math.floor(minutes / 60)} h`
    : `há ${Math.floor(minutes / 1440)} d`;
  return `${formatted} · ${relative}`;
}

function declared(value) {
  return value == null || value === "" ? "não declarado" : String(value);
}

function listOrNone(items) {
  return Array.isArray(items) && items.length ? items.join(", ") : "nenhuma declarada";
}

function renderSummary(missions) {
  const count = (predicate) => missions.filter(predicate).length;
  const stats = [
    ["Total", missions.length],
    ["Em andamento", count((m) => RUNNING_STATES.has(m.state))],
    ["Aguardando", count((m) => WAITING_STATES.has(m.state))],
    ["Bloqueadas", count((m) => m.state === "BLOCKED")],
    ["Concluídas", count((m) => m.state === "COMPLETED")],
    ["Falhas", count((m) => m.state === "FAILED")],
    ["Canceladas", count((m) => m.state === "CANCELLED")],
  ];
  const box = document.getElementById("resumo");
  box.replaceChildren(...stats.map(([label, value]) => {
    const card = el("div", null, "stat");
    card.setAttribute("role", "listitem");
    card.append(el("b", value), el("span", label));
    return card;
  }));

  const sumDeclared = (pick) => missions.reduce((total, m) => total + pick(m.resources || {}), 0);
  const resources = [
    `Arquivos declarados: ${sumDeclared((r) => (r.files || []).length)}`,
    `Branches declaradas: ${sumDeclared((r) => (r.branch ? 1 : 0))} de ${missions.length} missões`,
    `Bancos declarados: ${sumDeclared((r) => (r.database || []).length)}`,
    `APIs declaradas: ${sumDeclared((r) => (r.apis || []).length)}`,
    `CPU declarada total: ${sumDeclared((r) => r.cpu ?? 0)}; memória: ${sumDeclared((r) => r.memoryMb ?? 0)} MB; storage: ${sumDeclared((r) => r.storageMb ?? 0)} MB; API: ${sumDeclared((r) => r.apiUnits ?? 0)} unidade(s) (valores não declarados não entram na soma)`,
  ];
  const resourcesBox = document.getElementById("recursos");
  const list = el("ul");
  list.append(...resources.map((item) => el("li", item)));
  resourcesBox.replaceChildren(el("strong", "Recursos declarados"), list);
}

function definitionList(pairs) {
  const dl = el("dl");
  for (const [term, value] of pairs) dl.append(el("dt", term), el("dd", value));
  return dl;
}

function renderMission(mission) {
  const r = mission.resources || {};
  const checkpoint = mission.checkpoint || {};
  const card = el("article", null, "missao");
  card.setAttribute("aria-labelledby", `missao-${mission.id}`);

  const title = el("h3", mission.name || mission.id);
  title.id = `missao-${mission.id}`;
  const badges = el("div", null, "badges");
  const stateBadge = el("span", mission.state || "—", "badge");
  stateBadge.dataset.state = mission.state || "";
  badges.append(stateBadge, el("span", mission.priority || "—", "badge"));
  const header = el("header");
  header.append(title, badges);

  const result = mission.result == null ? "—"
    : typeof mission.result === "string" ? redactText(mission.result)
    : redactText(mission.result.summary || "Resultado registrado (detalhes não exibidos no painel)");
  const error = mission.error == null ? "—" : redactText(mission.error.message || mission.error.code || "Erro registrado");

  const details = definitionList([
    ["Objetivo", redactText(mission.objective || "—")],
    ["Responsável", `${mission.responsible || "—"} (dono: ${mission.owner || "—"})`],
    ["Dependências", listOrNone(mission.dependencies)],
    ["Branch", declared(r.branch)],
    ["Ambiente", declared(r.environment)],
    ["Arquivos", listOrNone(r.files)],
    ["Banco de dados", listOrNone(r.database)],
    ["APIs", listOrNone(r.apis)],
    ["CPU / memória / storage / API", `${declared(r.cpu)} / ${r.memoryMb == null ? "não declarado" : `${r.memoryMb} MB`} / ${r.storageMb == null ? "não declarado" : `${r.storageMb} MB`} / ${declared(r.apiUnits)}`],
    ["Checkpoint", redactText(checkpoint.summary || "—")],
    ["Etapas concluídas", listOrNone(checkpoint.completedSteps)],
    ["Checkpoint atualizado", formatDate(checkpoint.updatedAt)],
    ["Criada / atualizada", `${formatDate(mission.createdAt)} → ${formatDate(mission.updatedAt)}`],
    ["Tentativas", mission.attempts == null ? "—" : mission.attempts],
    ["Pausada", mission.paused ? "sim" : "não"],
    ["Último heartbeat", formatDate(mission.lastHeartbeatAt)],
    ["Erro", error],
    ["Logs registrados", Array.isArray(mission.logs) ? mission.logs.length : "—"],
    ["Resultado", result],
    ["Próxima ação", redactText(mission.nextAction || "—")],
  ]);

  const controls = el("div", null, "controles");
  controls.setAttribute("aria-label", `Controles de ${mission.name || mission.id} (pendentes)`);
  for (const action of ["Iniciar", "Pausar", "Retomar", "Cancelar"]) {
    const button = el("button", `${action} ${PENDING_LABEL}`);
    button.type = "button";
    button.disabled = true;
    button.setAttribute("aria-disabled", "true");
    button.title = "Sem backend conectado nesta etapa";
    controls.append(button);
  }

  card.append(header, details, controls);
  return card;
}

async function load() {
  const missionsBox = document.getElementById("missoes");
  const updated = document.getElementById("atualizado");
  try {
    const response = await fetch(STATE_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status} ao ler ${STATE_URL}`);
    const data = await response.json();
    const missions = Array.isArray(data) ? data : data.missions;
    if (!Array.isArray(missions)) throw new Error("missions.json sem lista de missões");
    updated.textContent = redactText(`Estado atualizado em: ${formatDate(data.updatedAt)}`);
    renderSummary(missions);
    missionsBox.replaceChildren(
      ...(missions.length
        ? [...missions]
            .sort((a, b) => (PRIORITY_RANK[a.priority] ?? 99) - (PRIORITY_RANK[b.priority] ?? 99) || String(a.createdAt).localeCompare(String(b.createdAt)))
            .map(renderMission)
        : [el("p", "Nenhuma missão registrada.")]),
    );
  } catch (error) {
    updated.textContent = "Não foi possível carregar o estado.";
    const box = el("div", null, "erro");
    box.setAttribute("role", "alert");
    box.append(
      el("strong", "Falha ao ler ../state/missions.json. "),
      el("span", `${error.message}. Sirva a pasta operations/ por HTTP local (file:// pode bloquear fetch) e recarregue.`),
    );
    missionsBox.replaceChildren(box);
  }
}

load();
