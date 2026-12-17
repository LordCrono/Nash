/* Team Chat Etapa 4 — vista sobre a inbox da casa.
 * Autoria real por origem, destinatário explícito, histórico do
 * servidor, polling honesto. Nenhum agente simulado: quem não age
 * agora fica "aguardando" até agir de verdade. */
(function () {
  "use strict";
  var AGENTS = [
    { id: "equipe", label: "Equipe" },
    { id: "nash", label: "Nash" },
    { id: "vesper", label: "Vesper" },
    { id: "muse", label: "Muse" },
    { id: "gpt", label: "GPT" },
    { id: "claude", label: "Claude" },
    { id: "gemini", label: "Gemini" },
    { id: "mistral", label: "Mistral" },
    { id: "grok", label: "Grok" }
  ];
  var NAMES = { dono: "Você", nash: "Nash", muse: "Muse", vesper: "Vesper",
    gpt: "GPT", claude: "Claude", gemini: "Gemini", mistral: "Mistral",
    grok: "Grok", sistema: "Sistema" };
  var current = "equipe";
  var timer = null;

  function el(id) { return document.getElementById(id); }
  function nameOf(origem) {
    if (NAMES[origem]) return NAMES[origem];
    if (String(origem).indexOf("conselho-") === 0) return "Conselho · " + origem.slice(9);
    return origem || "—";
  }
  function inThread(m) {
    if (current === "equipe") return true;
    return m.origem === current || m.destinatario === current ||
      (current === "vesper" && m.origem === "muse");
  }
  function render(messages) {
    var box = el("team-messages");
    if (!box) return;
    box.innerHTML = "";
    var list = messages.filter(inThread);
    if (!list.length) {
      box.innerHTML = '<p class="notice">Nenhuma mensagem nesta conversa ainda.</p>';
      return;
    }
    list.forEach(function (m) {
      var div = document.createElement("div");
      div.className = "message team-message" + (m.origem === "dono" ? " team-own" : "");
      var head = document.createElement("small");
      head.className = "team-author";
      var when = m.em ? new Date(m.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      head.textContent = nameOf(m.origem) +
        (m.destinatario && m.destinatario !== "equipe" ? " → " + nameOf(m.destinatario) : "") +
        (when ? " · " + when : "") +
        (m.estado === "falha_resposta" ? " · sem resposta (motor indisponível)" : "") +
        (m.respostaA ? " · resposta" : "");
      /* Broadcast: quem já respondeu e quem ainda deve — honesto,
       * direto do servidor, sem fingir que IA externa agiu. */
      if (m.broadcast) {
        var responderam = Object.keys(m.broadcast.respostas || {});
        var aguardando = m.broadcast.aguardando || [];
        head.textContent += " · broadcast: " +
          (responderam.length ? responderam.map(nameOf).join(", ") + " respondeu" : "ninguém respondeu ainda") +
          (aguardando.length ? " · aguardando " + aguardando.map(nameOf).join(", ") : " · todos responderam");
      }
      var body = document.createElement("div");
      body.textContent = m.texto || "";
      div.appendChild(head);
      div.appendChild(body);
      box.appendChild(div);
    });
    box.scrollTop = box.scrollHeight;
  }
  function setStatus(text) {
    var s = el("team-status");
    if (s) s.textContent = text;
  }
  function refresh() {
    if (!window.NashCore) return;
    window.NashCore.teamMessages(100).then(function (messages) {
      render(messages);
      setStatus("Histórico do servidor · atualizado " +
        new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    }).catch(function (err) {
      setStatus(err && err.message ? err.message : "Sem conexão com a equipe agora.");
    });
  }
  function buildChips() {
    var wrap = el("team-agents");
    if (!wrap) return;
    AGENTS.forEach(function (agent) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "team-chip" + (agent.id === current ? " team-chip-active" : "");
      b.textContent = agent.label;
      b.setAttribute("data-agent", agent.id);
      b.addEventListener("click", function () {
        current = agent.id;
        wrap.querySelectorAll(".team-chip").forEach(function (c) {
          c.classList.toggle("team-chip-active", c.getAttribute("data-agent") === current);
        });
        refresh();
      });
      wrap.appendChild(b);
    });
  }
  function init() {
    if (!el("team-messages")) return;
    buildChips();
    var form = el("team-form");
    if (form) {
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var input = el("team-input");
        var texto = (input.value || "").trim();
        if (!texto) return;
        input.value = "";
        setStatus(current === "equipe"
          ? "Mandando pra equipe toda…"
          : "Enviando para " + nameOf(current) + "…");
        window.NashCore.teamSend(texto, current).then(function (data) {
          if (data.message && data.message.broadcast) {
            setStatus("Broadcast registrado. Aguardando: " +
              (data.message.broadcast.aguardando || []).map(nameOf).join(", ") +
              " — cada IA responde quando agir, sem resposta simulada.");
          } else if (data.aguardando) {
            setStatus("Registrado. " + nameOf(data.aguardando) +
              " responde quando agir — sem resposta simulada.");
          }
          refresh();
        }).catch(function (err) {
          setStatus(err && err.message ? err.message : "Não foi possível enviar agora.");
        });
      });
    }
    /* Polling só com a tela Equipe aberta (honesto, sem push fingido). */
    setInterval(function () {
      if (document.body.getAttribute("data-current-view") === "equipe") refresh();
    }, 15000);
    var observer = new MutationObserver(function () {
      if (document.body.getAttribute("data-current-view") === "equipe") refresh();
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-current-view"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
