document.addEventListener("DOMContentLoaded", () => {
  const byId = id => document.getElementById(id);
  const loginForm = byId("login-form"), loginPassword = byId("login-password"), otpLoginForm = byId("otp-login-form");
  const loginEmail = byId("login-email"), loginCode = byId("login-code"), loginSendCode = byId("login-send-code");
  const loginPanel = byId("login-panel"), appContent = byId("app-content"), loginError = byId("login-error");
  const otpLoginError = byId("otp-login-error"), logout = byId("logout-button");
  const form = byId("chat-form"), input = byId("user-input"), messages = byId("messages");
  const notice = document.querySelector(".notice");

  // NASH90s home (referência visual): hero minimalista, Studio em primeiro
  // plano, resto em "Avançado". Só reorganiza o DOM — nenhuma lógica de
  // geração, API, autenticação ou src/ muda aqui.
  nashHomeLayout();

  function nashHomeLayout() {
    const app = byId("app-content");
    if (!app) return;
    const welcome = app.querySelector(".welcome");
    const homeHub = app.querySelector(".home-hub");
    const chatSection = byId("chat-section");
    const creativeTools = byId("creative-tools");
    const imageStudio = app.querySelector(".image-studio-panel");
    const videoStudio = app.querySelector(".video-studio-panel");
    const assetLibrary = app.querySelector(".asset-library-panel");
    const imageForm = byId("image-form");
    const providerSelect = byId("ai-provider");

    // --- Cabeçalho: menu, logo infinito, NASH90s, Pro, avatar ---
    const topbar = document.querySelector(".topbar");
    const brand = topbar ? topbar.querySelector(".brand") : null;
    if (brand) {
      brand.setAttribute("aria-label", "NASH90s");
      brand.innerHTML = '<span class="brand-infinity" aria-hidden="true">∞</span><span class="brand-name">NASH90s<small>Plataforma Universal de IA</small></span>';
    }
    if (topbar && !byId("nash-menu-button")) {
      const menuButton = document.createElement("button");
      menuButton.id = "nash-menu-button";
      menuButton.className = "nash-menu-button";
      menuButton.type = "button";
      menuButton.setAttribute("aria-label", "Abrir painel Avançado");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.textContent = "☰";
      menuButton.addEventListener("click", () => {
        const avancado = byId("nash-avancado");
        if (!avancado) return;
        avancado.open = !avancado.open;
        menuButton.setAttribute("aria-expanded", String(avancado.open));
        if (avancado.open) avancado.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
      });
      topbar.prepend(menuButton);
      const proBadge = document.createElement("span");
      proBadge.className = "nash-pro-badge";
      proBadge.textContent = "👑 Pro";
      topbar.append(proBadge);
      const avatar = document.createElement("span");
      avatar.id = "nash-avatar";
      avatar.className = "nash-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "∞";
      topbar.append(avatar);
    }

    // --- Hero: saudação, pergunta, pill, missão (o formulário real do chat) ---
    if (welcome) {
      const orb = welcome.querySelector(".orb");
      if (orb) orb.textContent = "∞";
      const eyebrow = welcome.querySelector(".eyebrow");
      if (eyebrow) eyebrow.style.display = "none";
      const title = welcome.querySelector("h1");
      if (title) title.textContent = "Olá, Smoky! 👑";
      const desc = welcome.querySelector(".description");
      if (desc) desc.textContent = "Qual será sua próxima missão hoje?";
      if (!welcome.querySelector(".nash-hero-pill") && desc) {
        const pill = document.createElement("p");
        pill.className = "nash-hero-pill";
        pill.textContent = "IA Sempre ao seu lado ✦";
        desc.after(pill);
      }
      if (form && form.parentNode !== welcome) {
        form.classList.add("hero-mission-form");
        if (input) input.placeholder = "Digite sua missão aqui...";
        const sendButton = form.querySelector("button[type='submit']");
        if (sendButton) sendButton.textContent = "➤";
        const micProxy = document.createElement("button");
        micProxy.type = "button";
        micProxy.className = "nash-input-icon";
        micProxy.setAttribute("aria-label", "Falar com NASH");
        micProxy.textContent = "🎙️";
        micProxy.addEventListener("click", () => {
          const real = byId("voice-input");
          if (real) real.click();
          else if (input) input.focus();
        });
        const voiceBtn = byId("voice-input");
        if (voiceBtn) {
          const syncMic = () => { micProxy.textContent = voiceBtn.textContent.indexOf("Ouvindo") === 0 ? "🔴" : "🎙️"; };
          new MutationObserver(syncMic).observe(voiceBtn, { childList: true, characterData: true, subtree: true });
        }
        const attachButton = document.createElement("button");
        attachButton.type = "button";
        attachButton.className = "nash-input-icon";
        attachButton.setAttribute("aria-label", "Anexar arquivo da biblioteca");
        attachButton.textContent = "+";
        attachButton.addEventListener("click", () => nashOpenAvancado("asset-library-title"));
        if (input) form.insertBefore(micProxy, input);
        if (sendButton) form.insertBefore(attachButton, sendButton);
        welcome.appendChild(form);
      }
    }

    // --- Studio em primeiro plano; resto do formulário em "Mais opções" ---
    if (imageStudio) {
      imageStudio.classList.add("studio-principal");
      if (homeHub) app.insertBefore(imageStudio, homeHub);
      else app.appendChild(imageStudio);
    }
    if (imageForm) {
      const generateButton = byId("image-generate");
      const generateRow = generateButton ? generateButton.closest(".image-generate-row") : null;
      const refUpload = byId("comfy-reference-upload");
      const exampleRows = imageForm.querySelectorAll(".image-examples");
      if (refUpload || exampleRows.length) {
        const more = document.createElement("details");
        more.className = "image-more";
        const summary = document.createElement("summary");
        summary.textContent = "Mais opções";
        more.append(summary);
        if (refUpload) more.append(refUpload);
        exampleRows.forEach(row => more.append(row));
        if (generateButton) imageForm.insertBefore(more, generateRow || generateButton);
        else imageForm.append(more);
      }
    }

    // --- Estúdio unificado: um prompt, dois botões (imagem e vídeo) ---
    // O status e o resultado do vídeo ficam no painel em primeiro plano e o
    // workflow + a autorização vão para "Mais opções" do formulário de
    // imagem. Os handlers leem tudo por byId, então a mudança de pai não
    // quebra nada; a validação do vídeo continua explícita no handler.
    // Deve rodar antes do bloco Avançado anexar o painel de vídeo.
    if (imageStudio && videoStudio) {
      const videoStatus = byId("video-status");
      const videoResult = byId("video-result");
      if (videoStatus) imageStudio.append(videoStatus);
      if (videoResult) imageStudio.append(videoResult);
      const more = imageForm ? imageForm.querySelector(".image-more") : null;
      if (more) {
        const workflowLabel = document.querySelector("label[for='video-workflow-file']");
        const workflowFile = byId("video-workflow-file");
        const approveLabel = byId("video-approve")?.closest("label");
        if (workflowLabel) more.append(workflowLabel);
        if (workflowFile) more.append(workflowFile);
        if (approveLabel) more.append(approveLabel);
      }
    }

    // --- Linha de modelos (home): só provedores reais do seletor ---
    if (providerSelect && welcome) {
      const homeModels = nashBuildModelRow(providerSelect, ["openai", "claude", "gemini", "deepseek"], { openai: "ChatGPT" });
      homeModels.classList.add("nash-home-models");
      app.insertBefore(homeModels, welcome.nextSibling);
    }

    // --- Navegação inferior: Início, Memória, ∞, Projetos, Mais ---
    const nav = document.querySelector(".primary-nav");
    if (nav && !nav.querySelector(".nash-nav-center")) {
      const items = [
        { label: "Início", icon: "🏠", target: "messages" },
        { label: "Memória", icon: "🧠", target: "memory-title" },
        { label: "", icon: "∞", center: true },
        { label: "Projetos", icon: "📁", target: "task-title" },
        { label: "Mais", icon: "⊞", target: "advanced-tools" },
      ];
      const frag = document.createDocumentFragment();
      for (const item of items) {
        const link = document.createElement("a");
        if (item.center) {
          link.className = "nash-nav-center";
          link.href = "#app-content";
          link.setAttribute("aria-label", "Voltar ao início");
          const icon = document.createElement("span");
          icon.textContent = item.icon;
          link.append(icon);
          link.addEventListener("click", event => {
            event.preventDefault();
            window.scrollTo({ top: 0, behavior: nashReducedMotion() ? "auto" : "smooth" });
          });
        } else {
          link.href = "#" + item.target;
          link.dataset.nashTarget = item.target;
          const icon = document.createElement("span");
          icon.textContent = item.icon;
          const label = document.createElement("small");
          label.textContent = item.label;
          link.append(icon, label);
        }
        frag.append(link);
      }
      nav.replaceChildren(frag);
    }

    // --- Chat: cabeçalho NASH Online + linha de modelos + sugestões ---
    if (chatSection) {
      const heading = chatSection.querySelector(".chat-heading");
      const headingLabel = heading ? heading.querySelector(":scope > span") : null;
      if (headingLabel) {
        headingLabel.className = "nash-chat-identity";
        headingLabel.innerHTML = '<span class="nash-chat-avatar" aria-hidden="true">∞</span><span class="nash-chat-title">NASH<small id="nash-chat-status">—</small></span>';
      }
      if (providerSelect && heading) {
        const chatModels = nashBuildModelRow(providerSelect, null, { openai: "ChatGPT" });
        chatModels.classList.add("nash-chat-models");
        heading.after(chatModels);
      }
      const firstMessage = messages ? messages.querySelector(".message") : null;
      if (firstMessage) nashAppendSuggestionChips(firstMessage);
    }

    // --- Grade de atalhos: os 6 cartões do mockup ---
    if (homeHub) {
      const grid = homeHub.querySelector(".hub-feature-grid");
      if (grid) {
        const cards = [
          nashMakeHubCard({ cls: "hub-card-create", icon: "🎨", kicker: "ESTÚDIO CRIATIVO", title: "Studio Criativo", sub: "Imagem • Vídeo • Áudio", target: "image-studio-title" }),
          nashMakeHubCard({ cls: "hub-card-chat", icon: "🤖", kicker: "NASH SWARM", title: "Agentes 90s", sub: "Execute múltiplas tarefas por você", target: "advanced-tools" }),
          nashMakeHubCardSoon({ cls: "hub-card-visual", icon: "🧊", kicker: "MULTIVERSE", title: "Multiverse", sub: "Explore infinitas possibilidades", soon: "Multiverse" }),
          nashMakeHubCard({ cls: "hub-card-library", icon: "🗂️", kicker: "MEMÓRIA", title: "Memória Infinita", sub: "Suas ideias, sempre com você", target: "memory-title" }),
          nashMakeHubCardSoon({ cls: "hub-card-tasks", icon: "🎮", kicker: "APPS & GAMES", title: "Apps & Games", sub: "Diversão e utilidades", soon: "Apps & Games" }),
          nashMakeHubCard({ cls: "hub-card-chat", icon: "🛠️", kicker: "FERRAMENTAS", title: "Ferramentas", sub: "Tudo o que precisa em um só lugar", target: "tool-registry-title" }),
          nashMakeHubCard({ cls: "hub-card-visual", icon: "🌌", kicker: "NASHVERSE", title: "Nashverse", sub: "Feed • LIFE ROOM • Perfis • Galeria", target: "nashverse-hub" }),
        ];
        grid.replaceChildren(...cards);
      }
    }

    // --- Progresso real + cartão NASH Studio ---
    if (homeHub && !byId("nash-progress")) {
      const row = document.createElement("div");
      row.className = "nash-home-row";
      const progress = document.createElement("section");
      progress.className = "nash-progress";
      progress.id = "nash-progress";
      progress.setAttribute("aria-labelledby", "nash-progress-title");
      const pTitle = document.createElement("h2");
      pTitle.id = "nash-progress-title";
      pTitle.textContent = "Seu Progresso";
      const ringWrap = document.createElement("div");
      ringWrap.className = "nash-progress-ring-wrap";
      const ring = document.createElement("div");
      ring.className = "nash-progress-ring";
      const ringValue = document.createElement("span");
      ringValue.id = "nash-progress-value";
      ringValue.textContent = "—";
      ring.append(ringValue);
      const ringCaption = document.createElement("small");
      ringCaption.className = "nash-progress-caption";
      ringCaption.textContent = "integrações configuradas";
      ringWrap.append(ring, ringCaption);
      const list = document.createElement("ul");
      list.className = "nash-progress-list";
      const valueEls = {};
      for (const [key, label] of [["kaggle", "Kaggle"], ["capabilities", "Capacidades"], ["arsenal", "Habilidades"], ["memory", "Memória"]]) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = label;
        const value = document.createElement("strong");
        value.id = "nash-progress-" + key;
        value.textContent = "—";
        li.append(name, value);
        list.append(li);
        valueEls[key] = value;
      }
      const detailsButton = document.createElement("button");
      detailsButton.type = "button";
      detailsButton.className = "nash-progress-details";
      detailsButton.textContent = "Ver Detalhes →";
      detailsButton.addEventListener("click", () => nashOpenAvancado("capability-title"));
      const footnote = document.createElement("p");
      footnote.className = "nash-progress-note";
      footnote.textContent = "Dados reais do servidor — “—” significa ainda não verificado.";
      progress.append(pTitle, ringWrap, list, detailsButton, footnote);
      const studioCard = document.createElement("section");
      studioCard.className = "nash-studio-card";
      studioCard.setAttribute("aria-labelledby", "nash-studio-card-title");
      const sTitle = document.createElement("h2");
      sTitle.id = "nash-studio-card-title";
      sTitle.textContent = "NASH Studio";
      const sSub = document.createElement("p");
      sSub.textContent = "Crie, edite e inove";
      const sPlay = document.createElement("button");
      sPlay.type = "button";
      sPlay.className = "nash-studio-play";
      sPlay.setAttribute("aria-label", "Abrir Estúdio de imagens");
      sPlay.textContent = "▶";
      const sGo = document.createElement("button");
      sGo.type = "button";
      sGo.className = "nash-studio-go";
      sGo.textContent = "Acessar Studio →";
      const openStudio = () => {
        const target = byId("image-studio-title");
        if (target) target.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
        const prompt = byId("image-prompt");
        if (prompt) prompt.focus({ preventScroll: true });
      };
      sPlay.addEventListener("click", openStudio);
      sGo.addEventListener("click", openStudio);
      studioCard.append(sTitle, sSub, sPlay, sGo);
      row.append(progress, studioCard);
      homeHub.after(row);
      nashWireProgress(valueEls, ring, ringValue);
    }

    // --- Nashverse hub (F5 lote D): seção real, montada após o home-hub.
    // O painel Studio não é reordenado nem reescrito: o hub nasce DEPOIS
    // dele e do home-hub, e a renderização vive em public/nashverse.js.
    if (homeHub && !byId("nashverse-hub")) {
      const hub = document.createElement("section");
      hub.className = "nashverse-hub";
      hub.id = "nashverse-hub";
      hub.setAttribute("aria-labelledby", "nashverse-hub-title");
      const homeRow = document.querySelector(".nash-home-row");
      if (homeRow) homeRow.after(hub);
      else homeHub.after(hub);
      if (window.Nashverse) window.Nashverse.initHub();
    }

    // --- Avançado: todo o resto, fechado por padrão ---
    if (chatSection && !byId("nash-avancado")) {
      const avancado = document.createElement("details");
      avancado.id = "nash-avancado";
      avancado.className = "nash-avancado";
      const summary = document.createElement("summary");
      summary.textContent = "⚙️ Avançado — conversa, vídeos, biblioteca e ajustes";
      avancado.append(summary);
      const homeRow = document.querySelector(".nash-home-row");
      if (homeRow) homeRow.after(avancado);
      else if (homeHub) homeHub.after(avancado);
      else app.appendChild(avancado);
      avancado.append(chatSection);
      if (videoStudio) avancado.append(videoStudio);
      if (assetLibrary) avancado.append(assetLibrary);
      if (creativeTools) creativeTools.remove();
    }
  }

  function nashReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function nashOpenAvancado(targetId) {
    const avancado = byId("nash-avancado");
    if (avancado) avancado.open = true;
    if (!targetId) return;
    const target = byId(targetId);
    if (!target) return;
    let containingDetails = target.closest("details");
    while (containingDetails) {
      containingDetails.open = true;
      containingDetails = containingDetails.parentElement?.closest("details") || null;
    }
    const destination = target.matches("details") ? target.querySelector("summary") : target;
    if (destination) destination.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
  }

  // Linha de modelos: chips criados a partir das opções REAIS do seletor
  // #ai-provider. Nada aqui inventa um provedor; a disponibilidade vem da
  // Central de capacidades (mesma fonte da UI). "Muse" não existe no seletor
  // e por isso não aparece.
  function nashBuildModelRow(select, values, labelOverrides) {
    const row = document.createElement("div");
    row.className = "nash-model-row";
    const label = document.createElement("span");
    label.className = "nash-model-row-label";
    label.textContent = "Modelos de IA";
    row.append(label);
    const chips = document.createElement("div");
    chips.className = "nash-model-chips";
    row.append(chips);
    const gridName = { cloudflare: "Workers AI / Cloudflare", groq: "Groq", openrouter: "OpenRouter", openai: "GPT / OpenAI", claude: "Claude / Anthropic", gemini: "Gemini", deepseek: "DeepSeek", swarm: "NASH SWARM" };
    const chipByValue = {};
    const syncModelChips = () => {
      for (const [value, chip] of Object.entries(chipByValue)) {
        chip.classList.toggle("is-active", select.value === value);
        chip.setAttribute("aria-pressed", String(select.value === value));
      }
    };
    for (const option of Array.from(select.options)) {
      if (values && !values.includes(option.value)) continue;
      const shortLabel = (labelOverrides && labelOverrides[option.value]) || option.textContent.split(" · ")[0].trim();
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "nash-model-chip";
      chip.dataset.provider = option.value;
      chip.dataset.available = "unknown";
      chip.title = "Disponibilidade não verificada";
      const iconEl = document.createElement("span");
      iconEl.className = "nash-model-icon";
      iconEl.setAttribute("aria-hidden", "true");
      iconEl.textContent = (shortLabel === "NASH SWARM" ? "SWARM" : shortLabel).charAt(0);
      const nameEl = document.createElement("span");
      nameEl.className = "nash-model-name";
      nameEl.textContent = shortLabel === "NASH SWARM" ? "SWARM" : shortLabel;
      const dotEl = document.createElement("span");
      dotEl.className = "nash-model-dot";
      dotEl.setAttribute("aria-hidden", "true");
      chip.append(iconEl, nameEl, dotEl);
      chip.addEventListener("click", () => {
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        syncModelChips();
      });
      chips.append(chip);
      chipByValue[option.value] = chip;
    }
    select.addEventListener("change", syncModelChips);
    syncModelChips();
    const syncAvailability = () => {
      const grid = byId("capability-grid");
      if (!grid) return;
      for (const rowEl of grid.querySelectorAll("tbody tr")) {
        const nameCell = rowEl.querySelector("th");
        const stateEl = rowEl.querySelector(".capability-state");
        if (!nameCell || !stateEl) continue;
        const name = nameCell.textContent.trim();
        for (const [value, chip] of Object.entries(chipByValue)) {
          if (gridName[value] !== name) continue;
          const state = stateEl.dataset.state;
          if (state === "ready") { chip.dataset.available = "yes"; chip.title = "Configurado"; }
          else if (state === "missing") { chip.dataset.available = "no"; chip.title = "Não configurado — dá para selecionar, mas o NASH vai usar outro motor"; }
          else { chip.dataset.available = "unknown"; chip.title = "Disponibilidade não verificada"; }
        }
      }
    };
    const grid = byId("capability-grid");
    if (grid) new MutationObserver(syncAvailability).observe(grid, { childList: true, subtree: true });
    syncAvailability();
    return row;
  }

  function nashMakeHubCard({ cls, icon, kicker, title, sub, target }) {
    const card = document.createElement("a");
    card.className = "hub-card " + cls;
    card.href = "#" + target;
    card.dataset.nashDestination = target;
    const iconEl = document.createElement("span");
    iconEl.className = "hub-card-icon";
    iconEl.setAttribute("aria-hidden", "true");
    iconEl.textContent = icon;
    const kickerEl = document.createElement("span");
    kickerEl.className = "hub-card-kicker";
    kickerEl.textContent = kicker;
    const titleEl = document.createElement("strong");
    titleEl.textContent = title;
    const subEl = document.createElement("small");
    subEl.textContent = sub;
    const arrow = document.createElement("span");
    arrow.className = "hub-card-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    card.append(iconEl, kickerEl, titleEl, subEl, arrow);
    return card;
  }

  // Cartão de recurso que ainda não existe: aparece como "Em breve", nunca
  // como se funcionasse. O toque explica, não finge abrir nada.
  function nashMakeHubCardSoon({ cls, icon, kicker, title, sub, soon }) {
    const card = document.createElement("a");
    card.className = "hub-card " + cls + " hub-card-soon";
    card.href = "#";
    card.setAttribute("aria-disabled", "true");
    const iconEl = document.createElement("span");
    iconEl.className = "hub-card-icon";
    iconEl.setAttribute("aria-hidden", "true");
    iconEl.textContent = icon;
    const kickerEl = document.createElement("span");
    kickerEl.className = "hub-card-kicker";
    kickerEl.textContent = kicker;
    const titleEl = document.createElement("strong");
    titleEl.textContent = title;
    const subEl = document.createElement("small");
    subEl.textContent = sub;
    const soonEl = document.createElement("span");
    soonEl.className = "hub-card-soon-tag";
    soonEl.textContent = "Em breve";
    const arrow = document.createElement("span");
    arrow.className = "hub-card-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    card.append(iconEl, kickerEl, titleEl, subEl, soonEl, arrow);
    card.addEventListener("click", event => {
      event.preventDefault();
      if (notice) notice.textContent = soon + " ainda não está disponível nesta versão.";
    });
    return card;
  }

  function nashAppendSuggestionChips(afterNode) {
    if (!afterNode || !afterNode.parentNode || !messages) return;
    const existing = messages.querySelector(".nash-suggestion-chips");
    if (existing) existing.remove();
    const row = document.createElement("div");
    row.className = "nash-suggestion-chips";
    row.setAttribute("aria-label", "Sugestões");
    const actions = [
      { label: "Gerar imagem", icon: "🎨", run: () => {
        const target = byId("image-studio-title");
        if (target) target.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
        const prompt = byId("image-prompt");
        if (prompt) prompt.focus({ preventScroll: true });
      } },
      { label: "Criar roteiro", icon: "📝", run: () => {
        if (input) { input.value = "Crie um roteiro sobre "; input.focus(); }
        const hero = document.querySelector(".welcome");
        if (hero) hero.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
      } },
      { label: "Escrever código", icon: "</>", run: () => {
        if (input) { input.value = "Escreva o código para "; input.focus(); }
        const hero = document.querySelector(".welcome");
        if (hero) hero.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
      } },
    ];
    for (const action of actions) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "nash-suggestion-chip";
      chip.textContent = action.icon + " " + action.label;
      chip.addEventListener("click", action.run);
      row.append(chip);
    }
    afterNode.after(row);
  }

  // Progresso: espelha estados REAIS (Kaggle, capacidades, arsenal, memória).
  // O anel mostra a fração real de integrações configuradas — ou "—" sem dados.
  function nashWireProgress(valueEls, ring, ringValue) {
    const kaggleState = byId("kaggle-connect-state");
    if (kaggleState) {
      const syncKaggle = () => {
        const text = kaggleState.textContent.trim();
        valueEls.kaggle.textContent = (text === "TOKEN SALVO" || text === "NÃO CONECTADO") ? text : "—";
      };
      new MutationObserver(syncKaggle).observe(kaggleState, { childList: true, characterData: true, subtree: true });
    }
    const capabilityStatus = byId("capability-status");
    if (capabilityStatus) {
      const syncCapabilities = () => {
        const text = capabilityStatus.textContent;
        const match = text.match(/(\d+) configurações detectadas · (\d+) dependentes\/parciais · (\d+) ainda não conectadas · (\d+) não verificadas/);
        if (!match) { valueEls.capabilities.textContent = "—"; ringValue.textContent = "—"; ring.style.setProperty("--p", "0"); return; }
        const ready = Number(match[1]);
        const total = Number(match[1]) + Number(match[2]) + Number(match[3]) + Number(match[4]);
        valueEls.capabilities.textContent = ready + " detectadas";
        if (total > 0) {
          const pct = Math.round((ready / total) * 100);
          ringValue.textContent = pct + "%";
          ring.style.setProperty("--p", String(pct));
        } else {
          ringValue.textContent = "—";
          ring.style.setProperty("--p", "0");
        }
      };
      new MutationObserver(syncCapabilities).observe(capabilityStatus, { childList: true, characterData: true, subtree: true });
      syncCapabilities();
    }
    const arsenalCount = byId("arsenal-count");
    if (arsenalCount) {
      const syncArsenal = () => {
        const text = arsenalCount.textContent.trim();
        valueEls.arsenal.textContent = /^\d+ habilidades$/.test(text) ? text : "—";
      };
      new MutationObserver(syncArsenal).observe(arsenalCount, { childList: true, characterData: true, subtree: true });
      syncArsenal();
    }
    const memoryStatus = byId("memory-status");
    if (memoryStatus) {
      const syncMemory = () => {
        const text = memoryStatus.textContent;
        if (text.indexOf("Memória carregada") === 0) valueEls.memory.textContent = "Carregada";
        else if (text.indexOf("Memória vazia") === 0) valueEls.memory.textContent = "Vazia";
        else valueEls.memory.textContent = "—";
      };
      new MutationObserver(syncMemory).observe(memoryStatus, { childList: true, characterData: true, subtree: true });
      syncMemory();
    }
  }

  // Primary navigation: keep every major destination reachable on mobile and desktop.
  const primaryNav = document.querySelector(".primary-nav");
  if (primaryNav) {
    primaryNav.addEventListener("click", event => {
      const link = event.target.closest("a[data-nash-target]");
      if (!link) return;
      const target = byId(link.dataset.nashTarget);
      if (!target) return;
      let containingDetails = target.closest("details");
      while (containingDetails) {
        containingDetails.open = true;
        containingDetails = containingDetails.parentElement?.closest("details") || null;
      }
      primaryNav.querySelectorAll("a[data-nash-target]").forEach(item => {
        item.removeAttribute("aria-current");
      });
      link.setAttribute("aria-current", "page");
      const destination = target.matches("details") ? target.querySelector("summary") : target;
      event.preventDefault();
      if (destination) {
        destination.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        if (destination.matches("h1,h2,h3,summary")) {
          if (!destination.hasAttribute("tabindex")) destination.setAttribute("tabindex", "-1");
          destination.focus({ preventScroll: true });
        }
      }
    });
  }
  const homeHub = document.querySelector(".home-hub");
  if (homeHub) {
    homeHub.addEventListener("click", event => {
      const link = event.target.closest("a[data-nash-destination]");
      if (!link) return;
      const target = byId(link.dataset.nashDestination);
      if (!target) return;
      let containingDetails = target.closest("details");
      while (containingDetails) {
        containingDetails.open = true;
        containingDetails = containingDetails.parentElement?.closest("details") || null;
      }
      event.preventDefault();
      const destination = target.matches("details") ? target.querySelector("summary") : target;
      if (destination) {
        destination.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        if (destination.matches("h1,h2,h3,summary")) {
          if (!destination.hasAttribute("tabindex")) destination.setAttribute("tabindex", "-1");
          destination.focus({ preventScroll: true });
        }
      }
    });
  }
  const voiceInputButton = byId("voice-input");
  const voiceToggleButton = byId("voice-toggle");
  const voiceStatus = byId("voice-status");
  let voiceEnabled = false;
  let imageObjectUrl = null;
  let generatedImageBlob = null;
  let recognition = null;

  function speakReply(text) {
    if (!voiceEnabled || !("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "pt-BR";
    utterance.rate = 1.02;
    utterance.pitch = 0.96;
    const voices = window.speechSynthesis.getVoices();
    const portugueseVoice = voices.find(voice => /^pt-BR$/i.test(voice.lang)) ||
      voices.find(voice => /^pt(-|_)/i.test(voice.lang));
    if (portugueseVoice) utterance.voice = portugueseVoice;
    utterance.onstart = () => { if (voiceStatus) voiceStatus.textContent = "NASH está respondendo por voz. Áudio sintetizado pelo dispositivo."; };
    utterance.onend = () => { if (voiceStatus && voiceEnabled) voiceStatus.textContent = "Resposta por voz ativada."; };
    utterance.onerror = () => { if (voiceStatus) voiceStatus.textContent = "Não foi possível reproduzir a voz neste dispositivo."; };
    window.speechSynthesis.speak(utterance);
  }

  if (voiceToggleButton) voiceToggleButton.addEventListener("click", () => {
    if (!("speechSynthesis" in window)) {
      if (voiceStatus) voiceStatus.textContent = "Este navegador não oferece síntese de voz. Tente outro navegador ou dispositivo.";
      return;
    }
    voiceEnabled = !voiceEnabled;
    voiceToggleButton.textContent = voiceEnabled ? "🔇 Parar áudio" : "🔊 Ouvir respostas";
    voiceToggleButton.setAttribute("aria-pressed", String(voiceEnabled));
    if (!voiceEnabled) window.speechSynthesis.cancel();
    if (voiceStatus) voiceStatus.textContent = voiceEnabled
      ? "Resposta por voz ativada. A voz é sintetizada pelo navegador/dispositivo."
      : "Resposta por voz desativada.";
  });

  if (voiceInputButton) voiceInputButton.addEventListener("click", () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      if (voiceStatus) voiceStatus.textContent = "Reconhecimento de voz não disponível neste navegador. No iPhone, toque no microfone do teclado para ditar sua mensagem.";
      input.focus();
      return;
    }
    if (recognition) {
      recognition.stop();
      return;
    }
    try {
      recognition = new SpeechRecognition();
      recognition.lang = "pt-BR";
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        voiceInputButton.textContent = "Ouvindo… toque para parar";
        if (voiceStatus) voiceStatus.textContent = "NASH está ouvindo. Fale seu comando em português.";
      };
      recognition.onresult = event => {
        const transcript = Array.from(event.results || [])
          .map(result => result[0]?.transcript || "").join(" ").trim();
        if (!transcript) {
          if (voiceStatus) voiceStatus.textContent = "Não consegui reconhecer a fala. Tente novamente.";
          return;
        }
        input.value = transcript;
        if (voiceStatus) voiceStatus.textContent = "Comando reconhecido. Enviando para o NASH…";
        form.requestSubmit();
      };
      recognition.onerror = event => {
        if (voiceStatus) voiceStatus.textContent = event.error === "not-allowed"
          ? "Permita o acesso ao microfone nas configurações do navegador."
          : "Falha no reconhecimento de voz (" + event.error + "). Tente novamente ou use o ditado do teclado.";
      };
      recognition.onend = () => {
        recognition = null;
        voiceInputButton.textContent = "🎙️ Falar com NASH";
      };
      recognition.start();
    } catch (error) {
      recognition = null;
      if (voiceStatus) voiceStatus.textContent = "Não foi possível iniciar o microfone. Verifique a permissão e tente novamente.";
    }
  });
  let realtimePeer = null, realtimeStream = null, realtimeChannel = null, realtimeAudio = null;
  let liveAssistantNode = null, liveAssistantText = "";
  function stopRealtimeVoice() {
    if (realtimeChannel) { try { realtimeChannel.close(); } catch {} realtimeChannel = null; }
    if (realtimePeer) { try { realtimePeer.close(); } catch {} realtimePeer = null; }
    if (realtimeStream) { for (const track of realtimeStream.getTracks()) track.stop(); realtimeStream = null; }
    if (realtimeAudio) { realtimeAudio.srcObject = null; realtimeAudio.remove(); realtimeAudio = null; }
    const start = byId("realtime-start"), stop = byId("realtime-stop");
    if (start) start.hidden = false;
    if (stop) stop.hidden = true;
    if (voiceStatus) voiceStatus.textContent = "Conversa em tempo real encerrada.";
  }
  const realtimeStart = byId("realtime-start");
  const realtimeStop = byId("realtime-stop");
  if (realtimeStop) realtimeStop.addEventListener("click", stopRealtimeVoice);
  if (realtimeStart) realtimeStart.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      if (voiceStatus) voiceStatus.textContent = "Este navegador não oferece WebRTC com microfone. Use o comando por voz convencional.";
      return;
    }
    realtimeStart.disabled = true;
    if (voiceStatus) voiceStatus.textContent = "Solicitando uma sessão segura de voz ao NASH...";
    try {
      const tokenResponse = await fetch("/api/tools/execute", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ toolId: "voice.realtime", input: {} }),
      });
      const dispatchData = await tokenResponse.json();
      if (tokenResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!tokenResponse.ok || dispatchData.status !== "completed") throw new Error(dispatchData.error?.message || "Não foi possível preparar a sessão Realtime.");
      const tokenData = dispatchData.output || {};
      realtimeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      realtimePeer = new RTCPeerConnection();
      realtimeAudio = document.createElement("audio");
      realtimeAudio.autoplay = true;
      realtimeAudio.playsInline = true;
      realtimeAudio.hidden = true;
      document.body.append(realtimeAudio);
      realtimePeer.ontrack = event => {
        realtimeAudio.srcObject = event.streams[0];
        realtimeAudio.play().catch(() => {});
      };
      for (const track of realtimeStream.getTracks()) realtimePeer.addTrack(track, realtimeStream);
      realtimeChannel = realtimePeer.createDataChannel("oai-events");
      realtimeChannel.onopen = () => {
        realtimeStart.hidden = true;
        realtimeStop.hidden = false;
        if (voiceStatus) voiceStatus.textContent = "NASH está conectado por voz em tempo real. Pode falar.";
      };
      realtimeChannel.onmessage = event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (payload.type === "conversation.item.input_audio_transcription.completed" && payload.transcript) {
          history.push({ role: "user", content: payload.transcript }); saveActiveChat();
          addMessage(payload.transcript, "user");
          liveAssistantNode = null;
          liveAssistantText = "";
        } else if (payload.type === "response.output_audio_transcript.delta" || payload.type === "response.output_text.delta") {
          if (!liveAssistantNode) {
            liveAssistantNode = addMessage("", "assistant");
            liveAssistantText = "";
          }
          liveAssistantText += payload.delta || "";
          liveAssistantNode.textContent = liveAssistantText;
        } else if (payload.type === "response.done") {
          if (liveAssistantText.trim()) history.push({ role: "assistant", content: liveAssistantText.trim() });
          liveAssistantNode = null;
          liveAssistantText = "";
        } else if (payload.type === "error") {
          if (voiceStatus) voiceStatus.textContent = "Erro na conversa ao vivo: " + (payload.error?.message || "falha no provedor");
        }
      };
      const offer = await realtimePeer.createOffer();
      await realtimePeer.setLocalDescription(offer);
      if (realtimePeer.iceGatheringState !== "complete") {
        await new Promise(resolve => {
          const done = () => {
            if (realtimePeer?.iceGatheringState === "complete") {
              realtimePeer.removeEventListener("icegatheringstatechange", done);
              resolve();
            }
          };
          realtimePeer.addEventListener("icegatheringstatechange", done);
          done();
        });
      }
      const answer = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        headers: { authorization: "Bearer " + tokenData.clientSecret, "content-type": "application/sdp" },
        body: realtimePeer.localDescription.sdp,
      });
      if (!answer.ok) throw new Error("A API Realtime recusou a conexão WebRTC.");
      await realtimePeer.setRemoteDescription({ type: "answer", sdp: await answer.text() });
    } catch (error) {
      stopRealtimeVoice();
      if (voiceStatus) voiceStatus.textContent = error.message || "Não foi possível iniciar a conversa em tempo real.";
    } finally { realtimeStart.disabled = false; }
  });
  window.addEventListener("pagehide", stopRealtimeVoice);

  const installHint = byId("install-hint");
  const installCopy = byId("install-copy");
  const installButton = byId("install-app");
  let deferredInstallPrompt = null;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (installHint && !standalone) {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    installHint.hidden = false;
    if (ios) {
      installCopy.textContent = "No iPhone: abra este endereço no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início.";
    } else {
      installCopy.textContent = "Adicione o NASH à tela inicial ou instale pelo navegador para abrir em uma janela própria.";
    }
  }
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (installButton) installButton.hidden = false;
  });
  if (installButton) installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButton.hidden = true;
    if (installCopy) installCopy.textContent = choice.outcome === "accepted" ? "NASH instalado." : "Você pode instalar pelo menu do navegador quando quiser.";
  });
  window.addEventListener("appinstalled", () => { if (installHint) installHint.hidden = true; });
  const providerSelect = byId("ai-provider");
  const googleSearchToggle = byId("google-search");
  function syncGoogleSearchAvailability() {
    if (!googleSearchToggle) return;
    const available = providerSelect?.value === "gemini" || (providerSelect?.value === "swarm" && Boolean(byId("swarm-paid-agents")?.checked));
    googleSearchToggle.disabled = !available;
    if (!available) googleSearchToggle.checked = false;
  }
  function syncSwarmOptions() {
    const wrapper = byId("swarm-paid-agents-wrap");
    if (wrapper) wrapper.hidden = providerSelect?.value !== "swarm";
    syncGoogleSearchAvailability();
  }
  const swarmPaidAgents = byId("swarm-paid-agents");
  if (swarmPaidAgents) swarmPaidAgents.addEventListener("change", syncGoogleSearchAvailability);
  if (providerSelect) providerSelect.addEventListener("change", () => {
    syncGoogleSearchAvailability();
    syncSwarmOptions();
  });

  async function loadGoogleStatus() {
    const status = byId("google-status"), connect = byId("google-connect"), disconnect = byId("google-disconnect");
    if (!status) return;
    try {
      const response = await fetch("/api/google/status", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Status Google indisponível.");
      status.textContent = !data.configured
        ? "OAuth Google ainda não configurado no servidor. Requer Client ID, Client Secret, Redirect URI e memória persistente."
        : data.connected
          ? "Conta Google conectada. Gmail e Drive disponíveis em modo somente leitura."
          : "OAuth configurado, mas nenhuma conta Google conectada.";
      if (connect) connect.hidden = Boolean(data.connected);
      if (disconnect) disconnect.hidden = !data.connected;
    } catch (error) {
      status.textContent = error.message || "Não foi possível consultar o estado Google.";
    }
  }
  const googleConnect = byId("google-connect");
  if (googleConnect) googleConnect.addEventListener("click", async () => {
    googleConnect.disabled = true;
    try {
      const response = await fetch("/api/google/oauth/start", { method: "POST", credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível iniciar OAuth Google.");
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      byId("google-status").textContent = error.message || "Falha ao conectar Google.";
      googleConnect.disabled = false;
    }
  });
  const googleDisconnect = byId("google-disconnect");
  if (googleDisconnect) googleDisconnect.addEventListener("click", async () => {
    if (!window.confirm("Desconectar a conta Google e apagar o refresh token armazenado?")) return;
    const response = await fetch("/api/google/disconnect", { method: "POST", credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) { byId("google-status").textContent = data.error || "Falha ao desconectar."; return; }
    byId("gmail-results").replaceChildren();
    byId("drive-results").replaceChildren();
    await loadGoogleStatus();
  });
  async function runGoogleSearch(kind) {
    const query = byId(kind + "-query")?.value?.trim() || "";
    const status = byId("google-status"), results = byId(kind + "-results"), button = byId(kind + "-search");
    if (!query) { status.textContent = "Digite um termo para pesquisar."; return; }
    button.disabled = true;
    status.textContent = "Pesquisando " + (kind === "gmail" ? "Gmail" : "Drive") + " em modo somente leitura...";
    try {
      const response = await fetch("/api/google/" + kind + "?" + new URLSearchParams({ q: query }), { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou ou a conta Google precisa ser reconectada."); return; }
      if (!response.ok) throw new Error(data.error || "Pesquisa Google falhou.");
      results.replaceChildren();
      const items = kind === "gmail" ? data.messages || [] : data.files || [];
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "task-item";
        const detail = document.createElement("div");
        detail.className = "task-item-content";
        const title = document.createElement("strong");
        title.textContent = kind === "gmail" ? (item.subject || "(sem assunto)") : (item.name || "Arquivo sem nome");
        const meta = document.createElement("small");
        meta.textContent = kind === "gmail" ? [item.from, item.date].filter(Boolean).join(" · ") : (item.mimeType || "") + (item.modifiedTime ? " · " + item.modifiedTime : "");
        detail.append(title, meta);
        const snippet = document.createElement("p");
        snippet.textContent = kind === "gmail" ? (item.snippet || "") : "";
        detail.append(snippet);
        const href = kind === "gmail"
          ? "https://mail.google.com/mail/u/0/#all/" + encodeURIComponent(item.id)
          : item.webViewLink;
        if (typeof href === "string") {
          try {
            const parsed = new URL(href);
            if (parsed.protocol === "https:" && (parsed.hostname === "mail.google.com" || parsed.hostname.endsWith(".google.com"))) {
              const link = document.createElement("a");
              link.href = parsed.href; link.target = "_blank"; link.rel = "noopener noreferrer";
              link.textContent = kind === "gmail" ? "Abrir mensagem" : "Abrir arquivo";
              detail.append(link);
            }
          } catch {}
        }
        row.append(detail); results.append(row);
      }
      status.textContent = items.length + " resultado(s) encontrados em " + (kind === "gmail" ? "Gmail" : "Drive") + ".";
    } catch (error) {
      status.textContent = error.message || "Falha na pesquisa Google.";
    } finally { button.disabled = false; }
  }
  const gmailSearch = byId("gmail-search");
  if (gmailSearch) gmailSearch.addEventListener("click", () => runGoogleSearch("gmail"));
  const driveSearch = byId("drive-search");
  if (driveSearch) driveSearch.addEventListener("click", () => runGoogleSearch("drive"));

  syncGoogleSearchAvailability();
  if (!loginForm || !loginPassword || !otpLoginForm || !loginEmail || !loginCode || !loginSendCode || !loginPanel || !appContent || !form || !input || !messages) {
    console.error("NASH: elementos essenciais da interface não encontrados."); return;
  }
  const history = [];
  let chatSessions = [];
  let activeChatId = null;
  let chatRestorePromise = Promise.resolve();
  const chatSyncQueue = new Map();
  function readChatSessions() { return []; }
  function persistChatSessions() {}
  async function syncChatToServer(chat) {
    if (!chat) return false;
    const snapshot = JSON.stringify(chat);
    const previous = chatSyncQueue.get(chat.id) || Promise.resolve(true);
    const current = previous.catch(() => false).then(async () => {
      const response = await fetch("/api/chats/" + encodeURIComponent(chat.id), {
        method: "PUT", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: snapshot,
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return true;
    }).catch(() => {
      const status = byId("conversation-history-status");
      if (status) status.textContent = "Sincronização não confirmada · mantenha esta aba aberta e tente novamente.";
      return false;
    });
    chatSyncQueue.set(chat.id, current);
    const saved = await current;
    const isLatest = chatSyncQueue.get(chat.id) === current;
    if (isLatest) {
      chatSyncQueue.delete(chat.id);
      if (saved) {
        const status = byId("conversation-history-status");
        if (status) status.textContent = "Conversa salva e sincronizada com sua conta.";
      }
    }
    return saved;
  }
  async function loadSyncedChats() {
    try {
      const response = await fetch("/api/chats", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error("Não foi possível listar as conversas · HTTP " + response.status);
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.chats)) {
        throw new Error("O servidor retornou um índice de conversas inválido.");
      }
      const validRemoteChats = payload.chats.filter(meta =>
        meta && typeof meta.id === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(meta.id) &&
        typeof meta.updatedAt === "string" && Number.isFinite(Date.parse(meta.updatedAt))
      );
      let synchronizationConfirmed = validRemoteChats.length === payload.chats.length;
      const remoteChats = validRemoteChats;
      for (const meta of remoteChats) {
        const local = chatSessions.find(item => item.id === meta.id);
        if (local && String(local.updatedAt) >= String(meta.updatedAt)) {
          if (!await syncChatToServer(local)) synchronizationConfirmed = false;
          continue;
        }
        const detail = await fetch("/api/chats/" + encodeURIComponent(meta.id), { credentials: "same-origin", cache: "no-store" });
        if (!detail.ok) { synchronizationConfirmed = false; continue; }
        const remote = await detail.json();
        if (!remote || remote.id !== meta.id || !Array.isArray(remote.messages) ||
            typeof remote.updatedAt !== "string" || !Number.isFinite(Date.parse(remote.updatedAt))) {
          synchronizationConfirmed = false;
          continue;
        }
        const position = chatSessions.findIndex(item => item.id === remote.id);
        if (position >= 0) chatSessions[position] = remote; else chatSessions.push(remote);
      }
      for (const local of chatSessions) {
        const remoteMeta = remoteChats.find(item => item.id === local.id);
        if ((!remoteMeta || String(local.updatedAt) > String(remoteMeta.updatedAt)) &&
            !await syncChatToServer(local)) synchronizationConfirmed = false;
      }
      chatSessions = chatSessions.sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,60);
      if (chatSessions.length) {
        const active = chatSessions.find(item => item.id === activeChatId);
        if (!active) activeChatId = chatSessions[0].id;
        const selected = chatSessions.find(item => item.id === activeChatId);
        if (selected) openChatSession(selected.id);
      }
      persistChatSessions();
      renderChatSessions();
      const status = byId("conversation-history-status");
      if (status) status.textContent = synchronizationConfirmed
        ? chatSessions.length + " conversa(s) sincronizada(s) com sua conta."
        : "Recuperação parcial · uma ou mais conversas ainda não foram confirmadas pelo servidor.";
    } catch {
      const status = byId("conversation-history-status");
      if (status) status.textContent = "Sincronização indisponível · não foi possível confirmar a recuperação remota.";
    }
  }
  function saveActiveChat() {
    if (!activeChatId) return Promise.resolve(false);
    const existing = chatSessions.find(chat => chat.id === activeChatId);
    const firstUser = history.find(item => item.role === "user")?.content || "Nova conversa";
    const chat = { id: activeChatId, title: firstUser.slice(0, 48), updatedAt: new Date().toISOString(), messages: history.slice(-200) };
    if (existing) Object.assign(existing, chat); else chatSessions.push(chat);
    persistChatSessions();
    const sync = syncChatToServer(chat);
    renderChatSessions();
    return sync;
  }
  function renderChatSessions() {
    const list = byId("chat-session-list");
    if (!list) return;
    list.replaceChildren();
    for (const chat of [...chatSessions].sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) {
      const button = document.createElement("button");
      button.type = "button"; button.className = "chat-session-item";
      button.dataset.active = String(chat.id === activeChatId);
      const title = document.createElement("strong"); title.textContent = chat.title || "Conversa";
      const date = document.createElement("small"); date.textContent = chat.updatedAt ? new Date(chat.updatedAt).toLocaleDateString("pt-BR") : "";
      button.append(title, date);
      button.addEventListener("click", () => openChatSession(chat.id));
      list.append(button);
    }
  }
  function openChatSession(id) {
    const chat = chatSessions.find(item => item.id === id);
    if (!chat) return;
    activeChatId = id; history.splice(0, history.length, ...chat.messages);
    messages.replaceChildren();
    for (const item of history) addMessage(item.content, item.role, item.toolExecutions, item.author);
    renderChatSessions();
    if (byId("conversation-history-status")) byId("conversation-history-status").textContent = "Conversa recuperada neste aparelho · " + history.length + " mensagens.";
  }
  function createNewChat() {
    saveActiveChat();
    activeChatId = crypto.randomUUID();
    history.length = 0; messages.replaceChildren();
    addMessage("Nova conversa iniciada. Qual é a missão?", "assistant");
    renderChatSessions();
    if (byId("conversation-history-status")) byId("conversation-history-status").textContent = "Chat novo · conversas anteriores continuam salvas.";
    input.focus();
  }
  const newChatButton = byId("new-chat-button");
  if (newChatButton) newChatButton.addEventListener("click", createNewChat);
  chatSessions = readChatSessions();
  activeChatId = [...chatSessions].sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]?.id || crypto.randomUUID();
  renderChatSessions();
  function showLogin(message = "") {
    loginPanel.hidden = false; appContent.hidden = true; loginError.textContent = message;
    advancedLoaded = false;
    if (advancedTools) advancedTools.open = false;
    loginPassword.value = ""; loginCode.value = ""; loginEmail.value = ""; loginPassword.focus();
  }
  async function loadTasks() {
    const status = byId("task-status");
    const list = byId("task-list");
    if (!status || !list) return null;
    try {
      const response = await fetch("/api/jobs", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return null; }
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar as tarefas.");

      // The task queue and integration readiness are separate API resources.
      // Never infer engine availability from /api/jobs, which only returns jobs.
      let integrations = {};
      try {
        const capabilityResponse = await fetch("/api/capabilities", { credentials: "same-origin" });
        if (capabilityResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return null; }
        if (capabilityResponse.ok) {
          const capabilityData = await capabilityResponse.json();
          integrations = capabilityData.integrations || {};
        }
      } catch {
        // Keep the task queue usable, but fail closed for generation engine selectors.
        integrations = {};
      }

      const comfyuiLink = byId("comfyui-open");
      const comfyuiUrl = integrations.comfyuiPublicUrl;
      const zeroGpuImageOption = document.querySelector('#image-engine option[value="huggingface"]');
      if (zeroGpuImageOption) {
        const zeroGpuReady = Boolean(integrations.huggingfaceZeroGpuConfigured);
        const zeroGpuAuthenticated = Boolean(integrations.huggingfaceZeroGpuAuthenticated);
        zeroGpuImageOption.disabled = !zeroGpuReady;
        zeroGpuImageOption.textContent = zeroGpuReady
          ? zeroGpuAuthenticated
            ? "SD 1.5 LCM · ZeroGPU (5 min/dia autenticado)"
            : "SD 1.5 LCM · ZeroGPU (2 min/dia anônimo)"
          : "SD 1.5 LCM · Hugging Face ZeroGPU requer Space configurado";
      }
      const comfyuiImageOption = document.querySelector('#image-engine option[value="comfyui"]');
      if (comfyuiImageOption) {
        const checkpointReady = Boolean(integrations.comfyuiCheckpointConfigured);
        const endpointReady = Boolean(integrations.comfyuiEndpointConfigured);
        const kaggleRunnerReady = Boolean(integrations.comfyuiKaggleRunnerConfigured);
        const comfyuiReady = kaggleRunnerReady || (endpointReady && checkpointReady);
        comfyuiImageOption.disabled = !comfyuiReady;
        comfyuiImageOption.textContent = kaggleRunnerReady
          ? "ComfyUI remoto · Kaggle configurado"
          : endpointReady && checkpointReady
            ? "ComfyUI · endpoint + checkpoint configurados"
            : "ComfyUI · requer endpoint, token, checkpoint ou Kaggle";
      }
      if (comfyuiLink) {
        if (typeof comfyuiUrl === "string" && comfyuiUrl.startsWith("https://")) {
          comfyuiLink.href = comfyuiUrl;
          comfyuiLink.hidden = false;
        } else {
          comfyuiLink.hidden = true;
          comfyuiLink.removeAttribute("href");
        }
      }
      list.replaceChildren();
      for (const job of [...(data.jobs || [])].reverse()) {
        const card = document.createElement("article");
        card.className = "task-card";
        const heading = document.createElement("div");
        heading.className = "task-card-heading";
        const title = document.createElement("strong");
        title.textContent = job.title;
        const state = document.createElement("span");
        state.className = "task-state";
        state.dataset.state = job.status;
        state.textContent = ({
          queued: "Na fila", running: "Executando", checkpointed: "Salvo para retomada",
          retrying: "Tentando novamente", completed: "Concluída", failed: "Falhou", cancelled: "Cancelada",
        })[job.status] || "Estado desconhecido";
        heading.append(title, state);
        const time = document.createElement("small");
        time.textContent = new Date(job.updatedAt).toLocaleString("pt-BR");
        card.append(heading, time);
        const inferenceConsent = document.createElement("small");
        inferenceConsent.textContent = job.paidInferenceConsent === true
          ? "Inferência paga autorizada somente nesta tarefa."
          : "Inferência paga não autorizada.";
        card.append(inferenceConsent);
        if (job.result) {
          const result = document.createElement("pre");
          result.className = "task-result";
          result.textContent = job.result;
          card.append(result);
        } else if (job.error) {
          const error = document.createElement("p");
          error.className = "task-error";
          error.textContent = job.error;
          card.append(error);
        }
        if (["queued", "running", "retrying", "checkpointed"].includes(job.status)) {
          const cancel = document.createElement("button");
          cancel.type = "button";
          cancel.className = "evolver-button task-cancel";
          cancel.textContent = "Cancelar tarefa";
          cancel.addEventListener("click", async () => {
            cancel.disabled = true;
            try {
              const response = await fetch("/api/jobs", {
                method: "PATCH", credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ expectedVersion: data.version, id: job.id, status: "cancelled" }),
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || "Não foi possível cancelar.");
              await loadTasks();
            } catch (error) {
              status.textContent = error.message || "Falha ao cancelar a tarefa.";
              cancel.disabled = false;
            }
          });
          card.append(cancel);
        }
        list.append(card);
      }
      status.textContent = (data.jobs || []).length + " tarefa(s) registrada(s). Atualização " + new Date(data.updatedAt || Date.now()).toLocaleString("pt-BR") + ".";
      return data;
    } catch (error) {
      status.textContent = error.message || "Falha ao consultar tarefas.";
      return null;
    }
  }

  document.querySelectorAll("[data-image-prompt]").forEach(button => {
    button.addEventListener("click", () => {
      const prompt = byId("image-prompt");
      if (prompt) { prompt.value = button.dataset.imagePrompt || ""; prompt.focus(); }
    });
  });
  const imageVoiceButton = byId("image-voice-input");
  const imageVoiceStatus = byId("image-voice-status");
  let imageRecognition = null;
  if (imageVoiceButton) imageVoiceButton.addEventListener("click", () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      if (imageVoiceStatus) imageVoiceStatus.textContent = "Ditado por voz não disponível neste navegador. Use o microfone do teclado.";
      return;
    }
    if (imageRecognition) {
      imageRecognition.stop();
      return;
    }
    try {
      imageRecognition = new SpeechRecognition();
      imageRecognition.lang = "pt-BR";
      imageRecognition.continuous = false;
      imageRecognition.interimResults = false;
      imageRecognition.maxAlternatives = 1;
      imageRecognition.onstart = () => {
        imageVoiceButton.textContent = "⏹ Parar de ouvir";
        imageVoiceButton.setAttribute("aria-pressed", "true");
        if (imageVoiceStatus) imageVoiceStatus.textContent = "Ouvindo sua descrição em português…";
      };
      imageRecognition.onresult = event => {
        const transcript = Array.from(event.results || [])
          .map(result => result[0]?.transcript || "").join(" ").trim();
        if (!transcript) {
          if (imageVoiceStatus) imageVoiceStatus.textContent = "Não consegui reconhecer a descrição. Tente novamente.";
          return;
        }
        const promptField = byId("image-prompt");
        if (promptField) {
          promptField.value = [promptField.value.trim(), transcript].filter(Boolean).join(" ");
          promptField.focus();
        }
        if (imageVoiceStatus) imageVoiceStatus.textContent = "Descrição transcrita. Revise o prompt e toque em Criar imagem.";
      };
      imageRecognition.onerror = event => {
        if (imageVoiceStatus) imageVoiceStatus.textContent = event.error === "not-allowed"
          ? "Permita o acesso ao microfone nas configurações do navegador."
          : "Falha no reconhecimento de voz (" + event.error + "). Use o microfone do teclado se necessário.";
      };
      imageRecognition.onend = () => {
        imageRecognition = null;
        imageVoiceButton.textContent = "🎙️ Ditar prompt";
        imageVoiceButton.setAttribute("aria-pressed", "false");
      };
      imageRecognition.start();
    } catch {
      imageRecognition = null;
      if (imageVoiceStatus) imageVoiceStatus.textContent = "Não foi possível iniciar o microfone. Verifique a permissão do navegador.";
    }
  });
  const videoVoiceButton = byId("video-voice-input");
  const videoVoiceStatus = byId("video-voice-status");
  let videoRecognition = null;
  if (videoVoiceButton) videoVoiceButton.addEventListener("click", () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      if (videoVoiceStatus) videoVoiceStatus.textContent = "Ditado não disponível neste navegador. Use o microfone do teclado.";
      return;
    }
    if (videoRecognition) { videoRecognition.stop(); return; }
    try {
      videoRecognition = new SpeechRecognition();
      videoRecognition.lang = "pt-BR";
      videoRecognition.continuous = false;
      videoRecognition.interimResults = false;
      videoRecognition.maxAlternatives = 1;
      videoRecognition.onstart = () => {
        videoVoiceButton.textContent = "⏹ Parar de ouvir";
        videoVoiceButton.setAttribute("aria-pressed", "true");
        if (videoVoiceStatus) videoVoiceStatus.textContent = "Ouvindo sua instrução de vídeo…";
      };
      videoRecognition.onresult = event => {
        const transcript = Array.from(event.results || []).map(result => result[0]?.transcript || "").join(" ").trim();
        if (!transcript) {
          if (videoVoiceStatus) videoVoiceStatus.textContent = "Não consegui reconhecer a instrução. Tente novamente.";
          return;
        }
        const field = byId("video-prompt");
        if (field) { field.value = [field.value.trim(), transcript].filter(Boolean).join(" "); field.focus(); }
        if (videoVoiceStatus) videoVoiceStatus.textContent = "Instrução transcrita. Revise e confirme o workflow para gerar.";
      };
      videoRecognition.onerror = event => {
        if (videoVoiceStatus) videoVoiceStatus.textContent = event.error === "not-allowed"
          ? "Permita o acesso ao microfone nas configurações do navegador."
          : "Falha no reconhecimento de voz (" + event.error + ").";
      };
      videoRecognition.onend = () => {
        videoRecognition = null;
        videoVoiceButton.textContent = "🎙️ Ditar instrução do vídeo";
        videoVoiceButton.setAttribute("aria-pressed", "false");
      };
      videoRecognition.start();
    } catch {
      videoRecognition = null;
      if (videoVoiceStatus) videoVoiceStatus.textContent = "Não foi possível iniciar o microfone. Verifique as permissões.";
    }
  });

  const comfyReferenceFile = byId("comfy-reference-file");
  const comfyReferenceUploadButton = byId("comfy-reference-upload-button");
  const comfyReferenceUploadStatus = byId("comfy-reference-upload-status");
  let comfyReferenceUploaded = null;
  if (comfyReferenceFile && comfyReferenceUploadButton) {
    comfyReferenceFile.addEventListener("change", () => {
      comfyReferenceUploaded = null;
      const selected = comfyReferenceFile.files?.[0];
      if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = selected
        ? selected.name + " selecionada. Envie quando o ComfyUI estiver conectado."
        : "A referência será enviada ao executor ComfyUI ativo.";
    });
    comfyReferenceUploadButton.addEventListener("click", async () => {
      const selected = comfyReferenceFile.files?.[0];
      if (!selected) { if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Escolha uma imagem primeiro."; return; }
      if (!/^image\/(png|jpeg|webp)$/i.test(selected.type) || selected.size > 12_000_000 || !selected.size) {
        if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Formato inválido. Use PNG, JPG ou WEBP até 12 MB.";
        return;
      }
      const imageEngine = byId("image-engine");
      if (imageEngine && imageEngine.value !== "comfyui") {
        if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Selecione ComfyUI como motor para enviar a referência.";
        return;
      }
      comfyReferenceUploadButton.disabled = true;
      if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Verificando executor ComfyUI…";
      try {
        const statusResponse = await fetch("/api/kaggle/runner/status", { credentials: "same-origin", cache: "no-store" });
        const runnerStatus = await statusResponse.json();
        if (statusResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!statusResponse.ok) throw new Error(runnerStatus.error || "Não foi possível consultar o executor.");
        if (runnerStatus.runner?.state === "stale") {
          const reconciled = await reconcileTerminalKaggleSession(comfyReferenceUploadStatus);
          if (!reconciled) throw new Error("O heartbeat está atrasado e o estado Kaggle não autorizou a liberação. A sessão foi preservada.");
        }
        if (!["ready", "busy"].includes(runnerStatus.runner?.state)) {
          if (!window.confirm("O executor ComfyUI ainda não está ativo. Autorizar a inicialização da sessão GPU gratuita do Kaggle para enviar a referência? A cota gratuita é limitada.")) {
            if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Upload cancelado. Nenhuma sessão GPU foi iniciada.";
            return;
          }
          const startResponse = await fetch("/api/kaggle/runner/start", {
            method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
            body: JSON.stringify({ approveExecution: true }),
          });
          const startData = await startResponse.json();
          if (startResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
          if (!startResponse.ok) throw new Error(startData.error || "Não foi possível iniciar o executor.");
          if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Aguardando sessão GPU gratuita e ComfyUI…";
          let ready = false;
          for (let attempt = 0; attempt < 90; attempt += 1) {
            await new Promise(resolve => window.setTimeout(resolve, 10000));
            const poll = await fetch("/api/kaggle/runner/status", { credentials: "same-origin", cache: "no-store" });
            const state = await poll.json();
            if (poll.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
            if (!poll.ok) throw new Error(state.error || "Falha ao consultar inicialização do executor.");
            const authBlocked = kaggleAuthBlockedReason(state);
            if (authBlocked) throw new Error(authBlocked + " Reconecte o token Kaggle e tente novamente.");
            if (["ready", "busy"].includes(state.runner?.state)) { ready = true; break; }
            if (state.runner?.state === "stale" || (!state.starting && !state.runner?.configured)) throw new Error("O executor não ficou pronto. Verifique a conexão Kaggle.");
          }
          if (!ready) throw new Error("Tempo esgotado aguardando o executor Kaggle. Tente novamente.");
        }
        if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Enviando imagem de referência…";
        const form = new FormData();
        form.append("image", selected, selected.name);
        const response = await fetch("/api/comfyui/upload-image", { method: "POST", credentials: "same-origin", body: form });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Upload não concluído.");
        comfyReferenceUploaded = data;
        if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = "Referência enviada ao ComfyUI: " + data.name + ". Agora ela será usada no workflow img2img.";
      } catch (error) {
        comfyReferenceUploaded = null;
        if (comfyReferenceUploadStatus) comfyReferenceUploadStatus.textContent = error.message || "Falha no upload. Confirme que o executor está ativo.";
      } finally { comfyReferenceUploadButton.disabled = false; }
    });
  }

  // Fail-fast do Kaggle: quando o Kaggle recusa a autorização (401/403), o
  // worker marca kernelStatus.blocked. Quem espera a GPU deve parar na hora
  // e mostrar o motivo real, em vez de ficar até 30 min em "preparando a GPU".
  function kaggleAuthBlockedReason(snapshot) {
    if (snapshot?.kernelStatus?.blocked === true) {
      return snapshot.kernelStatus.error || "A autorização do Kaggle foi recusada ou expirou.";
    }
    return null;
  }

  async function reconcileTerminalKaggleSession(statusNode) {
    const response = await fetch("/api/kaggle/runner/status", { credentials: "same-origin", cache: "no-store" });
    const snapshot = await response.json();
    if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return false; }
    if (!response.ok) throw new Error(snapshot.error || "Não foi possível consultar o estado Kaggle.");
    const authBlocked = kaggleAuthBlockedReason(snapshot);
    if (authBlocked) throw new Error(authBlocked + " Reconecte o token Kaggle e tente novamente.");
    if (snapshot.runner?.state !== "stale") return false;
    const kernelState = snapshot.kernelStatus?.checked === true ? snapshot.kernelStatus.state : "unknown";
    const terminal = ["complete", "error", "cancel_acknowledged"].includes(kernelState);
    if (!terminal) {
      if (statusNode) statusNode.textContent = kernelState === "running" || kernelState === "queued"
        ? "O Kaggle ainda informa kernel " + kernelState.toUpperCase() + ", mas o heartbeat NASH está atrasado. A sessão foi preservada para evitar duplicar a GPU."
        : "Heartbeat atrasado e estado Kaggle não confirmado. A sessão foi preservada.";
      return false;
    }
    if (!window.confirm("O Kaggle confirmou que a sessão está em estado terminal (" + kernelState.toUpperCase() + "). Autorizar a reconciliação segura do registro para permitir uma nova tentativa?")) return false;
    const retired = await fetch("/api/kaggle/runner/reconcile", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmTerminalRetirement: true }),
    });
    const result = await retired.json();
    if (retired.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return false; }
    if (!retired.ok) throw new Error(result.error || "Não foi possível reconciliar a sessão Kaggle.");
    if (result.retired === true && statusNode) {
      statusNode.textContent = "Sessão Kaggle terminal reconciliada com segurança. Envie a geração novamente para iniciar uma nova tentativa.";
    }
    return result.retired === true;
  }

  const imageForm = byId("image-form");
  if (imageForm) imageForm.addEventListener("submit", async event => {
    event.preventDefault();
    const prompt = byId("image-prompt").value.trim();
    const engine = byId("image-engine")?.value || "comfyui";
    const button = byId("image-generate");
    const status = byId("image-status");
    const result = byId("image-result");
    const image = byId("generated-image");
    const download = byId("image-download");
    if (!prompt) return;
    const paidInferenceSelected = engine === "flux";
    if (!window.confirm(
      engine === "comfyui"
        ? "A geração pode iniciar uma sessão GPU gratuita no Kaggle se ainda não houver um executor ativo. Isso usa a cota gratuita disponível da sua conta Kaggle. Deseja continuar?"
        : paidInferenceSelected
          ? "FLUX.1 schnell usa Workers AI. A cota gratuita é limitada; em contas Workers Paid, o uso acima da cota pode gerar cobrança. Esta confirmação autoriza somente esta imagem. Deseja continuar?"
          : "A geração pode consumir a cota gratuita do provedor selecionado. Deseja continuar?"
    )) {
      status.textContent = "Geração cancelada. Nenhuma tarefa foi enviada ao executor.";
      return;
    }
    button.disabled = true;
    let imageBlob;
    let modelLabel;
    // Motor instantâneo (FLUX.1 schnell): gera sem sessão GPU. Usado quando o
    // usuário escolhe FLUX e como fallback imediato quando o Kaggle recusa a
    // autorização — sempre com confirmação, porque a cota pode gerar cobrança.
    const generateWithInstantEngine = async () => {
      status.textContent = "O NASH está criando sua imagem com FLUX.1 schnell…";
      const response = await fetch("/api/images/generate", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt, approvePaidInference: true }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível gerar a imagem.");
      if (typeof data.dataUri !== "string" || !data.dataUri.startsWith("data:image/jpeg;base64,")) {
        throw new Error("O servidor não retornou uma imagem válida.");
      }
      const imageResponse = await fetch(data.dataUri);
      if (!imageResponse.ok) throw new Error("Não foi possível preparar o arquivo da imagem.");
      imageBlob = await imageResponse.blob();
      modelLabel = data.model || "FLUX.1 schnell";
      return true;
    };
    try {
      if (engine === "huggingface") {
        status.textContent = "Enviando prompt ao Hugging Face ZeroGPU gratuito…";
        const submitted = await fetch("/api/huggingface/zero-gpu/generate", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt, approveExecution: true }),
        });
        const job = await submitted.json();
        if (submitted.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!submitted.ok || !job.eventId) throw new Error(job.error || "Não foi possível iniciar a geração ZeroGPU.");
        let output = null;
        for (let attempt = 0; attempt < 40; attempt += 1) {
          await new Promise(resolve => window.setTimeout(resolve, 3000));
          status.textContent = "Fila gratuita ZeroGPU: " + (attempt + 1) + "/40 · aguardando/processando modelo SD 1.5 LCM";
          const poll = await fetch("/api/huggingface/zero-gpu/jobs/" + encodeURIComponent(job.eventId), { credentials: "same-origin" });
          const state = await poll.json();
          if (poll.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
          if (!poll.ok) throw new Error(state.error || "Não foi possível consultar a fila ZeroGPU.");
          if (state.state === "blocked" || state.state === "failed") throw new Error(state.error || "A geração ZeroGPU não foi concluída.");
          if (state.state === "completed") { output = state.image; break; }
        }
        if (!output) throw new Error("A geração ainda está na fila ou excedeu o tempo de espera desta sessão. O prompt foi preservado; tente novamente mais tarde.");
        if (!output.path) throw new Error("O Space concluiu, mas não retornou um caminho de arquivo recuperável.");
        status.textContent = "Recuperando a imagem gerada pelo modelo SD 1.5 LCM…";
        const outputResponse = await fetch("/api/huggingface/zero-gpu/output?" + new URLSearchParams({ path: output.path }), { credentials: "same-origin" });
        if (!outputResponse.ok) {
          const failure = await outputResponse.json().catch(() => ({}));
          throw new Error(failure.error || "Não foi possível recuperar a imagem ZeroGPU.");
        }
        imageBlob = await outputResponse.blob();
        modelLabel = "SD 1.5 LCM · Hugging Face ZeroGPU (gratuito)";
      } else if (engine === "comfyui" || engine === "auto") {
        status.textContent = engine === "auto" ? "NASH Compute Manager selecionando o melhor executor…" : "Enviando workflow ao ComfyUI…";
        const endpoint = engine === "auto" ? "/api/compute/execute" : "/api/comfyui/generate";
        const payload = engine === "auto" ? { type: "image", engine: "auto", prompt, approveExecution: true } : { prompt, approveExecution: true, ...(comfyReferenceUploaded?.name ? { referenceFilename: comfyReferenceUploaded.name, referenceSubfolder: comfyReferenceUploaded.subfolder || "" } : {}) };
        const submitComfyOrCompute = async (requestPayload) => {
          let response = await fetch(endpoint, {
            method: "POST", credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(requestPayload),
          });
          let responseData = await response.json();
          if (response.status === 402 && responseData.blockedBy === "paid_inference_consent") {
            const approved = window.confirm(
              "ComfyUI não conseguiu aceitar esta imagem. O fallback FLUX/Workers AI pode gerar cobrança conforme seu plano e a cota. Autorizar FLUX somente para esta imagem?"
            );
            if (!approved) throw new Error("Geração cancelada. Nenhuma inferência paga foi chamada.");
            response = await fetch(endpoint, {
              method: "POST", credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ ...requestPayload, approvePaidInference: true }),
            });
            responseData = await response.json();
          }
          return { response, data: responseData };
        };
        const initialSubmission = await submitComfyOrCompute(payload);
        const submitted = initialSubmission.response;
        let job = initialSubmission.data;
        let usedInstantFallback = false;
        if (submitted.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!submitted.ok) throw new Error(job.error || "Não foi possível iniciar o executor de imagem.");
        if (job.state === "stale") {
          const reconciled = await reconcileTerminalKaggleSession(status);
          if (reconciled) throw new Error("Sessão terminal reconciliada. Agora envie a geração novamente.");
          throw new Error("O executor está com heartbeat atrasado. Consulte o estado Kaggle antes de tentar novamente.");
        }
        if (job.state === "starting" || job.state === "ready") {
          status.textContent = "NASH está preparando a GPU gratuita e iniciando o ComfyUI…";
          let runnerReady = false;
          for (let attempt = 0; attempt < 180; attempt += 1) {
            await new Promise(resolve => window.setTimeout(resolve, 10000));
            const runnerResponse = await fetch("/api/kaggle/runner/status", { credentials: "same-origin" });
            const runnerStatus = await runnerResponse.json();
            if (runnerResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
            if (!runnerResponse.ok) throw new Error(runnerStatus.error || "Não foi possível acompanhar o executor Kaggle.");
            const authBlocked = kaggleAuthBlockedReason(runnerStatus);
            if (authBlocked) {
              status.textContent = authBlocked + " Tentando o motor instantâneo…";
              const useInstant = window.confirm(authBlocked + " O Kaggle recusou a autorização e a GPU não vai iniciar. Gerar esta imagem agora com o motor instantâneo (FLUX.1 schnell)? A cota gratuita é limitada; em contas Workers Paid, o uso acima da cota pode gerar cobrança.");
              if (!useInstant) throw new Error(authBlocked + " Reconecte o token Kaggle e tente novamente.");
              usedInstantFallback = true;
              if (!await generateWithInstantEngine()) return;
              modelLabel += " · fallback automático";
              break;
            }
            if (runnerStatus.runner?.state === "stale") {
              const reconciled = await reconcileTerminalKaggleSession(status);
              if (reconciled) throw new Error("Sessão terminal reconciliada. Envie a geração novamente.");
              throw new Error("O executor Kaggle está com heartbeat atrasado; a sessão foi preservada.");
            }
            if (runnerStatus.runner?.state === "ready") { runnerReady = true; break; }
            if (!runnerStatus.starting && runnerStatus.runner?.state === "offline") {
              throw new Error("A sessão gratuita do Kaggle não iniciou. Verifique a autorização ou a disponibilidade da GPU.");
            }
            if (attempt % 6 === 5) status.textContent = "Preparando ComfyUI no Kaggle… " + Math.round((attempt + 1) * 10 / 60) + " min";
          }
          if (!runnerReady && !usedInstantFallback) throw new Error("O Kaggle ainda não disponibilizou a sessão ComfyUI após 30 minutos.");
          if (!usedInstantFallback) {
            status.textContent = "GPU pronta. Enviando o prompt ao ComfyUI…";
            const retriedSubmission = await submitComfyOrCompute(payload);
            const retry = retriedSubmission.response;
            job = retriedSubmission.data;
            if (retry.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
            if (!retry.ok) throw new Error(job.error || "Não foi possível enviar o prompt ao ComfyUI.");
            if (job.state === "starting") throw new Error("O executor voltou ao estado de inicialização. Tente novamente em instantes.");
          }
        }
        if (!usedInstantFallback && typeof job.dataUri === "string" && job.dataUri.startsWith("data:image/jpeg;base64,")) {
          const imageResponse = await fetch(job.dataUri);
          if (!imageResponse.ok) throw new Error("Não foi possível preparar a imagem do executor automático.");
          imageBlob = await imageResponse.blob();
          modelLabel = job.executor === "cloudflare-workers-ai" ? "FLUX.1 schnell (NASH Compute Manager)" : "NASH Compute Manager";
          if (job.fallback) modelLabel += " · fallback automático";
        } else if (!usedInstantFallback) {
        let output = null;
        for (let attempt = 0; attempt < 225; attempt += 1) {
          const pollDelay = Math.min(2000 + attempt * 120, 8000);
          await new Promise(resolve => window.setTimeout(resolve, pollDelay));
          const executorQuery = job.executor === "comfyui-secondary" ? "?executor=secondary" : "";
          const poll = await fetch("/api/comfyui/jobs/" + encodeURIComponent(job.promptId) + executorQuery, { credentials: "same-origin" });
          const state = await poll.json();
          if (poll.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
          if (!poll.ok) throw new Error(state.error || "Não foi possível consultar o ComfyUI.");
          if (state.state === "failed") throw new Error(state.error || "O ComfyUI informou falha na geração.");
          if (state.state === "completed") {
            output = (state.outputs || []).find(file => file.type === "output" && /\.(png|jpe?g|webp|gif)$/i.test(file.filename));
            if (!output) throw new Error("O ComfyUI terminou, mas não retornou uma imagem de saída.");
            break;
          }
          if (attempt % 15 === 14) status.textContent = "ComfyUI processando a imagem… (" + Math.round((attempt + 1) * 8 / 60) + " min)";
        }
        if (!output) throw new Error("O ComfyUI ainda pode estar processando após 30 minutos. ID da tarefa: " + job.promptId);
        status.textContent = "Baixando o resultado do ComfyUI…";
        const params = new URLSearchParams({ filename: output.filename, subfolder: output.subfolder || "", type: output.type, ...(job.executor === "comfyui-secondary" ? { executor: "secondary" } : {}) });
        const outputResponse = await fetch("/api/comfyui/output?" + params.toString(), { credentials: "same-origin" });
        if (!outputResponse.ok) {
          const failure = await outputResponse.json().catch(() => ({}));
          throw new Error(failure.error || "Não foi possível recuperar a imagem do ComfyUI.");
        }
        imageBlob = await outputResponse.blob();
        modelLabel = engine === "auto" ? "ComfyUI (NASH Compute Manager)" : "ComfyUI";
        }
      } else {
        if (!await generateWithInstantEngine()) return;
      }
      if (!imageBlob || !imageBlob.type.startsWith("image/") || !imageBlob.size) {
        throw new Error("O arquivo recebido não é uma imagem válida.");
      }
      if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
      generatedImageBlob = imageBlob;
      imageObjectUrl = URL.createObjectURL(imageBlob);
      image.src = imageObjectUrl;
      download.href = imageObjectUrl;
      const extension = ({ "image/png": "png", "image/webp": "webp", "image/gif": "gif" })[imageBlob.type] || "jpg";
      download.download = "nash-image." + extension;
      result.hidden = false;
      result.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      status.textContent = "Imagem criada com sucesso pelo " + modelLabel + ". Ela está nesta sessão; baixe para guardar uma cópia.";
    } catch (error) {
      status.textContent = error.message || "Falha ao gerar a imagem. Tente novamente.";
    } finally {
      button.disabled = false;
    }
  });

  const imageShareButton = byId("image-share");
  if (imageShareButton) imageShareButton.addEventListener("click", async () => {
    if (!generatedImageBlob) return;
    const file = new File([generatedImageBlob], "nash-image.jpg", { type: generatedImageBlob.type || "image/jpeg" });
    try {
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Imagem criada pelo NASH" });
        byId("image-status").textContent = "Compartilhamento aberto. No iPhone, escolha Salvar imagem para guardar na Fototeca.";
      } else if (imageObjectUrl) {
        window.open(imageObjectUrl, "_blank", "noopener");
        byId("image-status").textContent = "Imagem aberta em outra aba. Use o menu do navegador para salvar ou compartilhar.";
      }
    } catch (error) {
      if (error.name !== "AbortError") byId("image-status").textContent = "Não foi possível abrir o compartilhamento. Use o botão Baixar imagem.";
    }
  });

  const imageSaveLibraryButton = byId("image-save-library");
  if (imageSaveLibraryButton) imageSaveLibraryButton.addEventListener("click", async () => {
    if (!generatedImageBlob) return;
    imageSaveLibraryButton.disabled = true;
    imageSaveLibraryButton.textContent = "Salvando…";
    try {
      const mimeType = generatedImageBlob.type || "image/jpeg";
      const extension = ({ "image/png": "png", "image/webp": "webp", "image/gif": "gif" })[mimeType] || "jpg";
      const response = await fetch("/api/assets?name=" + encodeURIComponent("nash-image." + extension), {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": mimeType },
        body: generatedImageBlob,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a imagem.");
      imageSaveLibraryButton.textContent = "Salvo na Biblioteca ✓";
      byId("image-status").textContent = "Imagem salva na Biblioteca: " + data.name;
      await loadAssetLibrary();
    } catch (error) {
      imageSaveLibraryButton.disabled = false;
      imageSaveLibraryButton.textContent = "Tentar salvar novamente";
      byId("image-status").textContent = error.message || "Falha ao salvar a imagem na Biblioteca.";
    }
  });

  const imageCopyPromptButton = byId("image-copy-prompt");
  if (imageCopyPromptButton) imageCopyPromptButton.addEventListener("click", async () => {
    const prompt = byId("image-prompt").value.trim();
    if (!prompt) {
      byId("image-status").textContent = "Escreva um prompt antes de copiar.";
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      byId("image-status").textContent = "Prompt copiado. Cole-o na célula PROMPT do notebook ComfyUI no Colab.";
    } catch {
      const field = byId("image-prompt");
      field.focus(); field.select();
      byId("image-status").textContent = "Selecionei o prompt. Copie e cole-o na célula PROMPT do notebook ComfyUI.";
    }
  });

  // Envia um formulário respeitando a validação nativa; em ambientes sem
  // requestSubmit (jsdom), despacha o evento submit diretamente.
  const nashRequestSubmit = form => {
    if (!form) return;
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  };

  // "Gerar novamente": reexecuta o fluxo de imagem com o mesmo prompt, sem
  // redigitar. O executor gera uma imagem nova com seed nova a cada envio
  // (o workflow ComfyUI usa Date.now() por envio; FLUX/ZeroGPU são
  // não-determinísticos por chamada), então a segunda imagem não é cópia
  // da primeira — é uma nova tentativa com o mesmo pedido.
  const imageRegenerateButton = byId("image-regenerate");
  if (imageRegenerateButton) imageRegenerateButton.addEventListener("click", () => {
    const prompt = byId("image-prompt")?.value.trim() || "";
    if (!prompt) {
      byId("image-status").textContent = "Escreva um prompt antes de gerar novamente.";
      return;
    }
    nashRequestSubmit(byId("image-form"));
  });

  const taskForm = byId("task-form");
  if (taskForm) taskForm.addEventListener("submit", async event => {
    event.preventDefault();
    const title = byId("task-title-input").value.trim();
    const taskInput = byId("task-input").value.trim();
    const paidInferenceConsent = Boolean(byId("task-paid-inference-consent")?.checked);
    const submit = byId("task-submit");
    const status = byId("task-status");
    if (!title || !taskInput) return;
    if (paidInferenceConsent && !window.confirm("Esta tarefa poderá usar Workers AI, Gemini ou Groq e consumir créditos pagos. Autorizar inferência paga somente para esta tarefa?")) {
      byId("task-paid-inference-consent").checked = false;
      return;
    }
    submit.disabled = true;
    status.textContent = paidInferenceConsent
      ? "Registrando tarefa com autorização de inferência paga..."
      : "Registrando tarefa sem autorizar inferência paga...";
    try {
      const current = await loadTasks();
      if (!current) throw new Error("Não foi possível ler a versão atual da fila.");
      const response = await fetch("/api/jobs", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: current.version, task: {
          title, input: taskInput, paidInferenceConsent,
          ...(paidInferenceConsent ? { idempotencyKey: "paid-consent-" + crypto.randomUUID() } : {}),
        } }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar a tarefa.");
      byId("task-title-input").value = "";
      byId("task-input").value = "";
      byId("task-paid-inference-consent").checked = false;
      status.textContent = "Tarefa enviada. O executor do NASH foi acionado.";
      await loadTasks();
    } catch (error) {
      status.textContent = error.message || "Falha ao enviar tarefa.";
    } finally {
      submit.disabled = false;
    }
  });
  async function loadNotifications() {
    const status = byId("notification-status");
    const list = byId("notification-list");
    if (!status || !list) return null;
    try {
      const response = await fetch("/api/notifications", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return null; }
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar os notificações.");
      list.replaceChildren();
      const items = Array.isArray(data.items) ? data.items : [];
      for (const item of items) {
        const card = document.createElement("article");
        card.className = "task-card";
        const heading = document.createElement("div");
        heading.className = "task-card-heading";
        const title = document.createElement("strong");
        title.textContent = item.title || "Aviso do NASH";
        const state = document.createElement("span");
        state.className = "task-state";
        state.dataset.state = item.read ? "completed" : "queued";
        state.textContent = item.read ? "Lida" : "Nova";
        heading.append(title, state);
        const time = document.createElement("small");
        time.textContent = item.createdAt ? new Date(item.createdAt).toLocaleString("pt-BR") : "";
        card.append(heading, time);
        if (item.message) {
          const message = document.createElement("p");
          message.textContent = item.message;
          card.append(message);
        }
        if (!item.read) {
          const markRead = document.createElement("button");
          markRead.type = "button";
          markRead.className = "evolver-button task-cancel";
          markRead.textContent = "Marcar como lida";
          markRead.addEventListener("click", async () => {
            markRead.disabled = true;
            try {
              const updated = await fetch("/api/notifications", {
                method: "PATCH", credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ expectedVersion: data.version, id: item.id, read: true }),
              });
              const result = await updated.json();
              if (!updated.ok) throw new Error(result.error || "Não foi possível atualizar o aviso.");
              await loadNotifications();
            } catch (error) {
              status.textContent = error.message || "Falha ao atualizar o aviso.";
              markRead.disabled = false;
            }
          });
          card.append(markRead);
        }
        list.append(card);
      }
      const unread = items.filter(item => !item.read).length;
      status.textContent = items.length + " aviso(s) salvo(s) · " + unread + " não lido(s).";
      return data;
    } catch (error) {
      status.textContent = error.message || "Falha ao carregar avisos.";
      return null;
    }
  }
  const notificationReadAll = byId("notification-read-all");
  if (notificationReadAll) notificationReadAll.addEventListener("click", async () => {
    notificationReadAll.disabled = true;
    try {
      const current = await loadNotifications();
      if (!current || !current.items.some(item => !item.read)) return;
      const response = await fetch("/api/notifications", {
        method: "PATCH", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: current.version, readAll: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível marcar os avisos.");
      await loadNotifications();
    } catch (error) {
      const status = byId("notification-status");
      if (status) status.textContent = error.message || "Falha ao atualizar avisos.";
    } finally {
      notificationReadAll.disabled = false;
    }
  });
  const taskRefresh = byId("task-refresh");
  if (taskRefresh) taskRefresh.addEventListener("click", async () => { await loadTasks(); await loadNotifications(); });

  async function loadCapabilities() {
    const status = byId("capability-status");
    const grid = byId("capability-grid");
    if (!status || !grid) return;
    status.textContent = "Consultando o estado real das integrações...";
    try {
      const response = await fetch("/api/capabilities", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar as capacidades.");
      const groups = [
        ["IA e modelos", [
          ["Workers AI / Cloudflare", "Motor principal de conversa e tarefas do NASH.", data.providers?.cloudflare],
          ["Groq", "Motor externo de inferência; depende de chave e limites da conta.", data.providers?.groq],
          ["OpenRouter", "Rota gratuita de modelos; sujeita a limite diário.", data.providers?.openrouter],
          ["GPT / OpenAI", "Modelo externo; requer chave de API própria.", data.providers?.openai],
          ["Gemini", "Modelo externo e base para Pesquisa Google.", data.providers?.gemini],
          ["Claude / Anthropic", "Modelo externo; requer chave de API própria.", data.providers?.claude],
          ["DeepSeek", "Modelo externo; requer chave de API própria.", data.providers?.deepseek],
          ["NASH SWARM", "Orquestra em paralelo os agentes que estiverem realmente conectados.", data.providers?.swarm],
        ]],
        ["Pesquisa, código e integrações", [
          ["Pesquisa Google", "Pesquisa web via integração Gemini.", data.integrations?.googleSearch],
          ["GitHub Evolver", "Analisa código e pode preparar propostas/PRs isolados.", data.integrations?.githubEvolution],
          ["Google OAuth", "Login/integração direta com conta Google.", data.integrations?.googleOAuth],
          ["Google Colab", "Executor GPU; nesta versão depende de sessão manual.", data.integrations?.colabRuntime],
          ["Kaggle ComfyUI Runner", "Executor GPU gratuito com inicialização automática após conectar a conta.", data.integrations?.comfyuiKaggleRunnerConfigured],
          ["ComfyUI — conexão", "Motor local/remoto de imagens; requer gateway HTTPS, token e checkpoint.", data.integrations?.comfyuiEndpointConfigured || data.integrations?.comfyui],
          ["ComfyUI GPU secundária", "Segundo endpoint independente; necessário para failover real entre GPUs.", data.integrations?.comfyuiSecondaryHealthy],
          ["Download do ComfyUI", "Recuperação e salvamento do resultado no aparelho; depende da conexão ComfyUI.", data.integrations?.comfyuiEndpointConfigured || data.integrations?.comfyui],
          ["Biblioteca R2", "Armazenamento permanente privado de arquivos; exige bucket e binding NASH_R2.", data.integrations?.r2Storage],
        ]],
        ["Imagem, vídeo e movimento", [
          ["FLUX.1 schnell", "Geração de imagens já exposta no Estúdio do NASH.", data.integrations?.imageGeneration],
          ["PRYX ComfyUI Higgsfield", "Pacote de nós instalado e detectado no ComfyUI; a chave API Higgsfield ainda precisa estar configurada.", data.integrations?.comfyuiHiggsfield],
          ["Seedance 2.5", "Modelo detectado no catálogo PRYX do ComfyUI; requer chave API e acesso habilitado na conta.", data.integrations?.comfyuiSeedance25],
          ["Seedance 2.0", "Alternativa mais antiga presente no catálogo PRYX; não há um ID separado chamado Seedance 2 Fast nesta revisão.", data.integrations?.comfyuiSeedance20],
          ["Genjutsu Motion Transfer", "Modelo detectado no nó de edição PRYX do ComfyUI; requer chave API e acesso habilitado na conta.", data.integrations?.comfyuiGenjutsu],
          ["Workflow de vídeo ComfyUI", "Executa workflows API importados e recupera vídeos; requer ComfyUI e nós Higgsfield detectados.", data.integrations?.comfyuiVideoWorkflow],
          ["Geração de vídeos no NASH", "Envio, acompanhamento e entrega de vídeos no próprio app.", data.integrations?.videoGeneration],
        ]],
        ["Voz, memória e conversas", [
          ["Falar com NASH", "Reconhecimento de voz do navegador; varia por aparelho e navegador.", data.voice?.browserSpeechRecognition === "browser_dependent" ? "browser" : data.voice?.browserSpeechRecognition],
          ["Ouvir respostas", "Leitura de respostas por voz do navegador.", data.voice?.browserSpeechSynthesis === "browser_dependent" ? "browser" : data.voice?.browserSpeechSynthesis],
          ["Voz em tempo real", "Conversa contínua com áudio bidirecional.", data.voice?.realtimeConversation],
          ["Memória persistente", "Armazenamento Durable Object no servidor.", data.memory?.durableObject],
          ["Histórico de conversas", "Recuperação de conversas recentes.", data.memory?.conversationHistory],
          ["Arquivo integral", "Arquivo completo e pesquisável de todas as conversas.", data.memory?.fullConversationArchive],
        ]],
        ["Tarefas e autonomia", [
          ["Fila persistente", "Registra tarefas para execução pelo Worker.", data.operations?.persistentJobQueue],
          ["Executor de tarefas", "Executa tarefas de texto com Workers AI.", data.operations?.taskExecutor],
          ["Registro durável de tarefas", "Mantém estado e resultados das tarefas.", data.operations?.durableTaskLedger],
          ["Armazenamento de checkpoints", "Binding de armazenamento disponível; retomada automática ainda separada.", data.operations?.checkpointStorage],
          ["Retomada por checkpoint", "Reutiliza resultado persistido após interrupção; pipelines multimodais ainda precisam de checkpoints próprios.", data.operations?.checkpointRecovery],
          ["Compute Manager", "Despacho automático para imagem e health checks de executores ComfyUI.", data.operations?.computeManager === "planning_only" ? "planning" : data.operations?.computeManager],
          ["Fallback FLUX / ComfyUI", "Fallback de inferência gerenciada para imagem quando o ComfyUI falha.", data.operations?.managedInferenceFallback],
          ["Failover entre GPUs", "Requer dois endpoints ComfyUI independentes e saudáveis.", data.operations?.executorFailover],
          ["PR autônomo", "Criação de branch/PR; requer permissão e validação do fluxo.", data.operations?.autonomousPullRequest === "not_verified" ? "unknown" : data.operations?.autonomousPullRequest],
          ["Publicação em produção", "Bloqueada por desenho; exige revisão humana.", data.operations?.productionDeployment],
        ]],
      ];
      const table = document.createElement("table");
      table.className = "capability-table";
      const thead = document.createElement("thead");
      const header = document.createElement("tr");
      for (const label of ["Função", "O que faz", "Situação"]) {
        const th = document.createElement("th"); th.scope = "col"; th.textContent = label; header.append(th);
      }
      thead.append(header); table.append(thead);
      const tbody = document.createElement("tbody");
      let counts = { ready: 0, limited: 0, missing: 0, unknown: 0 };
      for (const [groupName, entries] of groups) {
        const groupRow = document.createElement("tr");
        groupRow.className = "capability-section-row";
        const groupCell = document.createElement("th");
        groupCell.colSpan = 3; groupCell.scope = "colgroup"; groupCell.textContent = groupName;
        groupRow.append(groupCell); tbody.append(groupRow);
        for (const [name, description, value] of entries) {
          const row = document.createElement("tr");
          const nameCell = document.createElement("th"); nameCell.scope = "row"; nameCell.textContent = name;
          const descCell = document.createElement("td"); descCell.textContent = description;
          const stateCell = document.createElement("td");
          const state = document.createElement("span"); state.className = "capability-state";
          if (value === true) {
            state.textContent = "Configuração detectada"; state.dataset.state = "ready"; counts.ready++;
          } else if (value === "browser") {
            state.textContent = "Depende do navegador"; state.dataset.state = "limited"; counts.limited++;
          } else if (value === "permission" || value === "planning") {
            state.textContent = value === "planning" ? "Planejamento apenas" : "Permissão pendente";
            state.dataset.state = "limited"; counts.limited++;
          } else if (value === false) {
            state.textContent = "Ainda não conectado"; state.dataset.state = "missing"; counts.missing++;
          } else {
            state.textContent = "Não verificado"; state.dataset.state = "unknown"; counts.unknown++;
          }
          stateCell.append(state); row.append(nameCell, descCell, stateCell); tbody.append(row);
        }
      }
      table.append(tbody);
      grid.replaceChildren(table);
      status.textContent = "Atualizado em " + new Date(data.generatedAt).toLocaleString("pt-BR") +
        " · " + counts.ready + " configurações detectadas · " + counts.limited + " dependentes/parciais · " +
        counts.missing + " ainda não conectadas · " + counts.unknown + " não verificadas.";
    } catch (error) {
      status.textContent = error.message || "Falha ao verificar as integrações.";
    }
  }


  async function loadNashArsenal() {
    const status = byId("arsenal-status");
    const grid = byId("arsenal-grid");
    const count = byId("arsenal-count");
    if (!status || !grid) return;
    status.textContent = "Consultando o estado real das 33 capacidades...";
    try {
      const response = await fetch("/api/arsenal", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar o arsenal.");
      const labels = {
        available: "Disponível",
        configured_unverified: "Configurado · testar",
        browser_dependent: "Depende do aparelho",
        manual_session_only: "Sessão manual",
        partial: "Parcial",
        blocked: "Bloqueado",
        not_implemented: "Não implementada",
      };
      const colors = {
        available: "ready",
        configured_unverified: "unknown",
        browser_dependent: "limited",
        manual_session_only: "limited",
        partial: "limited",
        blocked: "missing",
        not_implemented: "missing",
      };
      const fragment = document.createDocumentFragment();
      for (const item of data.capabilities || []) {
        const card = document.createElement("article");
        card.className = "capability-card";
        const heading = document.createElement("div");
        heading.className = "capability-card-heading";
        const name = document.createElement("strong");
        name.textContent = item.number + " · " + item.name;
        const state = document.createElement("span");
        state.className = "capability-state";
        state.dataset.state = colors[item.status] || "unknown";
        state.textContent = labels[item.status] || "Não verificado";
        heading.append(name, state);
        const description = document.createElement("p");
        description.textContent = item.description;
        const executor = document.createElement("p");
        executor.className = "evolver-description";
        executor.textContent = "Executor: " + item.executor + " · " + item.id;
        const reason = document.createElement("p");
        reason.className = "evolver-description";
        reason.textContent = item.reason;
        card.append(heading, description, executor, reason);
        fragment.append(card);
      }
      grid.replaceChildren(fragment);
      const counts = data.counts || {};
      if (count) count.textContent = data.total + " habilidades";
      status.textContent =
        (counts.available || 0) + " disponíveis · " +
        (counts.configured_unverified || 0) + " configuradas para teste · " +
        (counts.partial || 0) + " parciais · " +
        (counts.blocked || 0) + " bloqueadas · " +
        (counts.not_implemented || 0) + " ainda não implementadas. " +
        "A lista não confunde uma chave cadastrada com uma integração testada.";
    } catch (error) {
      status.textContent = error.message || "Falha ao consultar o arsenal.";
    }
  }

  async function loadToolRegistry() {
    const status = byId("tool-registry-status");
    const grid = byId("tool-registry-grid");
    const count = byId("tool-registry-count");
    if (!status || !grid) return;
    status.textContent = "Consultando o registro autenticado de ferramentas...";
    try {
      const response = await fetch("/api/tools", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar as ferramentas.");
      const table = document.createElement("table");
      table.className = "capability-table";
      const head = document.createElement("thead");
      const headRow = document.createElement("tr");
      for (const label of ["Ferramenta", "Executor / rota", "Disponibilidade", "Despacho central"]) {
        const th = document.createElement("th"); th.textContent = label; headRow.append(th);
      }
      head.append(headRow); table.append(head);
      const body = document.createElement("tbody");
      const labels = {
        available: "Disponível pela rota",
        configured_unverified: "Configurada · não verificada",
        blocked: "Bloqueada / sem dependência",
      };
      for (const tool of data.tools || []) {
        const row = document.createElement("tr");
        const name = document.createElement("td"); name.textContent = tool.name + " · " + tool.id;
        const route = document.createElement("td"); route.textContent = tool.executor + " · " + tool.method + " " + tool.endpoint;
        const stateCell = document.createElement("td");
        const state = document.createElement("span"); state.className = "capability-state";
        state.dataset.state = tool.availability === "available" ? "ready" : tool.availability === "blocked" ? "missing" : "unknown";
        state.textContent = labels[tool.availability] || "Não verificada";
        stateCell.append(state);
        const dispatch = document.createElement("td");
        dispatch.textContent = tool.dispatch === "connected" ? "Conectado · contrato v" + tool.contractVersion : "Ainda não conectado";
        row.append(name, route, stateCell, dispatch); body.append(row);
      }
      table.append(body); grid.replaceChildren(table);
      const counts = data.counts || {};
      if (count) count.textContent = (counts.total || 0) + " ferramentas";
      status.textContent = (counts.available || 0) + " disponíveis pela rota · " +
        (counts.configuredUnverified || 0) + " configuradas sem validação · " +
        (counts.blocked || 0) + " bloqueadas. A coluna de despacho mostra quais já usam o executor central.";
    } catch (error) {
      status.textContent = error.message || "Falha ao consultar o registro.";
    }
  }

  async function loadToolRuns() {
    const status = byId("tool-runs-status");
    const list = byId("tool-runs-list");
    if (!status || !list) return;
    status.textContent = "Consultando histórico persistente...";
    try {
      const response = await fetch("/api/tools/runs", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar o histórico.");
      list.replaceChildren();
      const runs = Array.isArray(data.runs) ? data.runs.slice().reverse() : [];
      status.textContent = runs.length + " execução(ões) registradas · versão " + (data.version || 0) + ".";
      for (const run of runs.slice(0, 10)) {
        const item = document.createElement("article");
        item.className = "capability-card";
        const heading = document.createElement("h4");
        heading.textContent = run.toolId + " · " + (run.status === "running" ? "checkpoint pendente / resultado incerto" : run.status);
        const time = document.createElement("p");
        time.textContent = run.timestamps?.completedAt || run.timestamps?.startedAt || "Horário indisponível";
        const detail = document.createElement("p");
        detail.textContent = run.status === "running" ? "A execução foi iniciada, mas não há confirmação de término. O NASH não a repetirá automaticamente para evitar duplicar operações." : run.error?.message || (run.output ? JSON.stringify(run.output).slice(0, 500) : "Sem saída.");
        item.append(heading, time, detail); list.append(item);
      }
    } catch (error) {
      status.textContent = error.message || "Falha ao consultar o histórico.";
    }
  }

  async function executeRegisteredTool() {
    const toolId = byId("tool-execute-select")?.value;
    const command = byId("tool-execute-command")?.value || "";
    const uploadFile = byId("tool-execute-file")?.files?.[0] || null;
    const confirmed = byId("tool-execute-confirm")?.checked === true;
    const status = byId("tool-execute-status");
    const output = byId("tool-execute-result");
    const button = byId("tool-execute-button");
    if (!toolId || !status || !output || !button) return;
    const needsText = ["core.plan","image.generate","comfyui.generate","comfyui.status","audio.transcribe","audio.synthesize","video.submit","video.status","video.retrieve","library.read","library.delete","google.gmail.search","google.drive.search","network.fetch","mission.run"].includes(toolId);
    if (needsText && !command.trim()) { status.textContent = "Preencha os dados necessários para esta ferramenta."; return; }
    if (["comfyui.generate","audio.transcribe","audio.synthesize","video.submit","library.delete"].includes(toolId) && !confirmed) { status.textContent = "Confirme a operação antes de continuar."; return; }
    let input = {};
    if (toolId === "library.upload" && !uploadFile) { status.textContent = "Selecione um arquivo para armazenar na biblioteca."; return; }
    try {
      if (toolId === "core.plan") input = { command: command.trim() };
      else if (toolId === "network.fetch") input = { url: command.trim() };
      else if (toolId === "image.generate") input = { prompt: command.trim(), engine: "auto" };
      else if (toolId === "comfyui.generate") input = { prompt: command.trim(), confirmed: true };
      else if (toolId === "comfyui.status" || toolId === "video.status") input = { promptId: command.trim() };
      else if (toolId === "audio.transcribe") input = { assetId: command.trim(), confirmed: true };
      else if (toolId === "audio.synthesize") input = { text: command.trim(), voice: "alloy", confirmed: true };
      else if (toolId === "library.read") input = { assetId: command.trim() };
      else if (toolId === "library.delete") input = { assetId: command.trim(), confirmed: true };
      else if (toolId === "google.gmail.search" || toolId === "google.drive.search") input = { query: command.trim() };
      else if (toolId === "video.submit") input = { workflow: JSON.parse(command), confirmed: true };
      else if (toolId === "video.retrieve" || toolId === "mission.run") input = JSON.parse(command);
    } catch { status.textContent = "JSON inválido. Confira a estrutura do workflow, da saída ou da missão."; return; }
    button.disabled = true;
    status.textContent = "Executando pelo despachante central...";
    output.replaceChildren();
    try {
      let body;
      const headers = {};
      if (toolId === "library.upload") {
        body = new FormData();
        body.append("file", uploadFile);
        body.append("name", uploadFile.name);
        body.append("mimeType", uploadFile.type);
        body.append("toolId", toolId);
      } else {
        headers["content-type"] = "application/json";
        body = JSON.stringify({ toolId, input });
      }
      let response = await fetch("/api/tools/execute", { method: "POST", credentials: "same-origin", headers, body });
      let result = await response.json();
      if (toolId === "image.generate" && result.error?.code === "PAID_INFERENCE_CONSENT_REQUIRED") {
        const approved = window.confirm(
          "ComfyUI será tentado primeiro. Se não aceitar o workflow, o fallback FLUX/Workers AI pode gerar cobrança conforme o plano e a cota. Autorizar FLUX somente para esta imagem?"
        );
        if (!approved) {
          status.textContent = "Geração cancelada. Nenhuma inferência paga foi chamada.";
          await loadToolRuns();
          return;
        }
        input = { ...input, approvePaidInference: true };
        response = await fetch("/api/tools/execute", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ toolId, input }),
        });
        result = await response.json();
      }
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      const printable = { ...result, output: result.output && typeof result.output === "object" ? { ...result.output } : result.output };
      if (printable.output && typeof printable.output === "object" && typeof printable.output.dataUri === "string") {
        const uri = printable.output.dataUri;
        if (uri.startsWith("data:audio/")) { const audio = document.createElement("audio"); audio.controls = true; audio.preload = "none"; audio.src = uri; output.append(audio); }
        else if (uri.startsWith("data:image/")) { const image = document.createElement("img"); image.src = uri; image.alt = "Mídia gerada pelo NASH"; image.loading = "lazy"; image.className = "tool-generated-image"; output.append(image); }
        delete printable.output.dataUri; printable.output.artifactDeliveredInResponse = true;
      }
      if (printable.output && typeof printable.output === "object" && typeof printable.output.downloadPath === "string") { const link = document.createElement("a"); link.href = printable.output.downloadPath; link.textContent = "Abrir / recuperar arquivo"; link.target = "_blank"; link.rel = "noopener"; output.append(link); }
      if (printable.output && typeof printable.output === "object" && typeof printable.output.clientSecret === "string") { delete printable.output.clientSecret; printable.output.sessionCredential = "emitida para uso imediato; não exibida nem armazenada no histórico"; }
      const details = document.createElement("pre"); details.textContent = JSON.stringify(printable, null, 2); output.append(details);
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : result.error?.message || "A execução não foi concluída.");
      status.textContent = result.status === "completed" ? "Execução concluída. O histórico registra o resultado e metadados." : "Execução não concluída: " + (result.error?.message || result.status);
      await loadToolRuns();
    } catch (error) { status.textContent = error.message || "Falha ao executar ferramenta."; }
    finally { button.disabled = false; }
  }

  const toolExecuteButton = byId("tool-execute-button");
  if (toolExecuteButton) toolExecuteButton.addEventListener("click", executeRegisteredTool);
  const toolRunsRefresh = byId("tool-runs-refresh");
  if (toolRunsRefresh) toolRunsRefresh.addEventListener("click", loadToolRuns);

  const refreshCapabilities = byId("capability-refresh");
  if (refreshCapabilities) refreshCapabilities.addEventListener("click", loadCapabilities);

  async function loadKaggleConnection() {
    const status = byId("kaggle-connect-status");
    const state = byId("kaggle-connect-state");
    if (!status || !state) return;
    try {
      const response = await fetch("/api/kaggle/connect", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar a conexão Kaggle.");
      state.textContent = data.configured ? "TOKEN SALVO" : "NÃO CONECTADO";
      if (data.kernelSlug && byId("kaggle-kernel-slug")) byId("kaggle-kernel-slug").value = data.kernelSlug;
      status.textContent = data.configured
        ? "Token salvo e criptografado. A autorização será validada no primeiro envio real ao Kaggle."
        : "Gere o token API no Kaggle e conecte-o aqui uma única vez.";
    } catch (error) {
      status.textContent = error.message || "Falha ao consultar a conexão Kaggle.";
    }
  }

  const kaggleConnectButton = byId("kaggle-connect-button");
  if (kaggleConnectButton) kaggleConnectButton.addEventListener("click", async () => {
    const tokenInput = byId("kaggle-api-token");
    const slugInput = byId("kaggle-kernel-slug");
    const status = byId("kaggle-connect-status");
    const apiToken = tokenInput?.value.trim() || "";
    const kernelSlug = slugInput?.value.trim().toLowerCase() || "";
    if (!apiToken || !kernelSlug) {
      if (status) status.textContent = "Informe o token API e o identificador usuario/nash-comfyui-runner.";
      return;
    }
    kaggleConnectButton.disabled = true;
    if (status) status.textContent = "Criptografando e salvando a autorização Kaggle no armazenamento privado…";
    try {
      const response = await fetch("/api/kaggle/connect", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiToken, kernelSlug }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível conectar o Kaggle.");
      tokenInput.value = "";
      if (status) status.textContent = "Token criptografado e salvo. A autorização ainda será validada no primeiro envio ao Kaggle.";
      await loadKaggleConnection();
      await loadCapabilities();
      await loadTasks();
    } catch (error) {
      if (status) status.textContent = error.message || "Falha ao conectar o Kaggle.";
    } finally {
      kaggleConnectButton.disabled = false;
    }
  });

  const kaggleDisconnectButton = byId("kaggle-disconnect-button");
  if (kaggleDisconnectButton) kaggleDisconnectButton.addEventListener("click", async () => {
    const status = byId("kaggle-connect-status");
    kaggleDisconnectButton.disabled = true;
    try {
      const response = await fetch("/api/kaggle/connect", { method: "DELETE", credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível desconectar o Kaggle.");
      if (byId("kaggle-api-token")) byId("kaggle-api-token").value = "";
      if (status) status.textContent = "Conta Kaggle desconectada do NASH.";
      await loadKaggleConnection();
      await loadCapabilities();
      await loadTasks();
    } catch (error) {
      if (status) status.textContent = error.message || "Falha ao desconectar o Kaggle.";
    } finally {
      kaggleDisconnectButton.disabled = false;
    }
  });
  void loadKaggleConnection();

  async function loadStudyJournal() {
    const status = byId("study-journal-status");
    const entriesNode = byId("study-journal-entries");
    if (!status || !entriesNode) return;
    status.textContent = "Carregando os estudos registrados...";
    try {
      const response = await fetch("/api/study/journal", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar o diário.");
      const entries = Array.isArray(data.entries) ? data.entries.slice().reverse() : [];
      entriesNode.replaceChildren();
      if (!entries.length) {
        status.textContent = "Nenhum estudo registrado ainda. Use “Estudar minha própria arquitetura” para iniciar o diário.";
        return;
      }
      status.textContent = entries.length + " estudo(s) salvo(s) · versão " + data.version + ". Os mais recentes aparecem primeiro.";
      for (const entry of entries.slice(0, 5)) {
        const article = document.createElement("article");
        article.className = "study-entry";
        const heading = document.createElement("h4");
        heading.textContent = typeof entry.title === "string" ? entry.title : "Estudo sem título";
        const date = document.createElement("time");
        date.className = "study-entry-date";
        if (typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt))) {
          date.dateTime = entry.createdAt;
          date.textContent = new Date(entry.createdAt).toLocaleString("pt-BR");
        } else {
          date.textContent = "Data não informada";
        }
        const body = document.createElement("pre");
        body.className = "study-entry-content";
        body.textContent = typeof entry.content === "string" ? entry.content : "";
        article.append(heading, date, body);
        entriesNode.append(article);
      }
    } catch (error) {
      status.textContent = error.message || "Falha ao carregar o diário.";
    }
  }

  const refreshStudyJournal = byId("study-journal-refresh");
  if (refreshStudyJournal) refreshStudyJournal.addEventListener("click", loadStudyJournal);

  const advancedTools = byId("advanced-tools");
  let advancedLoaded = false;
  if (advancedTools) advancedTools.addEventListener("toggle", () => {
    if (!advancedTools.open || advancedLoaded) return;
    advancedLoaded = true;
    loadMemory();
    loadStudyJournal();
    loadCapabilities();
    loadNashArsenal();
    loadToolRegistry();
    loadToolRuns();
    loadTasks();
  });

  const textSizeToggle = byId("text-size-toggle");
  if (textSizeToggle) textSizeToggle.addEventListener("click", () => {
    const enlarged = document.body.classList.toggle("large-text");
    textSizeToggle.setAttribute("aria-pressed", String(enlarged));
    textSizeToggle.setAttribute("aria-label", enlarged ? "Diminuir tamanho das letras" : "Aumentar tamanho das letras");
    textSizeToggle.textContent = enlarged ? "A−" : "A+";
  });

  document.querySelectorAll("[data-chat-prompt]").forEach(button => {
    button.addEventListener("click", () => {
      input.value = button.dataset.chatPrompt || "";
      input.focus();
    });
  });

  function showApp() {
    loginPanel.hidden = true; appContent.hidden = false; loginError.textContent = ""; input.focus();
    chatSessions = readChatSessions();
    renderChatSessions();
    chatRestorePromise = loadSyncedChats();
    void loadConversationHistory();
    loadAssetLibrary();
    loadGoogleStatus();
    void loadNotifications();
    if (!window.nashNotificationPoll) window.nashNotificationPoll = window.setInterval(() => {
      if (!appContent.hidden) void loadNotifications();
    }, 45000);
  }
  function addMessage(content, role, toolExecutions = [], author) {
    const node = document.createElement("div");
    // NASH DUO: cada bolha identifica seu autor. "assistant" sem autor usa a
    // persona principal do modo atual (NASH por padrão; FashionBat no modo só ela).
    const persona = role === "user" ? null : (author || (window.NashDuo ? window.NashDuo.primaryForMode(window.NashDuo.getMode()) : "nash"));
    node.className = "message " + (role === "user" ? "user-message" : persona === "fashionbat" ? "fashionbat-message" : "nash-message");
    if (persona) {
      node.dataset.author = persona;
      const label = document.createElement("span");
      label.className = "message-author";
      label.textContent = window.NashDuo ? window.NashDuo.PERSONAS[persona].name : (persona === "fashionbat" ? "FashionBat" : "NASH");
      node.append(label);
    }
    node.append(document.createTextNode(content));
    if (role !== "user" && Array.isArray(toolExecutions) && toolExecutions.length) {
      const panel = document.createElement("div");
      panel.className = "tool-execution-list";
      panel.setAttribute("aria-label", "Ferramentas executadas pelo NASH");
      for (const step of toolExecutions.slice(0, 6)) {
        const item = document.createElement("div");
        item.className = "tool-execution-item";
        const name = document.createElement("strong");
        name.textContent = String(step.toolId || "ferramenta");
        const state = document.createElement("span");
        state.className = "tool-execution-state";
        state.textContent = step.status === "completed" ? "Concluída" : step.status === "failed" ? "Falhou" : "Bloqueada";
        item.append(name, state);
        const details = [];
        if (step.output?.queued) details.push("enfileirada em segundo plano");
        if (step.output?.job?.status) details.push("fila: " + step.output.job.status);
        if (step.output?.job?.id) details.push("ID " + step.output.job.id);
        if (Number.isInteger(step.checkpointCount) && step.checkpointCount > 0) details.push(step.checkpointCount + " checkpoints");
        if (Number.isInteger(step.output?.resumedFromStep)) details.push("retomada da etapa " + (step.output.resumedFromStep + 1));
        if (details.length) {
          const detail = document.createElement("small");
          detail.textContent = details.join(" · ");
          item.append(detail);
        }
        panel.append(item);
      }
      node.append(panel);
    }
    messages.appendChild(node); messages.scrollTop = messages.scrollHeight;
    return node;
  }
  function addCommandImage(dataUri) {
    if (typeof dataUri !== "string" || !dataUri.startsWith("data:image/")) return;
    const media = document.createElement("div"); media.className = "generated-media";
    const image = document.createElement("img"); image.src = dataUri; image.alt = "Imagem gerada pelo NASH";
    image.loading = "lazy"; image.className = "nash-generated-image";
    const download = document.createElement("a"); download.href = dataUri;
    download.download = "nash-image.jpg"; download.textContent = "Salvar imagem";
    download.className = "generated-download";
    media.append(image, download); messages.appendChild(media); messages.scrollTop = messages.scrollHeight;
  }
  function addComfyOutput(file) {
    if (!file || typeof file.filename !== "string") return;
    const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || "", type: file.type || "output" });
    const url = "/api/comfyui/output?" + query.toString();
    const media = document.createElement("div"); media.className = "generated-media";
    const mediaKind = ["video", "audio"].includes(file.mediaKind) ? file.mediaKind : "image";
    const element = document.createElement(mediaKind === "video" ? "video" : mediaKind === "audio" ? "audio" : "img");
    if (mediaKind === "video" || mediaKind === "audio") { element.controls = true; if (mediaKind === "video") element.playsInline = true; }
    else { element.alt = "Resultado gerado pelo ComfyUI"; element.loading = "lazy"; }
    element.src = url;
    element.className = mediaKind === "video" ? "nash-generated-video" : mediaKind === "audio" ? "nash-generated-audio" : "nash-generated-image";
    const link = document.createElement("a"); link.href = url; link.download = file.filename;
    link.textContent = "Abrir / salvar resultado"; link.className = "generated-download";
    media.append(element, link); messages.appendChild(media); messages.scrollTop = messages.scrollHeight;
  }
  async function monitorComfyJob(promptId) {
    if (typeof promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(promptId)) return;
    if (notice) notice.textContent = "ComfyUI recebeu o workflow. Acompanhando sem bloquear novos comandos…";
    // Wan 2.1 pode levar muitos minutos em GPU compartilhada; acompanhe por até 30 min.
    for (let attempt = 0; attempt < 225; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 8000));
      try {
        const response = await fetch("/api/comfyui/jobs/" + encodeURIComponent(promptId), {
          credentials: "same-origin", signal: AbortSignal.timeout(10000),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Consulta ComfyUI indisponível.");
        if (data.state === "failed") {
          if (notice) notice.textContent = "COMFYUI · workflow falhou. Verifique os modelos e o log do executor.";
          addMessage("O ComfyUI informou falha na execução. ID: " + promptId, "assistant");
          return;
        }
        if (data.state === "completed") {
          (data.outputs || []).forEach(addComfyOutput);
          if (notice) notice.textContent = data.outputs?.length
            ? "COMFYUI · RESULTADO ENTREGUE · " + data.outputs.length + " arquivo(s)"
            : "COMFYUI · CONCLUÍDO, SEM ARQUIVOS DE SAÍDA.";
          return;
        }
        if (notice && attempt % 15 === 14) {
          notice.textContent = "COMFYUI · ainda processando · " + Math.round((attempt + 1) * 8 / 60) + " min";
        }
      } catch {
        if (notice) notice.textContent = "COMFYUI · execução mantida no servidor; consulta temporariamente indisponível.";
      }
    }
    addMessage("O workflow continua podendo executar. O acompanhamento automático chegou a 30 minutos. ID para consulta: " + promptId, "assistant");
    if (notice) notice.textContent = "COMFYUI · tempo de acompanhamento esgotado · ID " + promptId;
  }

  let conversationVersion = 0;
  async function loadConversationHistory() {
    const status = byId("conversation-history-status");
    if (!status) return;
    status.textContent = "Recuperando o histórico integral...";
    await chatRestorePromise;
    try {
      const pages = [];
      let cursor = 0, data = null;
      do {
        const response = await fetch("/api/conversations?limit=100&after=" + cursor, { credentials: "same-origin" });
        data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível recuperar o histórico.");
        conversationVersion = data.version;
        pages.push(Array.isArray(data.messages) ? data.messages : []);
        cursor = Number.isSafeInteger(data.nextCursor) ? data.nextCursor : null;
      } while (cursor !== null);
      const saved = pages.flat();
      if (chatSessions.length) { openChatSession(activeChatId); status.textContent = "Conversas locais recuperadas · " + chatSessions.length + " chat(s)."; return; }
      if (saved.length) {
        messages.replaceChildren();
        history.length = 0;
        for (const item of saved) {
          if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") continue;
          history.push({ role: item.role, content: item.content });
          addMessage(item.content, item.role, undefined, item.author);
        }
        saveActiveChat();
      }
      status.textContent = saved.length
        ? saved.length + " mensagens recuperadas do histórico integral."
        : "Nenhuma mensagem anterior foi arquivada ainda.";
    } catch (error) {
      status.textContent = error.message || "Histórico indisponível nesta sessão.";
    }
  }
  const historyLoadButton = byId("conversation-history-load");
  if (historyLoadButton) historyLoadButton.addEventListener("click", loadConversationHistory);

  function injectVideoPrompt(value, prompt) {
    if (typeof value === "string") return value.replaceAll("{{NASH_PROMPT}}", prompt);
    if (Array.isArray(value)) return value.map(item => injectVideoPrompt(item, prompt));
    if (value && typeof value === "object") {
      const result = {};
      for (const [key, item] of Object.entries(value)) result[key] = injectVideoPrompt(item, prompt);
      return result;
    }
    return value;
  }
  // --- Estúdio unificado: botão "Gerar vídeo" usa o prompt compartilhado ---
  // O vídeo só existe com workflow API importado; sem ele, o botão fica
  // desabilitado e a nota explica o motivo real (nunca finge disponível).
  const videoGenerateButton = byId("video-generate");
  const videoWorkflowFile = byId("video-workflow-file");
  const videoAvailability = byId("video-availability");
  const updateVideoAvailability = () => {
    const hasWorkflow = Boolean(videoWorkflowFile?.files?.length);
    if (videoGenerateButton) videoGenerateButton.disabled = !hasWorkflow;
    if (videoAvailability) videoAvailability.textContent = hasWorkflow
      ? "Workflow carregado: " + (videoWorkflowFile.files[0]?.name || "") + " — pronto para gerar vídeo."
      : "Para gerar vídeo, importe um workflow API (.json) em Mais opções.";
  };
  if (videoWorkflowFile) videoWorkflowFile.addEventListener("change", updateVideoAvailability);
  updateVideoAvailability();
  if (videoGenerateButton) videoGenerateButton.addEventListener("click", () => {
    const prompt = byId("image-prompt")?.value.trim() || "";
    const imageStatus = byId("image-status");
    const note = text => {
      if (videoAvailability) videoAvailability.textContent = text;
      if (imageStatus) imageStatus.textContent = text;
    };
    const openMore = () => {
      const more = byId("image-form")?.querySelector(".image-more");
      if (more) more.open = true;
    };
    if (!prompt) { note("Escreva o pedido antes de gerar o vídeo."); byId("image-prompt")?.focus(); return; }
    if (!videoWorkflowFile?.files?.length) { note("Para gerar vídeo, importe um workflow API (.json) em Mais opções."); openMore(); return; }
    if (!byId("video-approve")?.checked) { note("Para gerar vídeo, autorize a execução em Mais opções."); openMore(); return; }
    byId("video-prompt").value = prompt;
    nashRequestSubmit(byId("video-workflow-form"));
  });

  // Espelha o status do vídeo no status do Estúdio unificado (o painel em
  // primeiro plano mostra o andamento do vídeo sem abrir o Avançado).
  const videoStatusNode = byId("video-status");
  const unifiedStatusNode = byId("image-status");
  if (videoStatusNode && unifiedStatusNode) {
    new MutationObserver(() => { unifiedStatusNode.textContent = videoStatusNode.textContent; }).observe(videoStatusNode, { childList: true, characterData: true, subtree: true });
  }

  const videoWorkflowForm = byId("video-workflow-form");
  if (videoWorkflowForm) videoWorkflowForm.addEventListener("submit", async event => {
    event.preventDefault();
    const file = byId("video-workflow-file")?.files?.[0];
    const prompt = byId("video-prompt")?.value?.trim() || "";
    const status = byId("video-status"), resultPanel = byId("video-result"), button = byId("video-run");
    if (!file || !prompt || !byId("video-approve")?.checked) return;
    if (file.size > 48000) { status.textContent = "Workflow acima do limite de 48 KB."; return; }
    button.disabled = true;
    if (videoGenerateButton) videoGenerateButton.disabled = true;
    resultPanel.replaceChildren();
    status.textContent = "Validando workflow e enviando ao ComfyUI...";
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("O arquivo não contém um workflow API válido.");
      const workflow = injectVideoPrompt(parsed, prompt);
      const submitted = await fetch("/api/comfyui/jobs", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workflow, approveExecution: true }),
      });
      let job = await submitted.json();
      if (submitted.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!submitted.ok) throw new Error(job.error || "Não foi possível enviar o workflow.");
      if (job.state === "stale") throw new Error("A sessão Kaggle perdeu o heartbeat. O executor precisa ser reiniciado.");
      if (job.state === "starting" || job.state === "ready") {
        status.textContent = "Preparando GPU gratuita do Kaggle para o workflow…";
        let runnerReady = false;
        for (let attempt = 0; attempt < 180; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, 10000));
          const runnerResponse = await fetch("/api/kaggle/runner/status", { credentials: "same-origin" });
          const runnerStatus = await runnerResponse.json();
          if (runnerResponse.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
          if (!runnerResponse.ok) throw new Error(runnerStatus.error || "Não foi possível acompanhar o executor Kaggle.");
          const authBlocked = kaggleAuthBlockedReason(runnerStatus);
          if (authBlocked) throw new Error(authBlocked + " O vídeo precisa do ComfyUI; reconecte o token Kaggle e tente novamente.");
          if (runnerStatus.runner?.state === "ready") { runnerReady = true; break; }
          if (!runnerStatus.starting && runnerStatus.runner?.state === "offline") {
            throw new Error("A sessão gratuita do Kaggle não iniciou. Verifique a autorização ou a disponibilidade da GPU.");
          }
          if (attempt % 6 === 5) status.textContent = "Preparando ComfyUI no Kaggle… " + Math.round((attempt + 1) * 10 / 60) + " min";
        }
        if (!runnerReady) throw new Error("O Kaggle ainda não disponibilizou a sessão ComfyUI após 30 minutos.");
        const retry = await fetch("/api/comfyui/jobs", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ workflow, approveExecution: true }),
        });
        job = await retry.json();
        if (retry.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!retry.ok) throw new Error(job.error || "Não foi possível enviar o workflow ao ComfyUI.");
        if (job.state === "starting") throw new Error("O executor voltou ao estado de inicialização. Tente novamente em instantes.");
      }
      if (typeof job.promptId !== "string") throw new Error("O ComfyUI não retornou o identificador da execução.");
      status.textContent = "Workflow enviado. Aguardando geração... ID: " + job.promptId;
      let completed = null;
      for (let attempt = 0; attempt < 240; attempt += 1) {
        const waitMs = Math.min(2000 + attempt * 120, 8000);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        const poll = await fetch("/api/comfyui/jobs/" + encodeURIComponent(job.promptId), { credentials: "same-origin" });
        const state = await poll.json();
        if (!poll.ok) throw new Error(state.error || "Falha ao consultar o workflow.");
        if (state.state === "failed") throw new Error(state.error || "O ComfyUI informou falha na geração.");
        if (state.state === "completed") {
          if (!Array.isArray(state.outputs) || state.outputs.length === 0) {
            throw new Error("O ComfyUI concluiu o workflow, mas não retornou arquivos de mídia. Confira os nós de saída e o histórico do job.");
          }
          completed = state;
          break;
        }
        status.textContent = "ComfyUI processando... tentativa " + (attempt + 1) + "/240.";
      }
      if (!completed) throw new Error("A geração não terminou dentro de 30 minutos. O job pode continuar no ComfyUI; consulte o ID do job antes de iniciar outra geração.");
      let rendered = 0;
      for (const output of completed.outputs) {
        const params = new URLSearchParams({ filename: output.filename, subfolder: output.subfolder || "", type: output.type || "output" });
        const mediaUrl = "/api/comfyui/output?" + params.toString();
        const mediaResponse = await fetch(mediaUrl, { credentials: "same-origin" });
        if (!mediaResponse.ok) continue;
        const blob = await mediaResponse.blob();
        const objectUrl = URL.createObjectURL(blob);
        const wrapper = document.createElement("div");
        wrapper.className = "task-item";
        let media;
        if (output.mediaKind === "video" || blob.type.startsWith("video/")) {
          media = document.createElement("video");
          media.controls = true;
          media.playsInline = true;
        } else if (output.mediaKind === "audio" || blob.type.startsWith("audio/")) {
          media = document.createElement("audio");
          media.controls = true;
        } else {
          media = document.createElement("img");
          media.alt = "Resultado gerado pelo workflow NASH";
          media.loading = "lazy";
        }
        media.src = objectUrl;
        media.style.maxWidth = "100%";
        media.style.borderRadius = "12px";
        const download = document.createElement("a");
        download.href = objectUrl;
        download.download = output.filename;
        download.textContent = "Baixar " + output.filename;
        wrapper.append(media, download);
        const saveableTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm", "audio/mpeg", "audio/mp4", "audio/wav", "audio/webm"]);
        if (saveableTypes.has(blob.type) && blob.size <= 25 * 1024 * 1024) {
          const save = document.createElement("button");
          save.type = "button";
          save.className = "evolver-button";
          save.textContent = "Salvar na Biblioteca";
          save.addEventListener("click", async () => {
            save.disabled = true;
            save.textContent = "Salvando…";
            try {
              const stored = await fetch("/api/assets?name=" + encodeURIComponent(output.filename), {
                method: "POST", credentials: "same-origin",
                headers: { "content-type": blob.type },
                body: blob,
              });
              const result = await stored.json();
              if (!stored.ok) throw new Error(result.error || "Não foi possível salvar a mídia.");
              save.textContent = "Salvo na Biblioteca ✓";
              status.textContent = "Mídia salva na Biblioteca: " + result.name;
              await loadAssetLibrary();
            } catch (error) {
              save.disabled = false;
              save.textContent = "Tentar salvar novamente";
              status.textContent = error.message || "Falha ao salvar a mídia na Biblioteca.";
            }
          });
          wrapper.append(save);
        } else {
          const note = document.createElement("small");
          note.textContent = blob.size > 25 * 1024 * 1024
            ? "Arquivo acima do limite de 25 MB da Biblioteca; use Baixar."
            : "Formato não compatível com a Biblioteca; use Baixar.";
          wrapper.append(note);
        }
        resultPanel.append(wrapper);
        rendered += 1;
      }
      if (!rendered) throw new Error("O workflow terminou, mas não retornou mídias compatíveis para exibição.");
      status.textContent = "Concluído: " + rendered + " arquivo(s) recuperado(s).";
    } catch (error) {
      status.textContent = error.message || "Falha ao executar o workflow de vídeo.";
    } finally { button.disabled = false; updateVideoAvailability(); }
  });

  async function loadAssetLibrary(cursor = null, append = false) {
    const status = byId("asset-status"), list = byId("asset-list");
    if (!status || !list) return;
    status.textContent = "Verificando a biblioteca permanente...";
    try {
      const endpoint = cursor ? "/api/assets?cursor=" + encodeURIComponent(cursor) : "/api/assets";
      const response = await fetch(endpoint, { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Biblioteca indisponível.");
      if (!append) list.replaceChildren();
      for (const asset of data.assets || []) {
        const row = document.createElement("div");
        row.className = "task-item";
        const details = document.createElement("div");
        details.className = "task-item-content";
        const title = document.createElement("strong");
        title.textContent = asset.name + " · " + Math.ceil(asset.size / 1024) + " KB";
        const meta = document.createElement("small");
        meta.textContent = asset.mimeType;
        details.append(title, meta);
        const open = document.createElement("a");
        open.href = "/api/assets/" + encodeURIComponent(asset.id);
        open.target = "_blank";
        open.rel = "noopener";
        open.textContent = "Abrir";
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "evolver-button";
        remove.textContent = "Apagar";
        remove.addEventListener("click", async () => {
          if (!window.confirm("Apagar este arquivo permanentemente?")) return;
          const deleted = await fetch("/api/assets/" + encodeURIComponent(asset.id), {
            method: "DELETE", credentials: "same-origin",
          });
          const result = await deleted.json();
          if (!deleted.ok) { status.textContent = result.error || "Não foi possível apagar o arquivo."; return; }
          await loadAssetLibrary();
        });
        row.append(details, open, remove);
        list.append(row);
      }
      const more = byId("asset-more");
      if (more) { more.hidden = !data.truncated; more.dataset.cursor = data.cursor || ""; }
      status.textContent = list.children.length + " arquivo(s) carregados na biblioteca." +
        (data.truncated ? " Há mais arquivos disponíveis." : "");
    } catch (error) {
      status.textContent = error.message || "Biblioteca permanente indisponível.";
      list.replaceChildren();
    }
  }
  const assetRefresh = byId("asset-refresh");
  if (assetRefresh) assetRefresh.addEventListener("click", () => loadAssetLibrary());
  const assetMore = byId("asset-more");
  if (assetMore) assetMore.addEventListener("click", () => loadAssetLibrary(assetMore.dataset.cursor, true));
  const assetUploadForm = byId("asset-upload-form");
  if (assetUploadForm) assetUploadForm.addEventListener("submit", async event => {
    event.preventDefault();
    const file = byId("asset-file")?.files?.[0], button = byId("asset-upload"), status = byId("asset-status");
    if (!file) { status.textContent = "Escolha um arquivo antes de enviar."; return; }
    button.disabled = true;
    status.textContent = "Enviando arquivo para o armazenamento privado...";
    try {
      const response = await fetch("/api/assets?name=" + encodeURIComponent(file.name), {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": file.type || "application/octet-stream" }, body: file,
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Falha ao salvar arquivo.");
      byId("asset-file").value = "";
      status.textContent = "Arquivo salvo permanentemente: " + data.name;
      await loadAssetLibrary();
    } catch (error) {
      status.textContent = error.message || "Falha ao salvar arquivo.";
    } finally { button.disabled = false; }
  });

  const historyClearButton = byId("conversation-history-clear");
  if (historyClearButton) historyClearButton.addEventListener("click", async () => {
    const status = byId("conversation-history-status");
    historyClearButton.disabled = true;
    try {
      const response = await fetch("/api/conversations", {
        method: "DELETE", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: conversationVersion }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível apagar o histórico.");
      conversationVersion = data.version;
      history.length = 0;
      messages.replaceChildren();
      addMessage("Histórico apagado. Podemos começar uma nova conversa.", "assistant");
      status.textContent = "Histórico persistente apagado.";
    } catch (error) {
      status.textContent = error.message || "Falha ao apagar o histórico.";
    } finally {
      historyClearButton.disabled = false;
    }
  });

  function appendResearchSources(messageNode, sources) {
    if (!messageNode || !Array.isArray(sources) || !sources.length) return;
    const section = document.createElement("div");
    section.className = "message-sources";
    const label = document.createElement("strong");
    label.textContent = "Fontes do Google:";
    section.append(label);
    for (const source of sources.slice(0, 8)) {
      try {
        const url = new URL(source.url);
        if (url.protocol !== "https:" || typeof source.title !== "string") continue;
        const link = document.createElement("a");
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = source.title;
        section.append(link);
      } catch {}
    }
    if (section.querySelector("a")) messageNode.append(section);
  }
  async function checkSession() {
    try {
      const response = await fetch("/api/session", { credentials: "same-origin" });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.authenticated) { showApp(); return; }
      // Password sessions use the Worker HttpOnly cookie; Neon OTP sessions are
      // rehydrated by obtaining a fresh, verified owner JWT from the auth proxy.
      const neonToken = await window.nashAuth.getToken();
      if (neonToken) showApp(); else showLogin();
    } catch { showLogin("Não foi possível conectar ao servidor. Tente novamente."); }
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!loginPassword.reportValidity()) return;
    const button = loginForm.querySelector("button[type='submit']");
    button.disabled = true;
    loginError.textContent = "Validando sua senha e abrindo uma sessão segura...";
    try {
      const response = await fetch("/api/login", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ password: loginPassword.value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 503) throw new Error("O login por senha ainda não está configurado neste ambiente. Abra “Entrar com código por e-mail” ou configure os secrets de autenticação do Preview.");
        throw new Error(result.error || "Senha incorreta. Confira e tente novamente.");
      }
      loginPassword.value = "";
      showApp();
    } catch (error) {
      loginError.textContent = error.message || "Não foi possível validar a senha.";
      loginPassword.select();
    } finally {
      button.disabled = false;
    }
  });
  loginSendCode.addEventListener("click", async () => {
    if (!loginEmail.reportValidity()) return;
    loginSendCode.disabled = true;
    otpLoginError.textContent = "Solicitando código de acesso...";
    try {
      await window.nashAuth.sendCode(loginEmail.value.trim());
      otpLoginError.textContent = "Código enviado ao e-mail cadastrado. Confira também a caixa de spam.";
      loginCode.focus();
    } catch (error) {
      otpLoginError.textContent = error.message || "Não foi possível enviar o código.";
    } finally {
      loginSendCode.disabled = false;
    }
  });
  otpLoginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!loginEmail.reportValidity() || !loginCode.reportValidity()) return;
    const button = otpLoginForm.querySelector("button[type='submit']");
    button.disabled = true;
    otpLoginError.textContent = "Validando o código e abrindo uma sessão segura...";
    try {
      await window.nashAuth.verifyCode(loginEmail.value.trim(), loginCode.value.trim());
      showApp();
    } catch (error) {
      otpLoginError.textContent = error.message || "Código inválido ou expirado. Solicite outro.";
      loginCode.select();
    } finally {
      button.disabled = false;
    }
  });
  const recoveryRequestForm = byId("password-recovery-request-form");
  const recoveryRequestStatus = byId("password-recovery-request-status");
  const recoveryForm = byId("password-recovery-form");
  const recoveryStatus = byId("password-recovery-status");
  if (recoveryRequestForm) recoveryRequestForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("password-recovery-request");
    button.disabled = true;
    recoveryRequestStatus.textContent = "Solicitando código de recuperação...";
    try {
      const response = await fetch("/api/password/recovery/request", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Não foi possível solicitar a recuperação.");
      recoveryRequestStatus.textContent = "Solicitação aceita. Confira o e-mail privado do proprietário e também o spam.";
      byId("password-recovery-code")?.focus();
    } catch (error) {
      recoveryRequestStatus.textContent = error.message || "Falha ao solicitar o código.";
    } finally {
      button.disabled = false;
    }
  });
  if (recoveryForm) recoveryForm.addEventListener("submit", async event => {
    event.preventDefault();
    const code = byId("password-recovery-code");
    const password = byId("password-recovery-new");
    const confirmation = byId("password-recovery-confirm");
    if (!code.reportValidity() || !password.reportValidity() || !confirmation.reportValidity()) return;
    if (password.value !== confirmation.value) {
      recoveryStatus.textContent = "As duas senhas não coincidem.";
      confirmation.focus();
      return;
    }
    const button = byId("password-recovery-submit");
    button.disabled = true;
    recoveryStatus.textContent = "Validando o código e redefinindo sua senha...";
    try {
      const response = await fetch("/api/password/recover", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ emailCode: code.value.trim(), password: password.value, confirmation: confirmation.value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Não foi possível redefinir a senha.");
      code.value = "";
      password.value = "";
      confirmation.value = "";
      recoveryStatus.textContent = "Senha redefinida. Abrindo sua sessão...";
      showApp();
    } catch (error) {
      recoveryStatus.textContent = error.message || "Falha ao redefinir a senha.";
    } finally {
      button.disabled = false;
    }
  });
  if (logout) logout.addEventListener("click", async () => {
    try {
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // Always clear the client-side Neon session and return to the login screen,
      // even when the Worker logout endpoint is temporarily unreachable.
    } finally {
      try { await window.nashAuth.signOut(); } catch {}
      stopRealtimeVoice();
      if (recognition) recognition.stop();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      history.length = 0; messages.replaceChildren();
      if (memoryEditor) memoryEditor.value = "";
      memoryReady = false;
      showLogin("Sessão encerrada.");
    }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault(); const message = input.value.trim(); if (!message) return input.focus();
    history.push({ role: "user", content: message }); addMessage(message, "user"); saveActiveChat(); input.value = "";
    input.disabled = true; const button = form.querySelector("button[type='submit']"); button.disabled = true;
    if (notice) notice.textContent = "NASH está pensando...";
    // NASH DUO: roteamento de personas — uma só chamada ao backend; a segunda
    // persona só fala quando acrescenta valor (ver nash-duo.js). A instrução
    // vai só no comando enviado; o histórico guarda a mensagem limpa.
    const duoPlan = window.NashDuo ? window.NashDuo.planTurn(message) : null;
    const commandText = duoPlan ? window.NashDuo.buildCommand(message, duoPlan) : message;
    try {
      const commandPayload = {
        command: commandText,
        // NASH DUO: a autoria (author) vive só no histórico local; o servidor
        // recebe role/content como antes. O modo + a autora primária do turno
        // vão como campos próprios (mode, primaryAuthor) para o servidor
        // escolher o prompt da persona e registrar a autoria do turno.
        messages: history.slice(-10).map(({ role, content }) => ({ role, content })),
        ...(duoPlan ? { mode: duoPlan.mode, primaryAuthor: duoPlan.primary } : {}),
        provider: providerSelect ? providerSelect.value : "cloudflare",
        googleSearch: Boolean(googleSearchToggle?.checked),
        ...(providerSelect?.value === "swarm" ? {
          agents: byId("swarm-paid-agents")?.checked
            ? ["cloudflare", "openai", "claude", "gemini", "deepseek", "groq", "openrouter"] : ["cloudflare"],
          approveExternalAgents: Boolean(byId("swarm-paid-agents")?.checked),
        } : {}),
      };
      let response = await fetch("/api/command", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify(commandPayload),
      });
      let data = await response.json();
      if (response.status === 402 && data.blockedBy === "paid_inference_consent") {
        const approved = window.confirm(
          "Este comando precisa gerar uma imagem com FLUX/Workers AI. A cota gratuita é limitada; em contas Workers Paid, o uso acima da cota pode gerar cobrança. Autorizar somente esta imagem?"
        );
        if (!approved) {
          if (notice) notice.textContent = "Geração cancelada. Nenhuma inferência paga foi chamada.";
          return;
        }
        response = await fetch("/api/command", {
          method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...commandPayload, approvePaidInference: true }),
        });
        data = await response.json();
      }
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível executar esse comando.");
      if (data.dataUri) addCommandImage(data.dataUri);
      if (data.promptId) void monitorComfyJob(data.promptId);
      if (data.reply) {
        const toolExecutions = Array.isArray(data.toolExecutions) ? data.toolExecutions.slice(0, 6).map(step => ({
          toolId: step.toolId,
          status: step.status,
          checkpointCount: step.result?.checkpointCount || 0,
          output: {
            queued: step.result?.output?.queued === true,
            job: step.result?.output?.job ? { id: step.result.output.job.id, status: step.result.output.job.status } : null,
            resumedFromStep: Number.isInteger(step.result?.output?.resumedFromStep) ? step.result.output.resumedFromStep : null,
          },
        })) : [];
        // NASH DUO: divide a resposta nas seções de cada persona (marcadores
        // [NASH]/[FASHIONBAT]); sem marcadores, uma só bolha da persona
        // principal. Cada seção vira um item do histórico com sua autoria —
        // o histórico continua unificado, com identificação de autor.
        const sections = window.NashDuo
          ? window.NashDuo.parseReply(data.reply, duoPlan ? duoPlan.primary : "nash")
          : [{ author: "nash", text: data.reply }];
        let assistantNode = null;
        sections.forEach((section, index) => {
          history.push({ role: "assistant", content: section.text, author: section.author, ...(index === 0 && toolExecutions.length ? { toolExecutions } : {}) });
          const node = addMessage(section.text, "assistant", index === 0 ? toolExecutions : [], section.author);
          if (!assistantNode) assistantNode = node;
        });
        if (window.NashDuo && duoPlan) window.NashDuo.recordTurn(duoPlan, sections);
        saveActiveChat();
        appendResearchSources(assistantNode, data.sources);
      }
      if (providerSelect?.value === "swarm" && Array.isArray(data.agents)) {
        const statusLine = document.createElement("p");
        statusLine.className = "evolver-description";
        statusLine.textContent = "SWARM · " + data.agents.filter(agent => agent.status === "completed").length + "/" + data.agents.length + " agentes concluíram. " +
          data.agents.map(agent => agent.provider + ": " + (agent.status === "completed" ? "concluído" : "falhou")).join(" · ");
        assistantNode.append(statusLine);
      }
      speakReply(window.NashDuo ? window.NashDuo.stripMarkers(data.reply) : data.reply);
      if (notice) {
        const memory = data.memory;
        const memoryLabel = memory?.state === "loaded"
          ? "MEMÓRIA CARREGADA · v" + memory.version
          : memory?.state === "empty"
            ? "MEMÓRIA VAZIA"
            : "MEMÓRIA INDISPONÍVEL";
        notice.textContent = "Conectado ao NASH CORE · " + (data.provider || "cloudflare").toUpperCase() + " · " + data.model + (data.fallback ? " · FAILOVER AUTOMÁTICO" : "") + " · " + memoryLabel;
      }
    } catch (error) {
      addMessage(error.message || "Falha de conexão. Tente novamente.", "assistant", [], duoPlan ? duoPlan.primary : undefined);
      history.push({ role: "assistant", content: error.message || "Falha de conexão. Tente novamente.", author: duoPlan ? duoPlan.primary : "nash" }); saveActiveChat();
      if (notice) notice.textContent = "Não foi possível conectar à IA.";
    } finally { input.disabled = false; button.disabled = false; input.focus(); }
  });

  const memoryEditor = byId("memory-content");
  const memoryStatus = byId("memory-status");
  const memoryLoad = byId("memory-load");
  const memorySave = byId("memory-save");
  const memoryClear = byId("memory-clear");
  let memoryVersion = 0;
  let memoryReady = false;

  async function loadMemory() {
    if (!memoryEditor || !memoryStatus) return;
    if (memoryLoad) memoryLoad.disabled = true;
    memoryStatus.textContent = "Carregando memória persistente...";
    try {
      const response = await fetch("/api/memory", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Memória indisponível.");
      memoryEditor.value = data.content || "";
      memoryVersion = data.version;
      memoryReady = true;
      memoryStatus.textContent = data.updatedAt
        ? "Memória carregada · última atualização: " + new Date(data.updatedAt).toLocaleString("pt-BR")
        : "Memória vazia. Adicione informações e salve para o NASH utilizá-las.";
    } catch (error) {
      memoryReady = false;
      memoryStatus.textContent = error.message || "Não foi possível carregar a memória.";
    } finally {
      if (memoryLoad) memoryLoad.disabled = false;
    }
  }

  async function saveMemory() {
    if (!memoryEditor || !memoryStatus || !memoryReady) return;
    const content = memoryEditor.value.trim();
    if (!content) { memoryStatus.textContent = "Digite algum conteúdo antes de salvar."; return; }
    if (memorySave) memorySave.disabled = true;
    memoryStatus.textContent = "Salvando memória...";
    try {
      const response = await fetch("/api/memory", {
        method: "PUT", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, expectedVersion: memoryVersion }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (response.status === 409) { await loadMemory(); throw new Error("A memória mudou em outra sessão. Recarreguei a versão atual; revise antes de salvar novamente."); }
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a memória.");
      memoryVersion = data.version;
      memoryEditor.value = data.content;
      memoryStatus.textContent = "Memória salva · " + new Date(data.updatedAt).toLocaleString("pt-BR");
    } catch (error) {
      memoryStatus.textContent = error.message || "Falha ao salvar a memória.";
    } finally {
      if (memorySave) memorySave.disabled = false;
    }
  }

  async function clearMemory() {
    if (!memoryReady || !memoryStatus) return;
    if (!window.confirm("Apagar permanentemente o conteúdo atual da memória do NASH?")) return;
    if (memoryClear) memoryClear.disabled = true;
    memoryStatus.textContent = "Apagando memória...";
    try {
      const response = await fetch("/api/memory", {
        method: "DELETE", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: memoryVersion }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (response.status === 409) { await loadMemory(); throw new Error("A memória mudou em outra sessão. Recarreguei a versão atual."); }
      if (!response.ok) throw new Error(data.error || "Não foi possível apagar a memória.");
      memoryVersion = data.version;
      memoryEditor.value = "";
      memoryStatus.textContent = "Memória apagada.";
    } catch (error) {
      memoryStatus.textContent = error.message || "Falha ao apagar a memória.";
    } finally {
      if (memoryClear) memoryClear.disabled = false;
    }
  }


  const backupExport = byId("backup-export");
  const backupImportTrigger = byId("backup-import-trigger");
  const backupFile = byId("backup-file");
  const backupStatus = byId("backup-status");
  const MAX_BACKUP_FILE_BYTES = 1500000;

  async function exportBackup() {
    if (!backupExport || !backupStatus) return;
    backupExport.disabled = true;
    backupStatus.textContent = "Preparando backup seguro...";
    try {
      const response = await fetch("/api/backup", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      const backup = await response.json();
      if (!response.ok) throw new Error(backup.error || "Não foi possível exportar o backup.");
      if (backup.format !== "nash-backup" || !Array.isArray(backup.records) || typeof backup.checksum !== "string") {
        throw new Error("O servidor retornou um arquivo de backup inválido.");
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "nash-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      backupStatus.textContent = "Backup exportado · " + backup.records.length + " registros · " + (blob.size / 1024).toFixed(1) + " KB. Guarde o arquivo em local seguro.";
    } catch (error) {
      backupStatus.textContent = error.message || "Falha ao exportar backup.";
    } finally {
      backupExport.disabled = false;
    }
  }

  async function restoreBackupFile(file) {
    if (!file || !backupStatus) return;
    if (file.size < 1 || file.size > MAX_BACKUP_FILE_BYTES) {
      backupStatus.textContent = "O arquivo deve ter entre 1 byte e 1,5 MB.";
      return;
    }
    backupImportTrigger.disabled = true;
    backupStatus.textContent = "Validando arquivo de backup...";
    try {
      const backup = JSON.parse(await file.text());
      if (!backup || backup.format !== "nash-backup" || backup.version !== 1 ||
          !Array.isArray(backup.records) || typeof backup.checksum !== "string") {
        throw new Error("Este arquivo não é um backup NASH compatível.");
      }
      const accepted = window.confirm(
        "ATENÇÃO: restaurar este backup substituirá os dados persistentes atuais do NASH. " +
        "Tarefas pendentes serão canceladas e agendamentos ficarão pausados. " +
        "Confirma restaurar " + backup.records.length + " registros?"
      );
      if (!accepted) {
        backupStatus.textContent = "Restauração cancelada. Nenhum dado foi alterado.";
        return;
      }
      backupStatus.textContent = "Enviando e verificando integridade do backup...";
      const response = await fetch("/api/backup", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(backup),
      });
      const result = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(result.error || "A restauração foi recusada. Os dados atuais foram preservados.");
      await loadMemory();
      if (typeof loadTasks === "function") await loadTasks();
      if (typeof loadNotifications === "function") await loadNotifications();
      backupStatus.textContent = "Backup restaurado · " + result.records + " registros verificados. Agendamentos pausados e autonomia desativada por segurança.";
    } catch (error) {
      backupStatus.textContent = error instanceof SyntaxError
        ? "Arquivo JSON inválido. Nenhum dado foi alterado."
        : error.message || "Falha ao restaurar backup.";
    } finally {
      backupImportTrigger.disabled = false;
      if (backupFile) backupFile.value = "";
    }
  }

  if (backupExport) backupExport.addEventListener("click", exportBackup);
  if (backupImportTrigger && backupFile) {
    backupImportTrigger.addEventListener("click", () => backupFile.click());
    backupFile.addEventListener("change", () => restoreBackupFile(backupFile.files?.[0]));
  }

  if (memoryLoad) memoryLoad.addEventListener("click", loadMemory);
  if (memorySave) memorySave.addEventListener("click", saveMemory);
  if (memoryClear) memoryClear.addEventListener("click", clearMemory);

  const inspectButton = byId("evolver-inspect");
  const evolverOutput = byId("evolver-output");
  async function requestEvolutionRecovery(stage, error) {
    const response = await fetch("/api/evolution/recover", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        failure: {
          stage,
          code: error?.status ? String(error.status) : "",
          message: String(error?.message || "Falha sem detalhes").slice(0, 1200),
        },
      }),
    });
    const data = await response.json();
    if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return null; }
    if (!response.ok) throw new Error(data.error || "O diagnóstico automático não pôde ser concluído.");
    return data;
  }
  if (inspectButton && evolverOutput) {
    inspectButton.addEventListener("click", async () => {
      inspectButton.disabled = true;
      evolverOutput.hidden = false;
      evolverOutput.textContent = "NASH STUDY ENGINE está estudando a arquitetura, os fluxos e as evidências do repositório...";
      try {
        const response = await fetch("/api/evolution/inspect", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ focus: "Audite a arquitetura atual e recomende a próxima etapa segura para o NASH desenvolver capacidades próprias." }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível analisar o projeto.");
        const evaluation = data.evaluation;
        const evaluationSummary = evaluation
          ? "\\nAvaliação estrutural: " + evaluation.score + "% · " + evaluation.passed + "/" + evaluation.total + " critérios · " + (evaluation.status === "complete" ? "estrutura completa" : "estrutura incompleta") + ".\\nAtenção: a pontuação não verifica a veracidade das afirmações."
          : "\\nAvaliação estrutural indisponível.";
        evolverOutput.textContent = data.report + "\\n\\nEstudo concluído · Arquivos analisados: " + data.filesAnalyzed + " · Estudos anteriores consultados: " + (data.priorStudiesUsed || 0) + " · Branch: " + data.branch + " · Modelo: " + data.model + evaluationSummary + (data.journal?.saved ? "\\nDiário de aprendizagem: registro salvo (versão " + data.journal.version + ")." : "\\nDiário de aprendizagem: não foi possível salvar — " + (data.journal?.error || "estado não informado"));
        loadStudyJournal();
      } catch (error) {
        evolverOutput.textContent = error.message || "Falha ao executar a análise.";
      } finally {
        inspectButton.disabled = false;
      }
    });
  }


  const backgroundEvolutionToggle = byId("background-evolution-toggle");
  const backgroundEvolutionStatus = byId("background-evolution-status");
  async function loadBackgroundEvolution() {
    if (!backgroundEvolutionToggle || !backgroundEvolutionStatus) return;
    try {
      const response = await fetch("/api/evolution/autonomy", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar a evolução em segundo plano.");
      backgroundEvolutionToggle.textContent = data.enabled ? "Desativar estudo diário" : "Ativar estudo diário gratuito";
      const last = data.lastCompletedAt ? " Último ciclo concluído: " + new Date(data.lastCompletedAt).toLocaleString("pt-BR") + "." : "";
      const next = data.nextRunAt ? " Próximo ciclo previsto: " + new Date(data.nextRunAt).toLocaleString("pt-BR") + "." : "";
      const issue = data.lastError ? " Bloqueio: " + data.lastError : "";
      backgroundEvolutionStatus.textContent = (data.enabled ? "Ativo · " + (data.status || "agendado") + "." : "Desativado.") + last + next + issue;
    } catch (error) {
      backgroundEvolutionStatus.textContent = error.message || "Estado da evolução em segundo plano indisponível.";
    }
  }
  if (backgroundEvolutionToggle) {
    backgroundEvolutionToggle.addEventListener("click", async () => {
      backgroundEvolutionToggle.disabled = true;
      try {
        const currentResponse = await fetch("/api/evolution/autonomy", { credentials: "same-origin" });
        const current = await currentResponse.json();
        if (!currentResponse.ok) throw new Error(current.error || "Não foi possível ler a configuração atual.");
        const response = await fetch("/api/evolution/autonomy", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: !current.enabled, expectedVersion: current.version }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível alterar a evolução em segundo plano.");
        await loadBackgroundEvolution();
      } catch (error) {
        backgroundEvolutionStatus.textContent = error.message || "Falha ao alterar a evolução em segundo plano.";
      } finally {
        backgroundEvolutionToggle.disabled = false;
      }
    });
    loadBackgroundEvolution();
  }

  const proposeButton = byId("evolver-propose");
  const goalInput = byId("evolver-goal");
  const applyButton = byId("evolver-apply");
  let pendingProposal = null;
  if (proposeButton && goalInput && evolverOutput) {
    proposeButton.addEventListener("click", async () => {
      const goal = goalInput.value.trim();
      if (!goal) {
        evolverOutput.hidden = false;
        evolverOutput.textContent = "Descreva primeiro qual melhoria deseja investigar.";
        goalInput.focus();
        return;
      }
      proposeButton.disabled = true;
      evolverOutput.hidden = false;
      evolverOutput.textContent = "NASH EVOLVER está preparando uma proposta. Nenhum arquivo será alterado...";
      try {
        const response = await fetch("/api/evolution/propose", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ goal }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) {
          const error = new Error(data.error || "Não foi possível gerar a proposta.");
          error.status = response.status;
          throw error;
        }
        pendingProposal = data.proposal;
        if (applyButton) applyButton.hidden = !pendingProposal.files.length;
        evolverOutput.textContent = [
          "PROPOSTA: " + data.proposal.title,
          data.proposal.summary,
          "Branch analisada: " + data.branch,
          "Modelo: " + data.model,
          "Status: NÃO APLICADA · APROVAÇÃO HUMANA OBRIGATÓRIA",
          ...data.proposal.files.map(file => "\n===== " + file.path + " =====\n" + file.reason + "\n\n" + file.content),
        ].join("\n");
      } catch (error) {
        pendingProposal = null;
        if (applyButton) applyButton.hidden = true;
        const message = error.message || "Falha ao gerar proposta.";
        try {
          const recovery = await requestEvolutionRecovery("evolution_propose", error);
          evolverOutput.textContent = "FALHA NA PROPOSTA\\n" + message +
            (recovery ? "\\n\\nDIAGNÓSTICO AUTOMÁTICO\\n" + recovery.diagnosis.diagnosis +
              "\\nPróxima ação: " + recovery.diagnosis.nextAction +
              "\\nRecuperação: " + recovery.repair.status +
              (recovery.repair.pullRequest?.url ? "\\nPR de correção: " + recovery.repair.pullRequest.url : "") : "");
        } catch (recoveryError) {
          evolverOutput.textContent = message + "\\n\\nDiagnóstico automático indisponível: " + (recoveryError.message || "erro desconhecido");
        }
      } finally {
        proposeButton.disabled = false;
      }
    });
  }

  if (applyButton && evolverOutput) {
    applyButton.addEventListener("click", async () => {
      if (!pendingProposal || !pendingProposal.files?.length) return;
      if (!window.confirm("Criar uma branch isolada e abrir um PR em rascunho com esta proposta? Nenhum merge ou deploy de produção será feito.")) return;
      applyButton.disabled = true;
      evolverOutput.textContent += "\n\nNASH está criando uma branch isolada...";
      try {
        const response = await fetch("/api/evolution/apply", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ proposal: pendingProposal }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível aplicar a proposta.");
        pendingProposal = null;
        applyButton.hidden = true;
        evolverOutput.textContent += "\nBRANCH CRIADA: " + data.branch +
          "\nCommit: " + data.commit +
          "\nPull request: " + (data.pullRequest?.url || "Não foi possível abrir automaticamente. Use: " + data.compareUrl) +
          "\nProdução alterada: NÃO\nStatus: aguardando CI e revisão humana.";
      } catch (error) {
        evolverOutput.textContent += "\nFalha: " + (error.message || "erro desconhecido");
      } finally {
        applyButton.disabled = false;
      }
    });
  }


  const executeButton = byId("evolver-execute");
  if (executeButton && goalInput && evolverOutput) {
    executeButton.addEventListener("click", async () => {
      const goal = goalInput.value.trim();
      if (!goal) {
        evolverOutput.hidden = false;
        evolverOutput.textContent = "Descreva a missão que o NASH deve executar.";
        goalInput.focus();
        return;
      }
      if (!window.confirm("Autorizar o NASH a analisar seu código, implementar esta missão nos arquivos permitidos e abrir um Pull Request em rascunho? Nada será integrado nem publicado em produção.")) return;
      executeButton.disabled = true;
      if (proposeButton) proposeButton.disabled = true;
      if (applyButton) applyButton.hidden = true;
      evolverOutput.hidden = false;
      evolverOutput.textContent = "MISSÃO AUTORIZADA. NASH está analisando o projeto, desenvolvendo a mudança e preparando uma branch isolada...";
      try {
        const response = await fetch("/api/evolution/execute", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ goal }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) {
          const error = new Error(data.error || "NASH não conseguiu executar a missão.");
          error.status = response.status;
          throw error;
        }
        evolverOutput.textContent = [
          "MISSÃO EXECUTADA PELO NASH",
          "Proposta: " + data.proposal.title,
          data.proposal.summary,
          "Arquivos modificados:",
          ...data.proposal.files.map(file => "- " + file.path + ": " + file.reason),
          "Branch: " + data.branch,
          "Commit: " + data.commit,
          "Pull request: " + (data.pullRequest?.url || data.compareUrl),
          "CI obrigatório: SIM",
          "Revisão humana obrigatória: SIM",
          "Merge realizado: NÃO",
          "Produção alterada: NÃO",
        ].join("\n");
      } catch (error) {
        const message = error.message || "Falha desconhecida. Nenhuma publicação foi realizada.";
        try {
          const recovery = await requestEvolutionRecovery("evolution_execute", error);
          evolverOutput.textContent = "MISSÃO NÃO CONCLUÍDA\\n" + message +
            (recovery ? "\\n\\nDIAGNÓSTICO AUTOMÁTICO\\n" + recovery.diagnosis.diagnosis +
              "\\nPróxima ação: " + recovery.diagnosis.nextAction +
              "\\nRecuperação: " + recovery.repair.status +
              (recovery.repair.pullRequest?.url ? "\\nPR de correção: " + recovery.repair.pullRequest.url : "") : "");
        } catch (recoveryError) {
          evolverOutput.textContent = "MISSÃO NÃO CONCLUÍDA\\n" + message +
            "\\n\\nDiagnóstico automático indisponível: " + (recoveryError.message || "erro desconhecido");
        }
      } finally {
        executeButton.disabled = false;
        if (proposeButton) proposeButton.disabled = false;
      }
    });
  }

  const previewButton = byId("preview-deploy");
  if (previewButton) {
    previewButton.addEventListener("click", async () => {
      if (!window.confirm("Solicitar a publicação do Preview isolado do NASH? A produção não será alterada.")) return;
      previewButton.disabled = true;
      if (evolverOutput) {
        evolverOutput.hidden = false;
        evolverOutput.textContent = "Enviando solicitação segura ao GitHub Actions...";
      }
      try {
        const response = await fetch("/api/control/preview-deploy", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível solicitar o Preview.");
        if (evolverOutput) evolverOutput.textContent =
          "SOLICITAÇÃO ACEITA PELO GITHUB ACTIONS\nWorkflow: " + data.workflow +
          "\nBranch: " + data.branch +
          "\nProdução alterada: NÃO\n\nAcompanhe a execução em GitHub → Actions → NASH Preview. " +
          "A solicitação aceita não significa que o deploy terminou; confira o resultado do workflow.";
      } catch (error) {
        if (evolverOutput) evolverOutput.textContent = error.message || "Falha ao solicitar Preview.";
      } finally {
        previewButton.disabled = false;
      }
    });
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js").catch(error => console.warn("NASH: instalação offline indisponível.", error));
  }
  // NASH90s home: liga os dados reais do progresso/modelos e revela o chat.
  (function nashHomeWire() {
    // "Online" só depois da sessão verificada (showApp); sem sessão, fica "—".
    const _showApp = showApp;
    showApp = function () {
      _showApp();
      const chatStatus = byId("nash-chat-status");
      if (chatStatus) { chatStatus.textContent = "● Online"; chatStatus.classList.add("is-online"); }
      const avatar = byId("nash-avatar");
      if (avatar) avatar.classList.add("is-online");
    };
    // Chips de sugestão sob cada nova resposta do NASH.
    const _addMessage = addMessage;
    addMessage = function (content, role, toolExecutions, author) {
      _addMessage(content, role, toolExecutions, author);
      if (!messages) return;
      const existing = messages.querySelector(".nash-suggestion-chips");
      if (existing) existing.remove();
      if (role === "nash" && messages.lastElementChild) nashAppendSuggestionChips(messages.lastElementChild);
    };
    // Ao enviar uma missão pelo hero, mostra a conversa (dentro de Avançado).
    if (form) form.addEventListener("submit", () => {
      window.setTimeout(() => {
        const avancado = byId("nash-avancado");
        if (avancado) avancado.open = true;
        if (messages) messages.scrollIntoView({ behavior: nashReducedMotion() ? "auto" : "smooth", block: "start" });
      }, 250);
    });
    // Dados reais para o progresso e para a disponibilidade dos modelos.
    void loadCapabilities();
    void loadNashArsenal();
    void loadMemory();
  })();

  checkSession(); console.log("NASH CORE: interface autenticada carregada.");
});
