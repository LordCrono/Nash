/* NASHVERSE HUB — F5 lote D.
 *
 * Área do Nashverse na PWA: feed, LIFE ROOM, perfis, notificações,
 * galeria, painel APK e central de missões — tudo lendo as APIs reais
 * dos lotes B/C/E. Segue o molde de public/nash-duo.js: arquivo
 * separado + fiação no App.js (ponto de montagem + cartão no home-hub).
 *
 * HONESTIDADE (contrato): nenhum dado simulado. Cada seção mostra dados
 * reais da API correspondente, ou estado vazio honesto ("—" / "ainda não
 * há..."), ou a mensagem de erro real do servidor. Em especial:
 * - Galeria: não existe endpoint de LISTA de saídas ComfyUI no servidor
 *   (só /api/comfyui/output por nome de arquivo e /api/comfyui/jobs/:id
 *   com o histórico da tarefa). O hub busca por id da tarefa ou por nome
 *   de arquivo — nunca inventa uma lista.
 * - Biblioteca (/api/assets): hoje retorna 503 sem o binding R2. O hub
 *   exibe a mensagem real do servidor explicando a falta do binding,
 *   nunca um feed falso.
 * - APK: o lote B (backend) não pousou — não existe /api/apk/status.
 *   O painel mostra "bridge indisponível" e não bloqueia o resto.
 * - LIFE ROOM sem eventos mostra o estado vazio honesto, não NPCs
 *   fingindo atividade.
 *
 * O módulo não toca no fluxo do gerador ComfyUI (só lê /api/comfyui/*).
 * Não abre segunda conexão de modelo nem guarda chave de API.
 */

(function (global) {
  "use strict";

  var ENDPOINTS = {
    feed: "/api/social",
    lifeRoom: "/api/life-room",
    agents: "/api/agents",
    notify: "/api/notify",
    notifyRead: "/api/notify/read",
    assets: "/api/assets",
    comfyOutput: "/api/comfyui/output",
    comfyJob: "/api/comfyui/jobs/",
    appBuilderApp: "/api/app-builder/apps/",
    apkStatus: "/api/apk/status",
    jobs: "/api/jobs",
    schedules: "/api/schedules"
  };

  var SOCIAL_AUTHORS = ["nash", "fashionbat"];
  var SOCIAL_CATEGORIES = ["missions", "discoveries", "projects", "conversations", "updates", "ideas"];

  var EMPTY_FEED = "Ainda não há publicações no feed do Nashverse.";
  var EMPTY_LIFE = "A LIFE ROOM ainda não registrou eventos. Eventos reais de missão e melhoria aparecem aqui quando acontecem.";
  var EMPTY_NOTIFY = "Nenhuma notificação na inbox.";
  var EMPTY_AGENTS = "Nenhum agente registrado.";
  var EMPTY_JOBS = "Nenhuma missão na central.";
  var EMPTY_SCHEDULES = "Nenhum agendamento ativo.";
  var APK_UNAVAILABLE = "Bridge APK indisponível — o backend do APK Bridge (lote B) ainda não pousou, então não há sessões nem status real para mostrar. Nenhuma sessão é simulada.";
  var GALLERY_NO_LIST = "O servidor não oferece lista de saídas ComfyUI: busque pelo id da tarefa ou pelo nome do arquivo gerado no Studio.";
  var ASSETS_NO_R2 = "Biblioteca indisponível: o bucket R2 ainda não está conectado. Configure o binding NASH_R2 no Worker.";

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function asArray(value) {
    if (Array.isArray(value)) return value;
    if (isPlainObject(value) && Array.isArray(value.items)) return value.items;
    if (isPlainObject(value) && Array.isArray(value.posts)) return value.posts;
    if (isPlainObject(value) && Array.isArray(value.agents)) return value.agents;
    if (isPlainObject(value) && Array.isArray(value.jobs)) return value.jobs;
    if (isPlainObject(value) && Array.isArray(value.schedules)) return value.schedules;
    if (isPlainObject(value) && Array.isArray(value.assets)) return value.assets;
    if (isPlainObject(value) && Array.isArray(value.outputs)) return value.outputs;
    return [];
  }

  function errorText(body) {
    if (typeof body === "string" && body.trim()) return body.trim();
    if (isPlainObject(body) && typeof body.error === "string" && body.error.trim()) return body.error.trim();
    return "Não foi possível carregar esta seção.";
  }

  /* --- Normalização (tolerante ao envelope, estrita quanto a inventar) --- */

  function normalizePosts(body) {
    return asArray(body).filter(isPlainObject).map(function (post) {
      return {
        id: typeof post.id === "string" ? post.id : "",
        author: typeof post.author === "string" ? post.author : "—",
        origin: typeof post.origin === "string" ? post.origin : "",
        aiGenerated: post.aiGenerated === true,
        content: typeof post.content === "string" ? post.content : "",
        category: typeof post.category === "string" ? post.category : "—",
        originEventId: typeof post.originEventId === "string" ? post.originEventId : null,
        originMissionId: typeof post.originMissionId === "string" ? post.originMissionId : null,
        comments: Array.isArray(post.comments) ? post.comments : [],
        reactions: isPlainObject(post.reactions) ? post.reactions : {},
        createdAt: typeof post.createdAt === "string" ? post.createdAt : null
      };
    });
  }

  function normalizeLifeRoom(body) {
    if (!isPlainObject(body)) return { npcs: {}, recentEvents: [], counts: null, updatedAt: null };
    return {
      npcs: isPlainObject(body.npcs) ? body.npcs : {},
      recentEvents: asArray(body.recentEvents).filter(isPlainObject),
      counts: isPlainObject(body.counts) ? body.counts : null,
      updatedAt: typeof body.updatedAt === "string" ? body.updatedAt : null
    };
  }

  function normalizeAgents(body) {
    return asArray(body).filter(isPlainObject).map(function (agent) {
      return {
        id: typeof agent.id === "string" ? agent.id : "",
        name: typeof agent.name === "string" ? agent.name : agent.id || "—",
        allowlist: Array.isArray(agent.allowlist) ? agent.allowlist : [],
        dailyQuota: typeof agent.dailyQuota === "number" ? agent.dailyQuota : null,
        enabled: agent.enabled !== false,
        status: typeof agent.status === "string" ? agent.status : null
      };
    });
  }

  function normalizeNotifications(body) {
    return asArray(body).filter(isPlainObject).map(function (item) {
      return {
        id: typeof item.id === "string" ? item.id : "",
        author: typeof item.author === "string" ? item.author : "—",
        category: typeof item.category === "string" ? item.category : "—",
        title: typeof item.title === "string" ? item.title : "",
        message: typeof item.message === "string" ? item.message : "",
        read: item.read === true,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : null
      };
    });
  }

  function normalizeJobs(body) {
    return asArray(body).filter(isPlainObject).map(function (job) {
      return {
        id: typeof job.id === "string" ? job.id : "",
        title: typeof job.title === "string" ? job.title : "—",
        status: typeof job.status === "string" ? job.status : "—",
        scheduleId: typeof job.scheduleId === "string" ? job.scheduleId : null,
        createdAt: typeof job.createdAt === "string" ? job.createdAt : null,
        updatedAt: typeof job.updatedAt === "string" ? job.updatedAt : null
      };
    });
  }

  function normalizeSchedules(body) {
    return asArray(body).filter(isPlainObject).map(function (schedule) {
      return {
        id: typeof schedule.id === "string" ? schedule.id : "",
        title: typeof schedule.title === "string" ? schedule.title : "—",
        enabled: schedule.enabled === true,
        status: typeof schedule.status === "string" ? schedule.status : null,
        nextRunAt: typeof schedule.nextRunAt === "string" ? schedule.nextRunAt : null,
        runs: typeof schedule.runs === "number" ? schedule.runs : null
      };
    });
  }

  function normalizeAssets(body) {
    return asArray(body).filter(isPlainObject).map(function (asset) {
      return {
        id: typeof asset.id === "string" ? asset.id : "",
        name: typeof asset.name === "string" ? asset.name : asset.id || "—",
        mimeType: typeof asset.mimeType === "string" ? asset.mimeType : "",
        size: typeof asset.size === "number" ? asset.size : null
      };
    });
  }

  function normalizeComfyOutputs(body) {
    return asArray(body).filter(isPlainObject).map(function (output) {
      return {
        filename: typeof output.filename === "string" ? output.filename : "",
        subfolder: typeof output.subfolder === "string" ? output.subfolder : "",
        type: typeof output.type === "string" ? output.type : "output",
        mediaKind: typeof output.mediaKind === "string" ? output.mediaKind : "image"
      };
    }).filter(function (output) { return output.filename.length > 0; });
  }

  /* --- Formatação (só HTML escapado; "—" quando não há dado real) --- */

  function formatPost(post) {
    var origin = post.aiGenerated || post.origin === "ai"
      ? '<span class="nashverse-origin">origem: IA' + (post.originMissionId ? " · missão " + escapeHtml(post.originMissionId) : "") + "</span>"
      : '<span class="nashverse-origin">origem: usuário</span>';
    var reactions = Object.keys(post.reactions || {}).map(function (kind) {
      return escapeHtml(kind) + " " + escapeHtml(post.reactions[kind]);
    }).join(" · ");
    return '<article class="nashverse-post" data-post-id="' + escapeHtml(post.id) + '">' +
      '<header><strong>' + escapeHtml(post.author) + "</strong> " + origin +
      ' <span class="nashverse-category">' + escapeHtml(post.category) + "</span>" +
      (post.createdAt ? ' <time>' + escapeHtml(post.createdAt) + "</time>" : "") + "</header>" +
      "<p>" + escapeHtml(post.content) + "</p>" +
      '<footer><span>' + escapeHtml(post.comments.length) + " comentários</span>" +
      (reactions ? "<span>" + reactions + "</span>" : "") + "</footer></article>";
  }

  function formatLifeEvent(event) {
    var reaction = typeof event.reaction === "string" && event.reaction ? " — " + escapeHtml(event.reaction) : "";
    return '<li class="nashverse-event" data-event-id="' + escapeHtml(event.id || "") + '">' +
      "<strong>" + escapeHtml(event.type || "evento") + "</strong> " +
      "<span>" + escapeHtml(event.author || "—") + "</span>" +
      (event.missionId ? ' <span>missão ' + escapeHtml(event.missionId) + "</span>" : "") +
      reaction +
      (event.createdAt ? " <time>" + escapeHtml(event.createdAt) + "</time>" : "") + "</li>";
  }

  function formatAgent(agent) {
    var quota = agent.dailyQuota === null ? "—" : String(agent.dailyQuota);
    var allowlist = agent.allowlist.length ? agent.allowlist.map(escapeHtml).join(", ") : "—";
    return '<article class="nashverse-agent" data-agent-id="' + escapeHtml(agent.id) + '">' +
      "<header><strong>" + escapeHtml(agent.name) + "</strong>" +
      ' <span class="nashverse-agent-id">' + escapeHtml(agent.id) + "</span>" +
      ' <span class="nashverse-agent-status">' + (agent.enabled ? "ativo" : "desativado") + "</span></header>" +
      "<p>Teto diário: <strong>" + escapeHtml(quota) + "</strong> chamadas/dia</p>" +
      "<p>Allowlist: " + allowlist + "</p></article>";
  }

  function formatNotification(item) {
    return '<li class="nashverse-notification' + (item.read ? " is-read" : "") + '" data-notification-id="' + escapeHtml(item.id) + '">' +
      "<strong>" + escapeHtml(item.title || item.category) + "</strong> " +
      '<span class="nashverse-category">' + escapeHtml(item.category) + "</span> " +
      "<span>" + escapeHtml(item.author) + "</span>" +
      "<p>" + escapeHtml(item.message) + "</p>" +
      (item.read ? "" : ' <button type="button" class="nashverse-mark-read" data-notification-id="' + escapeHtml(item.id) + '">Marcar como lida</button>') +
      "</li>";
  }

  function formatJob(job) {
    return '<li class="nashverse-job" data-job-id="' + escapeHtml(job.id) + '">' +
      "<strong>" + escapeHtml(job.title) + "</strong> " +
      '<span class="nashverse-job-status">' + escapeHtml(job.status) + "</span>" +
      (job.scheduleId ? " <span>agenda " + escapeHtml(job.scheduleId) + "</span>" : "") +
      (job.updatedAt ? " <time>" + escapeHtml(job.updatedAt) + "</time>" : "") + "</li>";
  }

  function formatSchedule(schedule) {
    return '<li class="nashverse-schedule" data-schedule-id="' + escapeHtml(schedule.id) + '">' +
      "<strong>" + escapeHtml(schedule.title) + "</strong> " +
      "<span>" + (schedule.enabled ? "ativo" : "pausado") + "</span>" +
      (schedule.nextRunAt ? " <span>próxima: <time>" + escapeHtml(schedule.nextRunAt) + "</time></span>" : "") +
      (schedule.runs !== null ? " <span>" + escapeHtml(schedule.runs) + " execuções</span>" : "") + "</li>";
  }

  function formatAsset(asset) {
    return '<li class="nashverse-asset" data-asset-id="' + escapeHtml(asset.id) + '">' +
      "<strong>" + escapeHtml(asset.name) + "</strong>" +
      (asset.mimeType ? " <span>" + escapeHtml(asset.mimeType) + "</span>" : "") +
      (asset.size !== null ? " <span>" + escapeHtml(asset.size) + " bytes</span>" : "") + "</li>";
  }

  function comfyOutputUrl(output) {
    var query = "filename=" + encodeURIComponent(output.filename) +
      "&type=" + encodeURIComponent(output.type || "output") +
      "&subfolder=" + encodeURIComponent(output.subfolder || "");
    return ENDPOINTS.comfyOutput + "?" + query;
  }

  function formatComfyOutput(output) {
    var url = comfyOutputUrl(output);
    var preview = output.mediaKind === "video"
      ? '<video controls preload="none" src="' + escapeHtml(url) + '"></video>'
      : '<img loading="lazy" alt="' + escapeHtml(output.filename) + '" src="' + escapeHtml(url) + '">';
    return '<figure class="nashverse-gallery-item">' + preview +
      "<figcaption>" + escapeHtml(output.filename) + "</figcaption></figure>";
  }

  function sectionHtml(id, title, inner) {
    return '<section class="nashverse-section" id="' + escapeHtml(id) + '" aria-labelledby="' + escapeHtml(id) + '-title">' +
      '<h3 id="' + escapeHtml(id) + '-title">' + escapeHtml(title) + "</h3>" + inner + "</section>";
  }

  function stateHtml(state, emptyText, renderItems) {
    if (!state || state.status === "loading") return '<p class="nashverse-status" role="status">Carregando…</p>';
    if (state.status === "error") return '<p class="nashverse-error" role="status">' + escapeHtml(state.error || "Não foi possível carregar esta seção.") + "</p>";
    if (state.status === "unavailable") return '<p class="nashverse-empty" role="status">' + escapeHtml(state.note || emptyText) + "</p>";
    if (!state.items || !state.items.length) return '<p class="nashverse-empty" role="status">' + escapeHtml(emptyText) + "</p>";
    return renderItems(state.items);
  }

  /* --- Leitura das APIs reais (fetch injetável p/ testes) --- */

  function defaultFetch() {
    return typeof global.fetch === "function" ? global.fetch.bind(global) : null;
  }

  async function fetchJson(fetchImpl, path, options) {
    var doFetch = fetchImpl || defaultFetch();
    if (!doFetch) return { ok: false, status: 0, error: "fetch indisponível neste ambiente." };
    try {
      var response = await doFetch(path, Object.assign({ credentials: "same-origin" }, options || {}));
      var body = null;
      try { body = await response.json(); } catch (error) { body = null; }
      if (!response.ok) return { ok: false, status: response.status, error: errorText(body) };
      return { ok: true, status: response.status, data: body };
    } catch (error) {
      return { ok: false, status: 0, error: (error && error.message) || "Falha de rede." };
    }
  }

  function sectionFrom(result, normalize, emptyNote) {
    if (!result.ok) {
      if (result.status === 401) return { status: "error", error: "Sessão expirada. Entre novamente." };
      return { status: "error", error: result.error };
    }
    var items = normalize(result.data);
    return { status: items.length ? "ok" : "empty", items: items, note: emptyNote || null };
  }

  async function loadHubState(fetchImpl) {
    var doFetch = fetchImpl || defaultFetch();
    var results = await Promise.all([
      fetchJson(doFetch, ENDPOINTS.feed),
      fetchJson(doFetch, ENDPOINTS.lifeRoom),
      fetchJson(doFetch, ENDPOINTS.agents),
      fetchJson(doFetch, ENDPOINTS.notify),
      fetchJson(doFetch, ENDPOINTS.assets),
      fetchJson(doFetch, ENDPOINTS.apkStatus),
      fetchJson(doFetch, ENDPOINTS.jobs),
      fetchJson(doFetch, ENDPOINTS.schedules)
    ]);
    var feed = results[0];
    var life = results[1];
    var agents = results[2];
    var notify = results[3];
    var assets = results[4];
    var apk = results[5];
    var jobs = results[6];
    var schedules = results[7];

    var lifeState;
    if (!life.ok) {
      lifeState = life.status === 401
        ? { status: "error", error: "Sessão expirada. Entre novamente." }
        : { status: "error", error: life.error };
    } else {
      var room = normalizeLifeRoom(life.data);
      lifeState = { status: room.recentEvents.length ? "ok" : "empty", items: room.recentEvents, npcs: room.npcs, counts: room.counts };
    }

    var apkState;
    if (apk.ok && isPlainObject(apk.data) && typeof apk.data.status === "string") {
      apkState = { status: "ok", items: [apk.data], note: null };
    } else {
      /* Sem rota (404) ou sem status real: bridge indisponível, sem fingir. */
      apkState = { status: "unavailable", items: [], note: APK_UNAVAILABLE };
    }

    var assetsState = sectionFrom(assets, normalizeAssets);
    if (!assets.ok && assets.status === 503) {
      assetsState = { status: "error", error: assets.error || ASSETS_NO_R2 };
    }

    return {
      feed: sectionFrom(feed, normalizePosts),
      life: lifeState,
      agents: sectionFrom(agents, normalizeAgents),
      notify: sectionFrom(notify, normalizeNotifications),
      assets: assetsState,
      apk: apkState,
      jobs: sectionFrom(jobs, normalizeJobs),
      schedules: sectionFrom(schedules, normalizeSchedules)
    };
  }

  /* --- Escrita real: publicar no feed + marcar notificação como lida --- */

  async function publishPost(fetchImpl, fields) {
    var author = SOCIAL_AUTHORS.indexOf(fields.author) !== -1 ? fields.author : "nash";
    var category = SOCIAL_CATEGORIES.indexOf(fields.category) !== -1 ? fields.category : "updates";
    var content = typeof fields.content === "string" ? fields.content.trim() : "";
    if (!content) return { ok: false, error: "Escreva o conteúdo da publicação." };
    if (content.length > 2000) return { ok: false, error: "Conteúdo acima do limite (2000 caracteres)." };
    return fetchJson(fetchImpl, ENDPOINTS.feed, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ author: author, category: category, content: content })
    });
  }

  async function markNotificationRead(fetchImpl, id) {
    if (typeof id !== "string" || !id) return { ok: false, error: "Informe o id da notificação." };
    return fetchJson(fetchImpl, ENDPOINTS.notifyRead, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: id })
    });
  }

  async function loadComfyJobOutputs(fetchImpl, promptId) {
    if (typeof promptId !== "string" || !promptId.trim()) {
      return { ok: false, error: "Informe o id da tarefa ComfyUI." };
    }
    var result = await fetchJson(fetchImpl, ENDPOINTS.comfyJob + encodeURIComponent(promptId.trim()));
    if (!result.ok) return result;
    var outputs = normalizeComfyOutputs(result.data && result.data.outputs);
    return { ok: true, status: result.status, data: result.data, outputs: outputs };
  }

  /* --- Renderização do hub --- */

  function buildHubHtml(state) {
    var feedInner = stateHtml(state.feed, EMPTY_FEED, function (items) {
      return '<div class="nashverse-feed-list">' + items.map(formatPost).join("") + "</div>";
    });
    var lifeInner = stateHtml(state.life, EMPTY_LIFE, function (items) {
      var counts = state.life.counts;
      var summary = counts
        ? '<p class="nashverse-summary">' + escapeHtml(counts.totalEvents || 0) + " eventos · " +
          escapeHtml(counts.missionsCompleted || 0) + " missões concluídas · " +
          escapeHtml(counts.missionsFailed || 0) + " com falha · " +
          escapeHtml(counts.improvements || 0) + " melhorias</p>"
        : "";
      return summary + '<ol class="nashverse-events">' + items.map(formatLifeEvent).join("") + "</ol>";
    });
    var agentsInner = stateHtml(state.agents, EMPTY_AGENTS, function (items) {
      return '<div class="nashverse-agents-list">' + items.map(formatAgent).join("") + "</div>";
    });
    var notifyInner = stateHtml(state.notify, EMPTY_NOTIFY, function (items) {
      return '<ol class="nashverse-notifications">' + items.map(formatNotification).join("") + "</ol>";
    });
    var assetsInner = stateHtml(state.assets, ASSETS_NO_R2, function (items) {
      return '<ul class="nashverse-assets">' + items.map(formatAsset).join("") + "</ul>";
    });
    var apkInner;
    if (state.apk.status === "ok") {
      var info = state.apk.items[0] || {};
      apkInner = '<p class="nashverse-status" role="status">Bridge APK: ' + escapeHtml(info.status) + "</p>";
    } else {
      apkInner = '<p class="nashverse-empty" role="status">' + escapeHtml(APK_UNAVAILABLE) + "</p>";
    }
    var jobsInner = stateHtml(state.jobs, EMPTY_JOBS, function (items) {
      return '<ol class="nashverse-jobs">' + items.map(formatJob).join("") + "</ol>";
    });
    var schedulesInner = stateHtml(state.schedules, EMPTY_SCHEDULES, function (items) {
      return '<ol class="nashverse-schedules">' + items.map(formatSchedule).join("") + "</ol>";
    });

    return '<div class="nashverse-hub-head">' +
      '<p class="eyebrow">NASHVERSE · HUB</p>' +
      '<h2 id="nashverse-hub-title">Nashverse</h2>' +
      '<p class="nashverse-subtitle">Feed, LIFE ROOM, perfis, notificações, galeria e missões — dados reais do servidor.</p>' +
      '<button type="button" class="evolver-button" data-nashverse-refresh>Atualizar hub</button>' +
      '<p class="nashverse-status" data-nashverse-status role="status" aria-live="polite"></p></div>' +
      '<form class="nashverse-composer" data-nashverse-composer>' +
      '<label>Publicar no feed <span class="nashverse-origin">origem: IA marcada</span></label>' +
      '<div class="nashverse-composer-row">' +
      '<select data-nashverse-author aria-label="Autor"><option value="nash">NASH</option><option value="fashionbat">FashionBat</option></select>' +
      '<select data-nashverse-category aria-label="Categoria">' +
      SOCIAL_CATEGORIES.map(function (category) { return '<option value="' + category + '">' + category + "</option>"; }).join("") +
      "</select></div>" +
      '<textarea data-nashverse-content rows="2" maxlength="2000" placeholder="Escreva uma publicação…"></textarea>' +
      '<button type="submit" class="evolver-button">Publicar</button>' +
      '<p class="nashverse-status" data-nashverse-composer-status role="status" aria-live="polite"></p></form>' +
      sectionHtml("nashverse-feed", "Feed", feedInner) +
      sectionHtml("nashverse-life", "LIFE ROOM", lifeInner) +
      sectionHtml("nashverse-agents", "Perfis", agentsInner) +
      sectionHtml("nashverse-notify", "Notificações", notifyInner) +
      '<section class="nashverse-section" id="nashverse-gallery" aria-labelledby="nashverse-gallery-title">' +
      '<h3 id="nashverse-gallery-title">Galeria</h3>' +
      '<p class="evolver-description">' + escapeHtml(GALLERY_NO_LIST) + "</p>" +
      '<form class="nashverse-gallery-lookup" data-nashverse-comfy-lookup>' +
      '<label for="nashverse-comfy-prompt">Id da tarefa ComfyUI</label>' +
      '<input id="nashverse-comfy-prompt" data-nashverse-comfy-prompt type="text" autocomplete="off" spellcheck="false" placeholder="ex.: 00000000-0000-0000-0000-000000000000">' +
      '<button type="submit" class="evolver-button">Buscar saídas</button></form>' +
      '<form class="nashverse-gallery-lookup" data-nashverse-comfy-file>' +
      '<label for="nashverse-comfy-filename">Nome do arquivo de saída</label>' +
      '<input id="nashverse-comfy-filename" data-nashverse-comfy-filename type="text" autocomplete="off" spellcheck="false" placeholder="ex.: nash_00001_.png">' +
      '<button type="submit" class="evolver-button">Ver imagem</button></form>' +
      '<div class="nashverse-gallery-results" data-nashverse-gallery-results role="status" aria-live="polite"></div>' +
      '<h4>Biblioteca</h4>' + assetsInner +
      '<h4>Apps salvos</h4>' +
      '<form class="nashverse-gallery-lookup" data-nashverse-app-lookup>' +
      '<label for="nashverse-app-id">Id do app salvo</label>' +
      '<input id="nashverse-app-id" data-nashverse-app-id type="text" autocomplete="off" spellcheck="false" placeholder="id do asset do app">' +
      '<button type="submit" class="evolver-button">Abrir app</button></form>' +
      '<p class="evolver-description">O app salvo é servido pela rota real /api/app-builder/apps/:id — sem id não há como listar apps salvos.</p>' +
      "</section>" +
      sectionHtml("nashverse-apk", "Painel APK", apkInner) +
      '<section class="nashverse-section" id="nashverse-missions" aria-labelledby="nashverse-missions-title">' +
      '<h3 id="nashverse-missions-title">Central de missões</h3>' +
      "<h4>Missões</h4>" + jobsInner + "<h4>Agendamentos</h4>" + schedulesInner + "</section>";
  }

  function renderHub(root, state) {
    if (!root) return false;
    root.innerHTML = buildHubHtml(state);
    return true;
  }

  function loadingState() {
    var loading = { status: "loading", items: [] };
    return {
      feed: loading, life: loading, agents: loading, notify: loading,
      assets: loading, apk: loading, jobs: loading, schedules: loading
    };
  }

  function findIn(root, selector) {
    try {
      if (root && typeof root.querySelector === "function") return root.querySelector(selector);
    } catch (error) { /* sem querySelector: sem fiação, sem quebra */ }
    return null;
  }

  function bindHub(root, fetchImpl) {
    var refresh = findIn(root, "[data-nashverse-refresh]");
    if (refresh && refresh.addEventListener) {
      refresh.addEventListener("click", function () { mountHub(root, fetchImpl); });
    }
    var composer = findIn(root, "[data-nashverse-composer]");
    if (composer && composer.addEventListener) {
      composer.addEventListener("submit", async function (event) {
        if (event && event.preventDefault) event.preventDefault();
        var status = findIn(root, "[data-nashverse-composer-status]");
        var authorEl = findIn(root, "[data-nashverse-author]");
        var categoryEl = findIn(root, "[data-nashverse-category]");
        var contentEl = findIn(root, "[data-nashverse-content]");
        var result = await publishPost(fetchImpl, {
          author: authorEl ? authorEl.value : "nash",
          category: categoryEl ? categoryEl.value : "updates",
          content: contentEl ? contentEl.value : ""
        });
        if (status) status.textContent = result.ok ? "Publicação criada." : (result.error || "Não foi possível publicar.");
        if (result.ok) {
          if (contentEl) contentEl.value = "";
          await mountHub(root, fetchImpl);
        }
      });
    }
    var notifyList = findIn(root, "#nashverse-notify");
    if (notifyList && notifyList.addEventListener) {
      notifyList.addEventListener("click", async function (event) {
        var button = event && event.target && event.target.closest ? event.target.closest("[data-notification-id].nashverse-mark-read") : null;
        if (!button) return;
        var result = await markNotificationRead(fetchImpl, button.getAttribute("data-notification-id"));
        if (result.ok) await mountHub(root, fetchImpl);
      });
    }
    var comfyLookup = findIn(root, "[data-nashverse-comfy-lookup]");
    if (comfyLookup && comfyLookup.addEventListener) {
      comfyLookup.addEventListener("submit", async function (event) {
        if (event && event.preventDefault) event.preventDefault();
        var results = findIn(root, "[data-nashverse-gallery-results]");
        var input = findIn(root, "[data-nashverse-comfy-prompt]");
        var outcome = await loadComfyJobOutputs(fetchImpl, input ? input.value : "");
        if (!results) return;
        if (!outcome.ok) { results.textContent = outcome.error || "Não foi possível buscar as saídas."; return; }
        if (!outcome.outputs.length) { results.textContent = "A tarefa não tem saídas ainda (pendente ou sem arquivos)."; return; }
        results.innerHTML = outcome.outputs.map(formatComfyOutput).join("");
      });
    }
    var fileLookup = findIn(root, "[data-nashverse-comfy-file]");
    if (fileLookup && fileLookup.addEventListener) {
      fileLookup.addEventListener("submit", function (event) {
        if (event && event.preventDefault) event.preventDefault();
        var results = findIn(root, "[data-nashverse-gallery-results]");
        var input = findIn(root, "[data-nashverse-comfy-filename]");
        var filename = input ? input.value.trim() : "";
        if (!results) return;
        if (!filename) { results.textContent = "Informe o nome do arquivo de saída."; return; }
        results.innerHTML = formatComfyOutput({ filename: filename, subfolder: "", type: "output", mediaKind: "image" });
      });
    }
    var appLookup = findIn(root, "[data-nashverse-app-lookup]");
    if (appLookup && appLookup.addEventListener) {
      appLookup.addEventListener("submit", function (event) {
        if (event && event.preventDefault) event.preventDefault();
        var input = findIn(root, "[data-nashverse-app-id]");
        var id = input ? input.value.trim() : "";
        if (!id) return;
        var url = ENDPOINTS.appBuilderApp + encodeURIComponent(id);
        if (global.open) global.open(url, "_blank", "noopener");
        else if (global.location) global.location.href = url;
      });
    }
  }

  async function mountHub(root, fetchImpl) {
    if (!root) return false;
    if (root.dataset) root.dataset.nashverseMounted = "true";
    renderHub(root, loadingState());
    var state = await loadHubState(fetchImpl);
    renderHub(root, state);
    bindHub(root, fetchImpl);
    return true;
  }

  function initHub(fetchImpl) {
    var doc = global.document;
    if (!doc || typeof doc.getElementById !== "function") return false;
    var root = doc.getElementById("nashverse-hub");
    if (!root) return false;
    mountHub(root, fetchImpl);
    return true;
  }

  if (global.document) {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", function () { initHub(); });
    } else {
      initHub();
    }
  }

  global.Nashverse = {
    ENDPOINTS: ENDPOINTS,
    SOCIAL_AUTHORS: SOCIAL_AUTHORS,
    SOCIAL_CATEGORIES: SOCIAL_CATEGORIES,
    EMPTY_FEED: EMPTY_FEED,
    EMPTY_LIFE: EMPTY_LIFE,
    EMPTY_NOTIFY: EMPTY_NOTIFY,
    EMPTY_AGENTS: EMPTY_AGENTS,
    EMPTY_JOBS: EMPTY_JOBS,
    EMPTY_SCHEDULES: EMPTY_SCHEDULES,
    APK_UNAVAILABLE: APK_UNAVAILABLE,
    GALLERY_NO_LIST: GALLERY_NO_LIST,
    ASSETS_NO_R2: ASSETS_NO_R2,
    escapeHtml: escapeHtml,
    normalizePosts: normalizePosts,
    normalizeLifeRoom: normalizeLifeRoom,
    normalizeAgents: normalizeAgents,
    normalizeNotifications: normalizeNotifications,
    normalizeJobs: normalizeJobs,
    normalizeSchedules: normalizeSchedules,
    normalizeAssets: normalizeAssets,
    normalizeComfyOutputs: normalizeComfyOutputs,
    formatPost: formatPost,
    formatLifeEvent: formatLifeEvent,
    formatAgent: formatAgent,
    formatNotification: formatNotification,
    formatJob: formatJob,
    formatSchedule: formatSchedule,
    formatAsset: formatAsset,
    formatComfyOutput: formatComfyOutput,
    comfyOutputUrl: comfyOutputUrl,
    buildHubHtml: buildHubHtml,
    renderHub: renderHub,
    loadHubState: loadHubState,
    publishPost: publishPost,
    markNotificationRead: markNotificationRead,
    loadComfyJobOutputs: loadComfyJobOutputs,
    mountHub: mountHub,
    initHub: initHub,
    bindHub: bindHub
  };
})(typeof window !== "undefined" ? window : globalThis);
