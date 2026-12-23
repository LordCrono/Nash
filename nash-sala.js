/* Sala dos Agentes — empresa visual dentro do Nash.
 * Status DERIVADO de dado real, nunca simulado:
 *  - histórico da Equipe no servidor (NashCore.teamMessages): última
 *    atividade de cada agente, broadcast aguardando resposta e falha
 *    de resposta registrada;
 *  - missões deste aparelho (localStorage "nash:missions");
 *  - fila de imagens deste aparelho ("nash:batch-queue:v1").
 * Sem registro = "aguardando", cristal cinza. IA externa só age quando
 * o dono abre a conversa dela; a Sala mostra isso, não finge trabalho. */
(function () {
  "use strict";

  var AGENTS = [
    { id: "dono", label: "Você", role: "Chefia — decide e conclui", color: "#fbbf24", desk: "Mesa da chefia" },
    { id: "nash", label: "Nash", role: "Executor central — missões e fila", color: "#a855f7", desk: "Mesa de execução" },
    { id: "vesper", label: "Vesper", role: "FashionBat — revisão e apoio", color: "#ec4899", desk: "Mesa FashionBat", aliases: ["muse"] },
    { id: "gpt", label: "GPT", role: "Planejamento com o dono", color: "#38bdf8", desk: "Mesa de planejamento" },
    { id: "claude", label: "Claude", role: "Conselho", color: "#fb923c", desk: "Mesa do conselho" },
    { id: "gemini", label: "Gemini", role: "Conselho", color: "#60a5fa", desk: "Mesa do conselho" },
    { id: "mistral", label: "Mistral", role: "Conselho", color: "#f87171", desk: "Mesa do conselho" },
    { id: "grok", label: "Grok", role: "Conselho", color: "#e5e7eb", desk: "Mesa do conselho" }
  ];

  function idsOf(agent) { return [agent.id].concat(agent.aliases || []); }
  function timeOf(m) {
    var t = m && m.em ? new Date(m.em).getTime() : NaN;
    return isNaN(t) ? null : t;
  }
  function excerpt(text, max) {
    var s = String(text || "").replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  /* Função pura (testável): mensagens do servidor + missões/fila locais
   * -> status honesto de cada agente. */
  function deriveStatus(messages, missions, batch, now) {
    messages = Array.isArray(messages) ? messages : [];
    missions = Array.isArray(missions) ? missions : [];
    now = typeof now === "number" ? now : Date.now();
    var runningMission = null;
    missions.forEach(function (m) {
      if (m && m.status === "running") runningMission = m;
    });
    var batchPending = 0;
    if (batch && Array.isArray(batch.items)) {
      batchPending = batch.items.filter(function (i) {
        return i && (i.status === "queued" || i.status === "waiting" || i.status === "running");
      }).length;
    }

    return AGENTS.map(function (agent) {
      var ids = idsOf(agent);
      var mine = messages.filter(function (m) { return ids.indexOf(m.origem) >= 0; });
      var last = null, lastTime = null;
      mine.forEach(function (m) {
        var t = timeOf(m);
        if (t != null && (lastTime == null || t >= lastTime)) { last = m; lastTime = t; }
      });
      /* Broadcast aguardando este agente, sem resposta posterior dele. */
      var awaitingSince = null;
      messages.forEach(function (m) {
        if (!m.broadcast || !Array.isArray(m.broadcast.aguardando)) return;
        var waiting = m.broadcast.aguardando.some(function (a) { return ids.indexOf(a) >= 0; });
        if (!waiting) return;

        /* Algumas versões do registro mantêm o destinatário em
         * "aguardando" mesmo depois de gravar a resposta no mapa.
         * A resposta explícita tem precedência para não deixar o cristal
         * âmbar preso por causa de uma lista desatualizada. */
        var responses = m.broadcast.respostas;
        var alreadyResponded = responses && typeof responses === "object" &&
          !Array.isArray(responses) &&
          Object.keys(responses).some(function (responder) {
            return ids.indexOf(responder) >= 0;
          });
        if (alreadyResponded) return;

        var t = timeOf(m);
        if (t != null && (lastTime == null || lastTime <= t) &&
            (awaitingSince == null || t > awaitingSince)) awaitingSince = t;
      });

      var state, bubble, reason;
      if (agent.id === "nash" && runningMission) {
        state = "working";
        bubble = "Executando missão";
        reason = "Missão em andamento neste aparelho: " +
          excerpt(runningMission.title || "sem título", 80);
      } else if (agent.id === "nash" && batchPending > 0) {
        state = "working";
        bubble = "Gerando imagens";
        reason = batchPending + (batchPending === 1 ? " imagem" : " imagens") +
          " na fila deste aparelho.";
      } else if (awaitingSince != null) {
        state = "awaiting";
        bubble = "Aguardando responder";
        reason = "Broadcast registrado aguardando " + agent.label +
          " — responde quando agir, sem resposta simulada.";
      } else if (last && last.estado === "falha_resposta") {
        state = "failed";
        bubble = "Sem resposta";
        reason = "Último registro: motor indisponível (falha de resposta).";
      } else if (lastTime != null && now - lastTime <= 24 * 60 * 60 * 1000) {
        state = "active";
        bubble = "Ativo recentemente";
        reason = "Última atividade registrada no histórico da Equipe.";
      } else if (lastTime != null) {
        state = "idle";
        bubble = "Aguardando";
        reason = "Sem atividade nas últimas 24h no histórico da Equipe.";
      } else {
        state = "idle";
        bubble = "Aguardando";
        reason = "Nenhum registro de " + agent.label + " no histórico carregado.";
      }
      return {
        id: agent.id, label: agent.label, role: agent.role,
        color: agent.color, desk: agent.desk, state: state,
        bubble: bubble, reason: reason,
        lastAt: lastTime, lastText: last ? excerpt(last.texto, 140) : ""
      };
    });
  }

  function readJSON(key) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw == null ? null : JSON.parse(raw);
    } catch (e) { return null; }
  }
  function localMissions() {
    var m = readJSON("nash:missions");
    if (Array.isArray(m)) return m;
    if (m && Array.isArray(m.missions)) return m.missions;
    if (m && typeof m === "object") return Object.keys(m).map(function (k) { return m[k]; });
    return [];
  }
  function localBatch() {
    var b = readJSON("nash:batch-queue:v1");
    if (Array.isArray(b)) return { items: b };
    if (b && Array.isArray(b.items)) return b;
    return { items: [] };
  }

  var selected = "nash";
  var lastStatuses = null;

  function fmtWhen(t) {
    if (t == null) return "sem registro";
    return new Date(t).toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
    });
  }

  function renderInto(root, statuses, compact) {
    if (!root) return;
    root.textContent = "";
    var room = document.createElement("div");
    room.className = "sala-room" + (compact ? " sala-room-compact" : "");
    statuses.forEach(function (s) {
      var desk = document.createElement("button");
      desk.type = "button";
      desk.className = "sala-desk sala-" + s.state +
        (s.id === selected ? " sala-selected" : "");
      desk.setAttribute("aria-label", s.label + ": " + s.bubble);
      var crystal = document.createElement("span");
      crystal.className = "sala-crystal";
      crystal.setAttribute("aria-hidden", "true");
      var bubble = document.createElement("span");
      bubble.className = "sala-bubble";
      bubble.textContent = s.bubble;
      var avatar = document.createElement("span");
      avatar.className = "sala-avatar";
      avatar.style.borderColor = s.color;
      avatar.style.color = s.color;
      avatar.textContent = s.label.slice(0, 1);
      var name = document.createElement("strong");
      name.className = "sala-name";
      name.textContent = s.label;
      var deskName = document.createElement("small");
      deskName.className = "sala-desk-name";
      deskName.textContent = s.desk;
      desk.appendChild(crystal);
      desk.appendChild(bubble);
      desk.appendChild(avatar);
      desk.appendChild(name);
      desk.appendChild(deskName);
      desk.addEventListener("click", function () {
        selected = s.id;
        if (lastStatuses) renderAll(lastStatuses);
      });
      room.appendChild(desk);
    });
    root.appendChild(room);
  }

  function renderDetail(statuses) {
    var box = document.getElementById("sala-detail");
    if (!box) return;
    var s = statuses.filter(function (x) { return x.id === selected; })[0] || statuses[0];
    box.textContent = "";
    var title = document.createElement("strong");
    title.textContent = s.label + " — " + s.role;
    var status = document.createElement("p");
    status.textContent = s.bubble + ". " + s.reason;
    var when = document.createElement("p");
    when.className = "sala-detail-when";
    when.textContent = "Última atividade: " + fmtWhen(s.lastAt);
    box.appendChild(title);
    box.appendChild(status);
    box.appendChild(when);
    if (s.lastText) {
      var last = document.createElement("p");
      last.className = "sala-detail-last";
      last.textContent = "“" + s.lastText + "”";
      box.appendChild(last);
    }
    var go = document.createElement("a");
    go.className = "sala-detail-go";
    go.href = "#equipe";
    go.textContent = "Abrir na Equipe →";
    box.appendChild(go);
  }

  function renderAll(statuses) {
    lastStatuses = statuses;
    renderInto(document.getElementById("sala-agentes-home"), statuses, true);
    renderInto(document.getElementById("sala-agentes"), statuses, false);
    renderDetail(statuses);
  }

  function setNote(text) {
    ["sala-note", "sala-note-home"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = text;
    });
  }

  function refresh() {
    var missions = localMissions();
    var batch = localBatch();
    if (!window.NashCore || !window.NashCore.teamMessages) {
      renderAll(deriveStatus([], missions, batch));
      setNote("Histórico da Equipe indisponível agora — mostrando só missões e fila deste aparelho.");
      return;
    }
    window.NashCore.teamMessages(100).then(function (messages) {
      renderAll(deriveStatus(messages, missions, batch));
      setNote("Status derivado do histórico real da Equipe + missões/fila deste aparelho · atualizado " +
        new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) +
        " · nada simulado");
    }).catch(function (err) {
      renderAll(deriveStatus([], missions, batch));
      setNote((err && err.message ? err.message : "Sem conexão com a Equipe agora.") +
        " Mostrando só dado deste aparelho.");
    });
  }

  function visible() {
    var view = document.body.getAttribute("data-current-view");
    return view === "home" || view === "sala" || view == null;
  }

  function init() {
    if (!document.getElementById("sala-agentes") &&
        !document.getElementById("sala-agentes-home")) return;
    refresh();
    setInterval(function () { if (visible()) refresh(); }, 15000);
    var observer = new MutationObserver(function () { if (visible()) refresh(); });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-current-view"] });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { AGENTS: AGENTS, deriveStatus: deriveStatus };
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();
