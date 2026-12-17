/*
 * NASH — ferramentas rodando SOZINHAS e SIMULTÂNEAS via Equipe.
 *
 * Como funciona de verdade (sem fingir automação externa):
 * a ferramenta externa (SnapGen, Wan, Midjourney...) continua sem
 * API/MCP grátis — ninguém automatiza a conta do dono. O que roda
 * sozinho aqui é o TRABALHO da ferramenta: o prompt dela vira um
 * broadcast pra Equipe inteira (GPT, Claude, Gemini, Mistral, Grok,
 * Muse) e todas as IAs executam ao mesmo tempo, cada resposta volta
 * vinculada na aba Equipe. Várias ferramentas entram numa FILA e a
 * fila dispara TODAS em paralelo (não uma esperando a outra).
 *
 * Honesto: IA externa só responde quando o dono abre a conversa
 * dela (sem push). O estado aqui mostra quem respondeu e quem ainda
 * está aguardando, direto do servidor — nada simulado.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "nash:tools-auto-queue:v1";
  var MAX_JOBS = 20;
  var AGENT_NAMES = { muse: "Muse", gpt: "GPT", claude: "Claude",
    gemini: "Gemini", mistral: "Mistral", grok: "Grok", nash: "Nash" };

  function nowId() {
    return "job-" + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 8);
  }

  /* Texto do broadcast: a Equipe recebe a ferramenta, o prompt e a
   * ordem de executar — não de explicar como faria. */
  function buildJobText(tool, prompt) {
    var name = tool && tool.name ? tool.name : "Ferramenta";
    var category = tool && tool.category ? tool.category : "";
    return "[FERRAMENTA AUTOMÁTICA · " + name +
      (category ? " · " + category : "") + "]\n" +
      "Executem esta tarefa agora, cada IA na sua parte, e respondam " +
      "com o RESULTADO pronto (não com plano nem explicação de como " +
      "fariam). Regra R$0: nada pago, nenhuma assinatura.\n\n" +
      String(prompt || "").trim();
  }

  function createJob(tool, prompt) {
    return {
      id: nowId(),
      toolId: tool && tool.id ? tool.id : "",
      toolName: tool && tool.name ? tool.name : "Ferramenta",
      prompt: String(prompt || "").trim(),
      estado: "na-fila", /* na-fila | enviando | aguardando | respondido | erro */
      messageId: null,
      responderam: [],
      aguardando: [],
      erro: null,
      at: new Date().toISOString()
    };
  }

  function enqueue(queue, job) {
    var list = Array.isArray(queue) ? queue.slice() : [];
    if (!job || !job.prompt) return list;
    list.push(job);
    return list.slice(-MAX_JOBS);
  }

  /* Dispara TODOS os jobs pendentes AO MESMO TEMPO.
   * sendFn(texto) -> Promise<{message:{id, broadcast:{aguardando}}}>
   * Um erro não trava os outros (allSettled). */
  function runQueue(queue, sendFn, onUpdate) {
    var jobs = (Array.isArray(queue) ? queue : []).filter(function (j) {
      return j.estado === "na-fila" || j.estado === "erro";
    });
    var runs = jobs.map(function (job) {
      job.estado = "enviando";
      job.erro = null;
      if (onUpdate) onUpdate(job);
      var tool = { id: job.toolId, name: job.toolName };
      return Promise.resolve()
        .then(function () { return sendFn(buildJobText(tool, job.prompt)); })
        .then(function (data) {
          var msg = data && data.message ? data.message : {};
          job.messageId = msg.id || null;
          job.aguardando = (msg.broadcast && msg.broadcast.aguardando) || [];
          job.responderam = msg.broadcast && msg.broadcast.respostas
            ? Object.keys(msg.broadcast.respostas) : [];
          job.estado = job.aguardando.length ? "aguardando" : "respondido";
          if (onUpdate) onUpdate(job);
          return job;
        })
        .catch(function (err) {
          job.estado = "erro";
          job.erro = err && err.message ? err.message : "Falha ao enviar.";
          if (onUpdate) onUpdate(job);
          return job;
        });
    });
    return Promise.all(runs);
  }

  /* Atualiza os jobs com o histórico real do servidor: quem já
   * respondeu ao broadcast e quem ainda deve. */
  function applyMessages(queue, messages) {
    var byId = {};
    (messages || []).forEach(function (m) { if (m && m.id) byId[m.id] = m; });
    (queue || []).forEach(function (job) {
      if (!job.messageId || !byId[job.messageId]) return;
      var m = byId[job.messageId];
      if (m.broadcast) {
        job.responderam = Object.keys(m.broadcast.respostas || {});
        job.aguardando = m.broadcast.aguardando || [];
        job.estado = job.aguardando.length ? "aguardando" : "respondido";
      }
    });
    return queue;
  }

  function jobLabel(job) {
    var names = function (list) {
      return list.map(function (a) { return AGENT_NAMES[a] || a; }).join(", ");
    };
    if (job.estado === "na-fila") return "na fila";
    if (job.estado === "enviando") return "enviando pra Equipe…";
    if (job.estado === "erro") return "erro: " + (job.erro || "falha");
    if (job.estado === "respondido") {
      return "todos responderam" +
        (job.responderam.length ? " (" + names(job.responderam) + ")" : "");
    }
    return (job.responderam.length
      ? names(job.responderam) + " respondeu · " : "ninguém respondeu ainda · ") +
      "aguardando " + names(job.aguardando);
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_JOBS: MAX_JOBS,
    buildJobText: buildJobText,
    createJob: createJob,
    enqueue: enqueue,
    runQueue: runQueue,
    applyMessages: applyMessages,
    jobLabel: jobLabel
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.NashToolsAuto = api;

  /* ---------- UI (só no navegador) ---------- */
  if (typeof document === "undefined") return;

  function el(id) { return document.getElementById(id); }
  var queue = loadQueue();
  var pollTimer = null;

  function loadQueue() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function saveQueue() {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue)); }
    catch (e) { /* sem storage: fila vive só nesta sessão */ }
  }
  function setStatus(text) {
    var s = el("tools-auto-status");
    if (s) s.textContent = text;
  }
  function selectedTool() {
    var active = document.querySelector(".tools-card-active [data-tool-use]");
    var id = active ? active.getAttribute("data-tool-use") : null;
    if (id && global.NashToolsManual) return global.NashToolsManual.toolById(id);
    return null;
  }
  function currentPrompt() {
    var out = el("tools-prompt-out");
    return out ? out.value.trim() : "";
  }

  function renderQueue() {
    var box = el("tools-auto-queue");
    if (!box) return;
    box.innerHTML = "";
    if (!queue.length) {
      var empty = document.createElement("p");
      empty.className = "mission-panel-note";
      empty.textContent = "Fila vazia. Escolha uma ferramenta, monte o " +
        "prompt e toque em “Enfileirar” — depois “Rodar tudo simultâneo” " +
        "manda todas pra Equipe ao mesmo tempo.";
      box.appendChild(empty);
      return;
    }
    queue.slice().reverse().forEach(function (job) {
      var row = document.createElement("p");
      row.className = "mission-panel-note lore-import-row";
      row.textContent = "⚡ " + job.toolName + " · " + jobLabel(job) +
        " · " + job.prompt.slice(0, 80) + (job.prompt.length > 80 ? "…" : "");
      box.appendChild(row);
    });
  }

  function sendBroadcast(texto) {
    if (!global.NashCore || !global.NashCore.teamSend) {
      return Promise.reject(new Error("CORE indisponível. Entre no CORE primeiro."));
    }
    return global.NashCore.teamSend(texto, "equipe");
  }

  function pollOnce() {
    if (!global.NashCore || !global.NashCore.teamMessages) return;
    var pending = queue.some(function (j) { return j.estado === "aguardando"; });
    if (!pending) { stopPolling(); return; }
    global.NashCore.teamMessages(100).then(function (messages) {
      applyMessages(queue, messages);
      saveQueue();
      renderQueue();
      if (!queue.some(function (j) { return j.estado === "aguardando"; })) {
        setStatus("Fila concluída: todas as IAs responderam. " +
          "Veja as respostas vinculadas na aba Equipe.");
        stopPolling();
      }
    }).catch(function () { /* polling honesto: tenta de novo no próximo ciclo */ });
  }
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(pollOnce, 15000);
  }
  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function runAll() {
    var pending = queue.filter(function (j) {
      return j.estado === "na-fila" || j.estado === "erro";
    });
    if (!pending.length) {
      setStatus("Nada na fila pra rodar. Enfileire uma ferramenta primeiro.");
      return;
    }
    setStatus("Disparando " + pending.length +
      " ferramenta(s) pra Equipe AO MESMO TEMPO…");
    runQueue(queue, sendBroadcast, function () {
      saveQueue();
      renderQueue();
    }).then(function (done) {
      saveQueue();
      renderQueue();
      var ok = done.filter(function (j) { return j.estado !== "erro"; }).length;
      var failed = done.length - ok;
      setStatus(ok + " broadcast(s) no ar" +
        (failed ? " · " + failed + " com erro (veja a fila)" : "") +
        ". Cada IA responde quando agir — acompanhe aqui e na aba Equipe.");
      startPolling();
      pollOnce();
    });
  }

  function init() {
    if (!el("tools-studio")) return;
    var add = el("tools-auto-add");
    var run = el("tools-auto-run");
    var clear = el("tools-auto-clear");
    if (add) {
      add.addEventListener("click", function () {
        var tool = selectedTool();
        var prompt = currentPrompt();
        if (!tool || !prompt) {
          setStatus("Escolha a ferramenta e monte o prompt antes de enfileirar.");
          return;
        }
        queue = enqueue(queue, createJob(tool, prompt));
        saveQueue();
        renderQueue();
        setStatus(tool.name + " na fila (" + queue.length +
          "). Enfileire mais ou toque em “Rodar tudo simultâneo”.");
      });
    }
    if (run) run.addEventListener("click", runAll);
    if (clear) {
      clear.addEventListener("click", function () {
        queue = queue.filter(function (j) {
          return j.estado === "aguardando" || j.estado === "enviando";
        });
        saveQueue();
        renderQueue();
        setStatus("Fila limpa (jobs aguardando resposta foram mantidos).");
      });
    }
    renderQueue();
    if (queue.some(function (j) { return j.estado === "aguardando"; })) {
      startPolling();
      pollOnce();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof window !== "undefined" ? window : globalThis);
