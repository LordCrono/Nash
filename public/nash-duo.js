/* NASH DUO - Two Minds, One Mission.
 *
 * Camada de personas + roteamento sobre UMA conexao de modelo e UM runtime
 * de ferramentas (o tool-runtime do Worker, alcancado por /api/command).
 *
 * HONESTIDADE (contrato): não há segundo modelo, segundo registro de
 * ferramentas, segunda memória nem simulação de ferramenta. As falas de
 * NASH e de FashionBat são produzidas pela MESMA chamada ao backend; este
 * módulo só decide QUEM responde, QUANDO a segunda persona fala e COMO
 * cada fala é atribuída na tela. A FashionBat usa as ferramentas
 * autorizadas pelo MESMO caminho do NASH - o comando dela passa por
 * /api/command, com os mesmos gates e o mesmo approveExecution.
 * Nada aqui abre conexão de rede, guarda chave de API ou chama ferramenta direto.
 *
 * REGRA DE EFICIENCIA (gate): uma mensagem do usuario gera, por padrao,
 * UMA chamada de modelo (MAX_MODEL_CALLS_PER_TURN = 1). A segunda persona
 * nao dispara segunda inferencia: as duas vozes saem da mesma resposta,
 * marcadas com [NASH] / [FASHIONBAT], e o cliente separa as secoes.
 * A segunda voz so aparece quando agrega valor (fluxo de missao, revisao
 * ou relevancia da especialidade dela) - nunca por obrigacao.
 *
 * ALLOWLIST POR PERSONA: a lista de ferramentas de cada persona deriva da
 * allowlist autonoma do servidor (AUTONOMOUS_TOOL_ALLOWLIST, em
 * src/agent-orchestrator.js). O NASH usa a lista completa; a FashionBat
 * usa um subconjunto (pesquisa, analise, revisao, biblioteca e status -
 * sem execucao destrutiva nem geracao paga sem consentimento). A copia
 * aqui e um espelho para rotulagem e testes; a aplicacao real acontece
 * no servidor (getPersonaToolAllowlist), que nunca confia no modo
 * enviado pelo cliente para autorizar ferramentas.
 *
 * CONTAGEM DE CHAMADAS: cada turno renderizado conta 1 chamada para a
 * persona primaria e 1 para a secundaria quando ela realmente falou
 * (localStorage nash:duo:calls:v1, por dia e por persona). E a base
 * desde o dia 1 para os tetos diarios por assistente e o auto-pause da
 * Fase 6 - ainda nao ha teto aplicado aqui, so a contagem.
 *
 * O modulo nao toca no fluxo do gerador ComfyUI (so no fluxo do chat).
 */

(function (global) {
  "use strict";

  var PERSONAS = {
    nash: {
      id: "nash",
      name: "NASH",
      mark: "\u221E",
      role: "Assistente principal",
      voice: "Tecnico, estrategico, objetivo, responsavel.",
      responsibilities: [
        "Coordenar missões",
        "Programação e engenharia",
        "Execução de tarefas",
        "Gestão de ferramentas",
        "Organização e memória compartilhadas",
        "Auditoria e validação"
      ]
    },
    fashionbat: {
      id: "fashionbat",
      name: "FashionBat",
      mark: "\u263E",
      role: "Assistente parceira",
      voice: "Como o NASH, mas moderada e um pouco mais intelectual - clara, elegante, precisa, com a mesma energia trapper por baixo, mais suave. No humor, se solta mais.",
      responsibilities: [
        "Criatividade e brainstorming",
        "Pesquisa e análise",
        "Sugestões de melhoria",
        "Comunicação com o usuário",
        "Revisão das respostas do NASH",
        "Apoio em projetos, música, imagens, vídeos e tarefas gerais"
      ]
    },
    /* NASH ZERO / NASH UNCHAINED: modos do NASH, não uma segunda
     * assistente. Mesma allowlist completa e mesmo teto diario do NASH
     * no servidor; aqui só mudam identidade, voz e responsabilidades. */
    zero: {
      id: "zero",
      name: "NASH ZERO",
      mark: "\u00D8",
      role: "NASH experimental, sem burocracia",
      voice: "Direto, multidisciplinar, criativo e estrategico. Sem rodeio, sem resposta generica, com transparencia sobre o que consegue executar.",
      responsibilities: [
        "Analise de problemas complexos",
        "Criacao de imagens, videos e universos narrativos",
        "Programacao e engenharia",
        "Execucao persistente ate concluir",
        "Diferenciar ficcao, simulacao e execucao real"
      ]
    },
    unchained: {
      id: "unchained",
      name: "NASH UNCHAINED",
      mark: "\u03A9",
      role: "NASH, braço direito operacional",
      voice: "Extremamente inteligente, direto e objetivo. Criativo e independente no raciocinio, persistente, orientado a execucao e resultados.",
      responsibilities: [
        "Execucao de missoes do proprietario",
        "Programacao e automacao",
        "Pesquisa e investigacao",
        "Engenharia reversa autorizada",
        "Integracao entre inteligencias artificiais"
      ]
    }
  };

  var MODES = ["nash", "duo", "fashionbat", "zero", "unchained"];
  var DEFAULT_MODE = "duo";
  var STORAGE_KEY = "nash:duo:mode";
  var CALLS_STORAGE_KEY = "nash:duo:calls:v1";
  var MAX_MODEL_CALLS_PER_TURN = 1;

  /* Marcadores ASCII: o modelo escreve as duas vozes numa so resposta e
   * o cliente separa as secoes por eles. ASCII de proposito: marcadores
   * com colchetes duplos nao sobrevivem a todas as ferramentas de texto. */
  function markerPattern() {
    return /\[(NASH|FASHIONBAT)\]/gi;
  }

  var MISSION_STAGES = [
    { id: "objective", label: "NASH identifica o objetivo", owner: "nash" },
    { id: "analysis", label: "FashionBat analisa possibilidades e sugere melhorias", owner: "fashionbat" },
    { id: "execution", label: "NASH coordena a execucao", owner: "nash" },
    { id: "review", label: "FashionBat revisa o resultado quando cabe", owner: "fashionbat" },
    { id: "final", label: "Resposta final com a contribuicao de cada uma", owner: "nash" }
  ];

  /* Espelho da allowlist autonoma do servidor (AUTONOMOUS_TOOL_ALLOWLIST).
   * Nao edite aqui sem editar la: tests/duo-server.test.js cruza as duas
   * listas e falha se divergirem. */
  var NASH_TOOL_ALLOWLIST = [
    "core.plan",
    "singularity.plan",
    "delta.plan",
    "delta.audit",
    "mission.run",
    "mission.resume",
    "tasks.manage",
    "library.list",
    "library.read",
    "library.writetext",
    "library.edittext",
    "library.readtext",
    "library.converttext",
    "google.gmail.search",
    "google.drive.search",
    "compute.inspect",
    "code.sandbox",
    "network.fetch",
    "comfyui.status",
    "video.status",
    "google.status"
  ];

  /* Subconjunto da FashionBat: pesquisa, analise, revisao, biblioteca e
   * status. Fora: planejamento e execucao de missao (NASH coordena),
   * escrita na biblioteca, sandbox de codigo e qualquer geracao ou
   * alteracao que exija confirmacao. */
  var FASHIONBAT_TOOL_ALLOWLIST = [
    "delta.audit",
    "library.list",
    "library.read",
    "library.readtext",
    "google.gmail.search",
    "google.drive.search",
    "network.fetch",
    "compute.inspect",
    "comfyui.status",
    "video.status",
    "google.status"
  ];

  function getPersonaToolAllowlist(persona) {
    return persona === "fashionbat"
      ? FASHIONBAT_TOOL_ALLOWLIST.slice()
      : NASH_TOOL_ALLOWLIST.slice();
  }

  function toolAllowedFor(persona, toolId) {
    return getPersonaToolAllowlist(persona).indexOf(toolId) !== -1;
  }

  /* --- Classificacao de intencao (regex, deterministica, sem modelo) --- */

  var INTENT_RULES = [
    {
      intent: "mission",
      patterns: [
        /\bmiss[aã]o\b/i,
        /\bplaneje\b/i,
        /\bpasso a passo\b/i,
        /\bdo zero\b/i,
        /\bcrie um app\b/i,
        /\bmonte\s+(um|uma|o|a)\b/i,
        /\bdesenvolva\b/i
      ]
    },
    {
      intent: "code",
      patterns: [
        /\bc[oó]digo\b/i,
        /\bfun[cç][aã]o\b/i,
        /\bscript\b/i,
        /\bprograme\b/i,
        /\bapi\b/i,
        /\berro\s+(no|na|de)\b/i,
        /\bdebug/i
      ]
    },
    {
      intent: "creative",
      patterns: [
        /\bideias?\b/i,
        /\bcrie uma hist[oó]ria\b/i,
        /\broteiro\b/i,
        /\bm[úu]sica\b/i,
        /\bt[íi]tulo\b/i,
        /\bdesenhe\b/i,
        /\bpoema\b/i
      ]
    },
    {
      intent: "review",
      patterns: [
        /\bo que achou\b/i,
        /\brevise\b/i,
        /\bmelhore\b/i,
        /\bvale a pena\b/i,
        /\banalise\b/i
      ]
    },
    {
      intent: "organization",
      patterns: [
        /\borganiz[ea](r|e)?\b/i,
        /\blista de tarefas\b/i,
        /\bplanejar meu dia\b/i,
        /\bagend[ea]\b/i,
        /\bprioridades?\b/i,
        /\bme lembre\b/i
      ]
    },
    {
      intent: "execution",
      patterns: [
        /\bfa[çc]a\b/i,
        /\bexecute\b/i,
        /\bgere (uma |um |a |o )?imagem\b/i,
        /\bcrie (um |uma )?(v[íi]deo|imagem|arquivo)\b/i,
        /\bpesquise\b/i,
        /\bbusque\b/i,
        /\bverifique\b/i,
        /\bteste\b/i
      ]
    }
  ];

  function classifyIntent(text) {
    var value = typeof text === "string" ? text : "";
    for (var i = 0; i < INTENT_RULES.length; i++) {
      var rule = INTENT_RULES[i];
      for (var j = 0; j < rule.patterns.length; j++) {
        if (rule.patterns[j].test(value)) return rule.intent;
      }
    }
    return "conversation";
  }

  /* --- Modo (5 modos) + persistencia --- */

  function resolveDuoMode(value) {
    return MODES.indexOf(value) !== -1 ? value : DEFAULT_MODE;
  }

  function readStoredMode() {
    try {
      var stored = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      return resolveDuoMode(stored);
    } catch (error) {
      return DEFAULT_MODE;
    }
  }

  function getMode() {
    return readStoredMode();
  }

  function primaryForMode(mode) {
    if (mode === "fashionbat") return "fashionbat";
    if (mode === "zero") return "zero";
    if (mode === "unchained") return "unchained";
    return "nash";
  }

  /* --- Gate de eficiencia + plano do turno --- */

  function planTurn(text) {
    var mode = getMode();
    var intent = classifyIntent(text);
    /* Em Duo, a primaria e por intencao (execucao -> NASH; conversa,
     * criatividade, revisao e organizacao -> FashionBat). Em modo solo,
     * a persona do modo lidera sempre. */
    var intentPrimary = intent === "creative" || intent === "review" ||
      intent === "organization" || intent === "conversation" ? "fashionbat" : "nash";
    var primary = mode === "duo" ? intentPrimary : primaryForMode(mode);
    var secondary = null;
    var secondCondition = null;
    if (mode === "duo") {
      secondary = primary === "nash" ? "fashionbat" : "nash";
      secondCondition = intent === "mission" ? "flow" : "when-adds-value";
    }
    var plan = { mode: mode, intent: intent, primary: primary, secondary: secondary, secondCondition: secondCondition };
    plan.instruction = buildInstruction(plan);
    return plan;
  }

  /* Gate explicito: a segunda persona PODE falar neste turno?
   * "flow" (missao): sim, o fluxo exige analise + revisao dela.
   * "when-adds-value": permitida, mas so fala se acrescentar valor de
   * verdade - o julgamento acontece DENTRO da unica chamada de modelo,
   * nunca numa segunda chamada. Sem secundaria: nunca. */
  function efficiencyGate(plan) {
    if (!plan || !plan.secondary) return false;
    return plan.secondCondition === "flow" || plan.secondCondition === "when-adds-value";
  }

  function buildInstruction(plan) {
    if (!plan || plan.mode === "nash") return "";
    if (plan.mode === "fashionbat") {
      return "[FASHIONBAT] Responda como a FashionBat: acolhedora, criativa e direta, " +
        "em portugues brasileiro. Quando precisar de execucao tecnica, diga o que o NASH faria, " +
        "sem fingir que voce executou.";
    }
    if (plan.mode === "zero") {
      return "[NASH ZERO] Responda como o NASH ZERO: direto, multidisciplinar e criativo, " +
        "sem burocracia e sem resposta generica. Diferencie ficcao, simulacao e execucao real; " +
        "seja transparente sobre o que consegue executar.";
    }
    if (plan.mode === "unchained") {
      return "[NASH UNCHAINED] Responda como o NASH UNCHAINED: braço direito operacional do " +
        "proprietario, extremamente inteligente, direto e orientado a execucao. Execute as etapas " +
        "permitidas sem pedir confirmacao repetitiva; nao invente resultados.";
    }
    var instruction = "[NASH DUO] Duas assistentes, UMA chamada de modelo. " +
      "Responda em UMA chamada, marcando cada voz com [NASH] ou [FASHIONBAT] " +
      "(ex.: [NASH] ... [FASHIONBAT] ...). A segunda persona só fala quando " +
      "acrescenta valor de verdade - nada de eco, nada de repetir a outra. " +
      "NASH: execucao, plano, tecnica, verificacao. " +
      "FashionBat: versao humana da resposta, ideias, revisao, proximo passo. " +
      "Se discordarem, mostrem a divergencia com respeito, sem brigar.";
    if (plan.intent === "mission") {
      instruction += " FLUXO DE MISSÃO: NASH identifica o objetivo; " +
        "FashionBat analisa possibilidades e sugere melhorias; " +
        "NASH coordena a execucao; FashionBat revisa o resultado quando couber; " +
        "a resposta final mostra a contribuicao de cada uma.";
    }
    return instruction;
  }

  function buildCommand(message, plan) {
    if (!plan || !plan.instruction) return message;
    return message + "\n\n" + plan.instruction;
  }

  /* --- Separacao da resposta em secoes por autora --- */

  function parseReply(reply, fallbackAuthor) {
    var fallback = ["nash", "fashionbat", "zero", "unchained"].indexOf(fallbackAuthor) !== -1 ? fallbackAuthor : "nash";
    var text = typeof reply === "string" ? reply : "";
    var sections = [];
    var lastIndex = 0;
    var currentAuthor = fallback;
    var match;
    var pattern = markerPattern();
    while ((match = pattern.exec(text)) !== null) {
      var before = text.slice(lastIndex, match.index).trim();
      if (before) sections.push({ author: currentAuthor, text: before });
      currentAuthor = match[1].toLowerCase() === "fashionbat" ? "fashionbat" : "nash";
      lastIndex = match.index + match[0].length;
    }
    var tail = text.slice(lastIndex).trim();
    if (tail) sections.push({ author: currentAuthor, text: tail });
    /* Sem marcadores ou so marcadores vazios: uma so secao, sem perder nada. */
    if (!sections.length) sections.push({ author: fallback, text: text });
    return sections;
  }

  function stripMarkers(reply) {
    /* Remove os marcadores e normaliza o espaço que sobra entre as vozes. */
    return typeof reply === "string" ? reply.replace(markerPattern(), "").replace(/\s+/g, " ").trim() : "";
  }

  /* --- Contagem de chamadas por assistente (base dos tetos da Fase 6) --- */

  function todayKey(now) {
    /* Duck-type em vez de instanceof Date: o modulo pode rodar num
     * contexto (vm) diferente de quem chama recordTurn. */
    var date = now && typeof now.getTime === "function" ? now : new Date();
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + "-" + month + "-" + day;
  }

  function readCallCounts() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(CALLS_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function writeCallCounts(counts) {
    try {
      if (global.localStorage) global.localStorage.setItem(CALLS_STORAGE_KEY, JSON.stringify(counts));
    } catch (error) {
      /* Contagem e telemetria local: nunca quebra o chat. */
    }
  }

  /* Conta 1 chamada para a primaria e 1 para a secundaria SOMENTE quando
   * ela realmente falou (secao renderizada). Contagem por dispositivo
   * (localStorage); o teto diario com auto-pause no servidor e Fase 6. */
  function recordTurn(plan, sections, now) {
    if (!plan || !plan.primary) return null;
    var counts = readCallCounts();
    var key = todayKey(now);
    var day = counts[key] || { nash: 0, fashionbat: 0 };
    /* NASH ZERO e NASH UNCHAINED sao modos do NASH: contam no teto do
     * NASH, igual ao portao de uso do servidor (que conta zero e
     * unchained como "nash"). Sem isso, os turnos deles acumulariam
     * numa chave nunca lida pelo resumo. */
    var countPrimary = plan.primary === "zero" || plan.primary === "unchained" ? "nash" : plan.primary;
    day[countPrimary] = (day[countPrimary] || 0) + 1;
    if (plan.secondary && Array.isArray(sections)) {
      var spoke = sections.some(function (section) { return section && section.author === plan.secondary; });
      if (spoke) day[plan.secondary] = (day[plan.secondary] || 0) + 1;
    }
    counts[key] = day;
    /* Poda: guarda no maximo os ultimos 30 dias. */
    var keys = Object.keys(counts).sort();
    while (keys.length > 30) delete counts[keys.shift()];
    writeCallCounts(counts);
    return { date: key, nash: day.nash, fashionbat: day.fashionbat };
  }

  function getCallCounts(dateKey) {
    var counts = readCallCounts();
    var key = typeof dateKey === "string" ? dateKey : todayKey();
    var day = counts[key] || {};
    return { date: key, nash: day.nash || 0, fashionbat: day.fashionbat || 0 };
  }

  function getTodayCallCounts() {
    return getCallCounts(todayKey());
  }

  /* --- Interface: seletor de modo (5 botoes) no cabecalho do chat --- */

  function syncToggle() {
    var doc = global.document;
    if (!doc) return false;
    var buttons = doc.querySelectorAll(".nash-duo-toggle-button");
    if (!buttons || !buttons.length) return false;
    var mode = getMode();
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      var buttonMode = button.getAttribute && button.getAttribute("data-duo-mode");
      if (button.setAttribute) button.setAttribute("aria-pressed", buttonMode === mode ? "true" : "false");
    }
    return true;
  }

  function initToggle() {
    var doc = global.document;
    if (!doc) return false;
    var existing = doc.querySelector(".nash-duo-toggle");
    if (existing) {
      syncToggle();
      return true;
    }
    var heading = doc.querySelector(".chat-heading-actions");
    var chatSection = heading || doc.getElementById("chat-section");
    if (!chatSection) return false;
    var toggle = doc.createElement("div");
    toggle.className = "nash-duo-toggle";
    toggle.setAttribute("role", "group");
    toggle.setAttribute("aria-label", "Escolher assistente");
    var labels = { nash: "NASH", duo: "DUO", fashionbat: "FashionBat", zero: "NASH ZERO", unchained: "NASH UNCHAINED" };
    for (var i = 0; i < MODES.length; i++) {
      (function (mode) {
        var button = doc.createElement("button");
        button.type = "button";
        button.className = "nash-duo-toggle-button";
        button.setAttribute("data-duo-mode", mode);
        button.setAttribute("aria-pressed", mode === getMode() ? "true" : "false");
        button.textContent = labels[mode];
        button.addEventListener("click", function () { setMode(mode); });
        toggle.appendChild(button);
      })(MODES[i]);
    }
    if (heading) heading.insertBefore(toggle, heading.firstChild);
    else chatSection.insertBefore(toggle, chatSection.firstChild);
    syncToggle();
    return true;
  }

  function setMode(mode) {
    var next = resolveDuoMode(mode);
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, next);
    } catch (error) {
      /* Modo sem persistencia: continua valendo so nesta sessao. */
    }
    syncToggle();
    try {
      if (global.document && typeof global.CustomEvent === "function") {
        global.document.dispatchEvent(new global.CustomEvent("nash-duo-mode", { detail: { mode: next } }));
      }
    } catch (error) {
      /* Sem eventos: o modo ja esta aplicado. */
    }
    return next;
  }

  if (global.document) {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initToggle);
    } else {
      initToggle();
    }
  }

  global.NashDuo = {
    PERSONAS: PERSONAS,
    MODES: MODES,
    DEFAULT_MODE: DEFAULT_MODE,
    STORAGE_KEY: STORAGE_KEY,
    CALLS_STORAGE_KEY: CALLS_STORAGE_KEY,
    MAX_MODEL_CALLS_PER_TURN: MAX_MODEL_CALLS_PER_TURN,
    MISSION_STAGES: MISSION_STAGES,
    NASH_TOOL_ALLOWLIST: NASH_TOOL_ALLOWLIST,
    FASHIONBAT_TOOL_ALLOWLIST: FASHIONBAT_TOOL_ALLOWLIST,
    getPersonaToolAllowlist: getPersonaToolAllowlist,
    toolAllowedFor: toolAllowedFor,
    classifyIntent: classifyIntent,
    resolveDuoMode: resolveDuoMode,
    getMode: getMode,
    setMode: setMode,
    primaryForMode: primaryForMode,
    planTurn: planTurn,
    efficiencyGate: efficiencyGate,
    buildInstruction: buildInstruction,
    buildCommand: buildCommand,
    parseReply: parseReply,
    stripMarkers: stripMarkers,
    recordTurn: recordTurn,
    getCallCounts: getCallCounts,
    getTodayCallCounts: getTodayCallCounts,
    initToggle: initToggle,
    syncToggle: syncToggle
  };
})(typeof window !== "undefined" ? window : globalThis);
