/*
 * NASH × LoreMotion — ferramenta MANUAL assistida (R$0).
 *
 * Estado real (2026-12-16): a LoreMotion não tem API pública nem
 * MCP lançados (API gratuita está só no roadmap dela). Portanto o
 * Nash NÃO gera vídeo sozinho aqui e NÃO automatiza a conta de
 * ninguém: ele prepara o prompt, abre o site oficial, e depois
 * importa o MP4 que o dono baixou, com preview e registro local.
 * Modelos premium dela são pagos (créditos) — fora da regra R$0;
 * o caminho indicado é só o modelo gratuito do site.
 */
(function (global) {
  "use strict";

  var SITE_URL = "https://www.loremotion.com/";
  var STORAGE_KEY = "nash:loremotion-imports:v1";
  var MAX_RECORDS = 20;

  // Prompts prontos em inglês (o modelo entende melhor), 9:16 nativo.
  var PRESETS = [
    {
      id: "clipe",
      label: "Clipe / trap",
      prompt: "Cinematic vertical music video, underground trap artist performing " +
        "in a dark neon-lit street at night, purple and blue lights, pink accents, " +
        "slow dolly-in camera, smoke in the air, shallow depth of field, 9:16"
    },
    {
      id: "produto",
      label: "Produto / loja",
      prompt: "Vertical product advertisement video, streetwear hoodie on a model " +
        "walking through a colorful city alley, golden hour light, smooth tracking " +
        "shot, confident energy, clean composition with copy space at the top, 9:16"
    },
    {
      id: "local",
      label: "Barbearia / local",
      prompt: "Vertical promotional video inside a stylish barbershop, barber " +
        "finishing a sharp haircut, warm cinematic light, slow push-in on details, " +
        "satisfying and premium mood, 9:16"
    },
    {
      id: "personagem",
      label: "Personagem",
      prompt: "Vertical animated video, gothic girl character with long purple hair " +
        "walking through a rainy cyberpunk street, neon reflections on wet ground, " +
        "cinematic camera following from behind, moody atmosphere, 9:16"
    }
  ];

  var TYPE_DIRECTION = {
    clipe: "cinematic music video energy, rhythmic camera movement",
    produto: "clean advertising composition, copy space at the top",
    local: "warm premium promotional mood, detail close-ups",
    personagem: "consistent character, cinematic following camera"
  };

  var FORMAT_DIRECTION = {
    vertical: "vertical 9:16",
    quadrado: "square 1:1",
    paisagem: "widescreen 16:9"
  };

  // Monta o prompt final. A ideia entra como o dono escreveu (sem
  // tradução fingida): presets já são em inglês; ideia livre rende
  // melhor em inglês e a tela avisa isso.
  function buildPrompt(opts) {
    opts = opts || {};
    var idea = String(opts.idea || "").trim().replace(/\s+/g, " ");
    if (!idea) return "";
    var direction = TYPE_DIRECTION[opts.type] || TYPE_DIRECTION.clipe;
    var format = FORMAT_DIRECTION[opts.format] || FORMAT_DIRECTION.vertical;
    return idea.replace(/[.\s]+$/, "") + ", " + direction +
      ", cinematic lighting, smooth camera movement, " + format;
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(".", ",") + " KB";
    return (n / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
  }

  // Só aceita vídeo de verdade; tamanho 0 ou tipo errado é recusado
  // com motivo, nunca importado em silêncio.
  function validateVideoFile(file) {
    if (!file) return { ok: false, reason: "Nenhum arquivo escolhido." };
    var type = String(file.type || "");
    var name = String(file.name || "");
    var looksVideo = type.indexOf("video/") === 0 ||
      /\.(mp4|mov|webm|m4v)$/i.test(name);
    if (!looksVideo) {
      return { ok: false, reason: "Isso não parece um vídeo (MP4/MOV/WebM)." };
    }
    if (!file.size) return { ok: false, reason: "Arquivo vazio (0 bytes)." };
    return { ok: true };
  }

  // Registro local de importações: só metadados (nome, tamanho,
  // data, prompt). O arquivo em si fica onde o dono baixou
  // (Downloads/Fotos) — o Nash não finge guardar o MP4.
  function recordImport(list, meta) {
    var out = Array.isArray(list) ? list.slice() : [];
    out.unshift({
      name: String((meta && meta.name) || "video.mp4"),
      size: Number((meta && meta.size) || 0),
      prompt: String((meta && meta.prompt) || "").slice(0, 500),
      at: (meta && meta.at) || new Date().toISOString()
    });
    return out.slice(0, MAX_RECORDS);
  }

  var api = {
    SITE_URL: SITE_URL,
    STORAGE_KEY: STORAGE_KEY,
    PRESETS: PRESETS,
    buildPrompt: buildPrompt,
    formatBytes: formatBytes,
    validateVideoFile: validateVideoFile,
    recordImport: recordImport
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.NashLoreMotion = api;

  // ---------- navegador: liga o painel ----------
  if (typeof document === "undefined") return;

  function el(id) { return document.getElementById(id); }

  function loadRecords() {
    try {
      var parsed = JSON.parse(global.localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveRecords(list) {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); }
    catch (e) { /* sem storage: registro só não persiste, sem quebrar */ }
  }

  function renderRecords() {
    var box = el("lore-imports");
    if (!box) return;
    var list = loadRecords();
    box.innerHTML = "";
    if (!list.length) {
      var empty = document.createElement("p");
      empty.className = "mission-panel-note";
      empty.textContent = "Nenhum vídeo importado ainda neste aparelho.";
      box.appendChild(empty);
      return;
    }
    list.forEach(function (r) {
      var row = document.createElement("p");
      row.className = "mission-panel-note lore-import-row";
      var when = "";
      try { when = new Date(r.at).toLocaleString("pt-BR"); } catch (e) {}
      row.textContent = "🎬 " + r.name + " · " + formatBytes(r.size) +
        (when ? " · " + when : "");
      box.appendChild(row);
    });
  }

  function setStatus(text) {
    var s = el("lore-status");
    if (s) s.textContent = text;
  }

  function currentPrompt() {
    var out = el("lore-prompt-out");
    return out ? out.value.trim() : "";
  }

  function refreshPrompt() {
    var idea = el("lore-idea");
    var type = el("lore-type");
    var format = el("lore-format");
    var out = el("lore-prompt-out");
    if (!idea || !out) return;
    out.value = buildPrompt({
      idea: idea.value,
      type: type && type.value,
      format: format && format.value
    });
  }

  function init() {
    var panel = el("video-studio");
    if (!panel) return;

    ["lore-idea", "lore-type", "lore-format"].forEach(function (id) {
      var node = el(id);
      if (node) {
        node.addEventListener("input", refreshPrompt);
        node.addEventListener("change", refreshPrompt);
      }
    });

    panel.addEventListener("click", function (e) {
      var preset = e.target.closest("[data-lore-preset]");
      if (preset) {
        var found = PRESETS.filter(function (p) {
          return p.id === preset.getAttribute("data-lore-preset");
        })[0];
        if (found) {
          var idea = el("lore-idea");
          if (idea) idea.value = found.prompt;
          refreshPrompt();
          setStatus("Prompt pronto (“" + found.label + "”) — copie e cole na LoreMotion.");
        }
        return;
      }
      if (e.target.closest("#lore-copy")) {
        var text = currentPrompt();
        if (!text) {
          setStatus("Escreva a ideia ou toque num prompt pronto antes de copiar.");
          return;
        }
        var done = function () {
          setStatus("Prompt copiado. Abra a LoreMotion, cole lá e gere no modelo gratuito.");
        };
        if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () {
            var out = el("lore-prompt-out");
            if (out) { out.focus(); out.select(); }
            setStatus("Não consegui copiar sozinho — o prompt está selecionado, copie manualmente.");
          });
        } else {
          var out2 = el("lore-prompt-out");
          if (out2) { out2.focus(); out2.select(); }
          setStatus("Prompt selecionado — copie manualmente.");
        }
      }
    });

    var fileInput = el("lore-file");
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        var file = fileInput.files && fileInput.files[0];
        var check = validateVideoFile(file);
        if (!check.ok) {
          setStatus(check.reason);
          return;
        }
        var video = el("lore-preview");
        var wrap = el("lore-preview-wrap");
        if (video && global.URL && URL.createObjectURL) {
          if (video.dataset.objectUrl) URL.revokeObjectURL(video.dataset.objectUrl);
          var url = URL.createObjectURL(file);
          video.dataset.objectUrl = url;
          video.src = url;
          if (wrap) wrap.hidden = false;
        }
        saveRecords(recordImport(loadRecords(), {
          name: file.name, size: file.size, prompt: currentPrompt()
        }));
        renderRecords();
        setStatus("Vídeo importado: " + file.name + " (" + formatBytes(file.size) +
          "). O arquivo continua onde você baixou; aqui fica o registro.");
        fileInput.value = "";
      });
    }

    var clear = el("lore-clear-imports");
    if (clear) {
      clear.addEventListener("click", function () {
        saveRecords([]);
        renderRecords();
        setStatus("Registro de importações apagado deste aparelho.");
      });
    }

    // Cartão "Criar vídeo" da Home abre Studios já na aba Vídeo.
    document.addEventListener("click", function (e) {
      var card = e.target.closest('[data-mission="criar-video"]');
      if (!card || card.disabled) return;
      if (global.NashViews) {
        global.NashViews.show("studios", true);
        global.NashViews.showStudioTab("video");
      }
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    renderRecords();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof window !== "undefined" ? window : globalThis);
