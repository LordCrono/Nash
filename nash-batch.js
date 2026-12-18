/**
 * NASH — nash-batch.js — Geração de imagens em lote (fila inteligente)
 * ---------------------------------------------------------------------
 * Fila sequencial de prompts/variações sobre a Pollinations gratuita,
 * RESPEITANDO os limites reais do provedor (docs oficiais Classic):
 * - Anônimo: 1 imagem por vez, pelo menos 45 s entre chamadas, por IP.
 *   Sem teto diário declarado para imagens (texto: 100/dia). Passou
 *   do ritmo -> HTTP 402 com Retry-After.
 * - Com chave gratuita salva (enter.pollinations.ai, créditos de
 *   quests): rota gen.pollinations.ai, sem limite por IP e sem logo;
 *   o teto passa a ser o saldo da conta. Ritmo curto entre itens.
 * Nada de contornar quota: "sem bloqueio" = fila com pacing, retry
 * com backoff em 402/429/503, pausa/cancelar e retomada sem perder
 * os já gerados. A fila persiste em localStorage (sem blobs: guarda
 * prompt/seed/status/URL; a imagem é re-derivável pela URL).
 *
 * CORREÇÃO 2.0.4 (lote não retomava / parecia travado no iPhone):
 * - lastCallAt e nextRunAt PERSISTIDOS: o pacing sobrevive a
 *   suspensão do iOS, fechamento e reload. A espera é recalculada a
 *   partir do relógio real (nextRunAt), nunca de um timer longo em
 *   memória que o iOS pausa em background.
 * - autoResume(): ao abrir e em visibilitychange/pageshow/focus/
 *   online (ligados no App.js), fila com itens pendentes retoma
 *   sozinha respeitando nextRunAt.
 * - Countdown: onTick a cada segundo durante a espera + snapshot()
 *   com secondsUntilNext para a UI mostrar "próxima em Xs".
 * - Timeout de fetch via AbortController (120 s) com erro visível
 *   e retry; retry manual por item falho (retryItem).
 * - Fila antiga isolada: startNewBatch descarta pendentes de sessão
 *   anterior (com aviso visível persistido) e arquiva concluídos/
 *   falhos antigos — prompt novo nunca roda atrás de fila velha.
 * - Tradução PT->EN opcional (toggle na UI) pela rota gratuita de
 *   texto da Pollinations, com cache por prompt e fallback para o
 *   prompt original se falhar/limitar; o prompt efetivamente
 *   enviado fica guardado e visível por item. Tradução nunca
 *   bloqueia a fila.
 *
 * CORREÇÃO 2.0.5 (dois fluxos confusos): o painel principal
 * "Gerar imagem" ganhou seletor de quantidade e usa ESTA fila
 * quando o total passa de 1; "prompt xN" é reconhecido em
 * qualquer fluxo (parsePromptCount) em vez de ignorado.
 *
 * QUALIDADE 2.0.6: direção de arte transparente e editável
 * (estilo/formato na UI), enhance+private+negative_prompt quando
 * o provedor aceita, metadados por imagem na galeria e marcação
 * de melhor variação. Sondas reais 14/12/2026 no anônimo:
 * HTTP 200 com enhance/private/nologo/negative_prompt e formato
 * 4:5 honrado (832x1040 pedido -> 686x858 entregue, teto de
 * pixels do provedor); catálogo legacy lista só "sana" e a marca
 * d'água permanece sem conta mesmo com nologo=true.
 */
(function (global) {
  "use strict";

  var ANON_INTERVAL_MS = 46000; // 45 s oficiais + margem
  var KEY_INTERVAL_MS = 3000;
  var STORAGE_KEY = "nash:batch-queue:v1";
  var MAX_ITEMS = 100;
  var FETCH_TIMEOUT_MS = 120000;
  var TRANSLATE_TIMEOUT_MS = 30000;
  var TEXT_URL = "https://text.pollinations.ai/openai";

  function storage() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  // ----- Qualidade (2.0.6): estilo, formato, direção de arte -----
  var STYLES = {
    foto: { label: "Foto realista",
      suffix: "photorealistic, shot on a full-frame camera, 85mm lens, " +
        "natural skin texture, sharp focus, detailed eyes, soft directional light" },
    cinema: { label: "Cinematográfico",
      suffix: "cinematic film still, dramatic chiaroscuro lighting, " +
        "shallow depth of field, anamorphic lens, rich color grading, " +
        "atmospheric haze, highly detailed" },
    anime: { label: "Anime",
      suffix: "high-quality anime illustration, clean line art, " +
        "cel shading, vibrant colors, detailed background, studio quality" },
    arte: { label: "Arte digital",
      suffix: "detailed digital painting, dynamic composition, " +
        "dramatic lighting, intricate details, trending on artstation quality" },
    cru: { label: "Sem direção de arte", suffix: "" }
  };
  var FORMATS = {
    retrato: { label: "Retrato 4:5", width: 832, height: 1040 },
    quadrado: { label: "Quadrado 1:1", width: 1024, height: 1024 },
    paisagem: { label: "Paisagem 16:9", width: 1280, height: 720 },
    story: { label: "Story 9:16", width: 720, height: 1280 }
  };
  var DEFAULT_NEGATIVE = "blurry, low quality, deformed, distorted face, " +
    "extra fingers, bad anatomy, watermark text, oversaturated, noisy";

  function normalizeQuality(opts) {
    opts = opts || {};
    var style = STYLES[opts.style] ? opts.style : "foto";
    var format = FORMATS[opts.format] ? opts.format : "retrato";
    return {
      style: style, format: format,
      width: FORMATS[format].width, height: FORMATS[format].height,
      artDirection: opts.artDirection !== false && style !== "cru",
      enhance: opts.enhance !== false,
      negativePrompt: opts.negativePrompt != null
        ? String(opts.negativePrompt) : DEFAULT_NEGATIVE
    };
  }

  // Direção de arte transparente: sufixo de estilo + composição,
  // sem duplicar se já presente. Editável = desligar na UI ou
  // estilo "cru"; o prompt final fica visível na galeria.
  function applyArtDirection(prompt, quality) {
    var q = normalizeQuality(quality);
    var base = String(prompt || "").trim();
    if (!q.artDirection || !base) return base;
    var suffix = STYLES[q.style].suffix;
    if (!suffix || base.toLowerCase().indexOf(suffix.slice(0, 24).toLowerCase()) >= 0) {
      return base;
    }
    return (base + ", " + suffix).slice(0, 900);
  }

  function effectivePrompt(item) {
    return item.finalPrompt || item.effectivePrompt || item.prompt;
  }

  function itemQuality(item) {
    return normalizeQuality(item || {});
  }

  function buildUrl(item, hasKey) {
    var q = itemQuality(item);
    var prompt = encodeURIComponent(effectivePrompt(item));
    var dims = "&width=" + q.width + "&height=" + q.height;
    var neg = q.negativePrompt
      ? "&negative_prompt=" + encodeURIComponent(q.negativePrompt) : "";
    var enh = q.enhance ? "&enhance=true" : "";
    if (hasKey) {
      // gen.pollinations.ai: negative_prompt suportado em flux;
      // nologo vale com conta/chave.
      return "https://gen.pollinations.ai/image/" + prompt +
        "?model=black-forest-labs/flux.1-schnell&seed=" + item.seed +
        dims + enh + neg + "&nologo=true&private=true";
    }
    // Legacy anônimo: enhance/private/nologo/negative_prompt
    // aceitos (HTTP 200 em sonda real), mas a marca d'água só sai
    // com conta — nologo aqui é pedido, não garantia.
    return "https://image.pollinations.ai/prompt/" + prompt +
      "?" + dims.slice(1) + "&model=flux&nologo=true&private=true" +
      enh + neg + "&seed=" + item.seed;
  }

  function modelLabel(hasKey) {
    return hasKey ? "flux.1-schnell (com chave)" : "flux/sana (anônimo)";
  }

  // "prompt xN" no fim da linha = N variações. Exportado para a UI
  // do painel principal reconhecer a quantidade ANTES de decidir o
  // fluxo — xN nunca é ignorado em silêncio (correção 2.0.5).
  function parsePromptCount(text, variations) {
    var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); })
      .filter(Boolean);
    var total = 0;
    lines.forEach(function (line) {
      var m = /^(.*?)\s*[x×]\s*(\d{1,2})$/i.exec(line);
      total += m ? Math.min(50, parseInt(m[2], 10))
                 : Math.max(1, variations || 1);
    });
    return Math.min(MAX_ITEMS, total);
  }

  // Expande entrada do usuário em itens: linhas não vazias viram
  // prompts; "prompt xN" ou variações pedidas geram seeds distintas.
  function expandPrompts(text, variations, baseSeed, quality) {
    var q = normalizeQuality(quality);
    var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); })
      .filter(Boolean);
    var items = [];
    var seed = baseSeed != null ? baseSeed : Math.floor(Math.random() * 1000000);
    lines.forEach(function (line) {
      var m = /^(.*?)\s*[x×]\s*(\d{1,2})$/i.exec(line);
      var prompt = m ? m[1].trim() : line;
      var count = m ? Math.min(50, parseInt(m[2], 10)) : Math.max(1, variations || 1);
      for (var i = 0; i < count; i++) {
        items.push({ prompt: prompt.slice(0, 500), seed: seed++,
          style: q.style, format: q.format, width: q.width,
          height: q.height, artDirection: q.artDirection,
          enhance: q.enhance, negativePrompt: q.negativePrompt });
      }
    });
    return items.slice(0, MAX_ITEMS);
  }

  // Fetch com timeout real: AbortController cancela a requisição e a
  // corrida garante rejeição mesmo se o fetch ignorar o signal.
  function fetchWithTimeout(fetchImpl, url, opts, timeoutMs, label) {
    opts = opts || {};
    var controller = null;
    try {
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        opts.signal = controller.signal;
      }
    } catch (e) { controller = null; }
    var timer = null;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (controller) { try { controller.abort(); } catch (e) {} }
        var err = new Error(label || ("Tempo esgotado (" +
          Math.round(timeoutMs / 1000) + "s) aguardando o provedor."));
        err.name = "TimeoutError";
        err.timeout = true;
        reject(err);
      }, timeoutMs);
    });
    var work = Promise.resolve().then(function () { return fetchImpl(url, opts); });
    return Promise.race([work, timeout]).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      // Abort por timeout vira TimeoutError compreensível, não
      // "AbortError" cru na tela.
      if (err && err.name === "AbortError") {
        var t = new Error(label || ("Tempo esgotado (" +
          Math.round(timeoutMs / 1000) + "s) aguardando o provedor."));
        t.name = "TimeoutError";
        t.timeout = true;
        throw t;
      }
      throw err;
    });
  }

  // Tradução PT->EN pela rota gratuita de texto já usada no chat
  // (Pollinations Classic, sem chave). Retorna só a tradução.
  function translateViaPollinations(fetchImpl, prompt, timeoutMs) {
    return fetchWithTimeout(fetchImpl, TEXT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai-fast",
        messages: [
          { role: "system", content: "You translate image-generation prompts from Portuguese to English. Reply with ONLY the English translation, no quotes, no explanation. Keep names, style terms and details intact." },
          { role: "user", content: prompt }
        ]
      })
    }, timeoutMs || TRANSLATE_TIMEOUT_MS,
      "Tempo esgotado traduzindo o prompt.").then(function (res) {
      return res.text().then(function (body) {
        if (!res.ok) {
          var err = new Error("HTTP " + res.status);
          err.status = res.status;
          throw err;
        }
        var text = String(body || "").trim();
        try { var j = JSON.parse(text); if (j && j.choices && j.choices[0] && j.choices[0].message) text = String(j.choices[0].message.content || "").trim(); } catch (e) {}
        text = text.replace(/^["']|["']$/g, "").trim();
        if (!text) throw new Error("Tradução vazia.");
        return text.slice(0, 500);
      });
    });
  }

  function createQueue(opts) {
    opts = opts || {};
    var fetchImpl = opts.fetchImpl || function (u, o) { return global.fetch(u, o); };
    var sleep = opts.sleep || function (ms) {
      return new Promise(function (r) { setTimeout(r, ms); });
    };
    var now = opts.now || function () { return Date.now(); };
    var getKey = opts.getKey || function () {
      var s = storage();
      try { return s ? s.getItem("nash:key:pollinations") : null; } catch (e) { return null; }
    };
    var onChange = opts.onChange || function () {};
    var onTick = opts.onTick || null;
    var maxRetries = opts.maxRetries != null ? opts.maxRetries : 5;
    var fetchTimeoutMs = opts.fetchTimeoutMs != null ? opts.fetchTimeoutMs : FETCH_TIMEOUT_MS;
    // Tradução: ligada só quando a UI pede (toggle) ou um impl é
    // injetado (testes). Sem isso, prompt vai como digitado.
    var translateEnabledOpt = opts.translateEnabled;
    var translateImpl = opts.translateImpl || null;
    var sessionId = opts.sessionId || ("s-" + now() + "-" +
      Math.floor(Math.random() * 1000000));

    var items = [];
    var running = false;
    var paused = false;
    var cancelled = false;
    var lastCallAt = null;  // persistido
    var nextRunAt = null;   // persistido: quando a próxima chamada pode sair
    var notice = null;      // aviso visível persistido (ex.: fila antiga descartada)
    var translationCache = {}; // prompt original -> tradução (variações reusam)

    function translateEnabled() {
      if (typeof translateEnabledOpt === "function") return !!translateEnabledOpt();
      if (translateEnabledOpt != null) return !!translateEnabledOpt;
      return !!translateImpl;
    }

    function persist() {
      var s = storage();
      if (!s) return;
      try {
        s.setItem(STORAGE_KEY, JSON.stringify({
          version: 2,
          lastCallAt: lastCallAt,
          nextRunAt: nextRunAt,
          notice: notice,
          items: items.map(function (it) {
            return { id: it.id, prompt: it.prompt,
                     effectivePrompt: it.effectivePrompt || null,
                     translationNote: it.translationNote || null,
                     seed: it.seed, status: it.status,
                     attempts: it.attempts, url: it.url || null,
                     error: it.error || null, sessionId: it.sessionId || null,
                     style: it.style || null, format: it.format || null,
                     width: it.width || null, height: it.height || null,
                     artDirection: it.artDirection !== false,
                     enhance: it.enhance !== false,
                     negativePrompt: it.negativePrompt || null,
                     finalPrompt: it.finalPrompt || null,
                     modelUsed: it.modelUsed || null,
                     favorite: !!it.favorite };
          })
        }));
      } catch (e) { /* sem storage: fila segue em memória */ }
    }

    function snapshot() {
      var done = items.filter(function (i) { return i.status === "done"; }).length;
      var failed = items.filter(function (i) { return i.status === "failed"; }).length;
      var pending = items.filter(function (i) {
        return i.status === "queued" || i.status === "waiting" || i.status === "running";
      }).length;
      var waitMs = nextRunAt != null ? Math.max(0, nextRunAt - now()) : 0;
      return {
        items: items.slice(), total: items.length, done: done, failed: failed,
        pending: pending, running: running, paused: paused,
        lastCallAt: lastCallAt, nextRunAt: nextRunAt, notice: notice,
        secondsUntilNext: Math.ceil(waitMs / 1000)
      };
    }

    function emit() { persist(); onChange(items.slice(), snapshot()); }
    function tick() { if (onTick) onTick(snapshot()); }

    function load() {
      var s = storage();
      if (!s) return items;
      try {
        var parsed = JSON.parse(s.getItem(STORAGE_KEY) || "[]");
        var list = Array.isArray(parsed) ? parsed : (parsed.items || []);
        if (!Array.isArray(parsed)) {
          lastCallAt = parsed.lastCallAt != null ? parsed.lastCallAt : null;
          nextRunAt = parsed.nextRunAt != null ? parsed.nextRunAt : null;
          notice = parsed.notice || null;
        }
        items = list.filter(function (it) { return it && it.prompt; }).map(function (it) {
          // Item que estava gerando/esperando quando o app fechou
          // volta p/ fila; o pacing vem de nextRunAt persistido.
          if (it.status === "running" || it.status === "waiting") it.status = "queued";
          if (it.effectivePrompt) translationCache[it.prompt] = it.effectivePrompt;
          return it;
        });
      } catch (e) { items = []; }
      return items;
    }

    function makeItems(newItems) {
      return newItems.map(function (it, i) {
        return {
          id: "batch-" + now() + "-" + items.length + "-" + i + "-" +
            Math.floor(Math.random() * 100000),
          prompt: it.prompt,
          // Prompt efetivo pré-montado (ex.: mapa de identidade no
          // painel principal) é preservado e pula a tradução.
          effectivePrompt: it.effectivePrompt || null,
          translationNote: it.translationNote || null,
          seed: it.seed, status: "queued", attempts: 0,
          url: null, error: null, sessionId: sessionId,
          style: it.style || null, format: it.format || null,
          width: it.width || null, height: it.height || null,
          artDirection: it.artDirection !== false,
          enhance: it.enhance !== false,
          negativePrompt: it.negativePrompt != null ? it.negativePrompt : null,
          finalPrompt: it.finalPrompt || null,
          modelUsed: null, favorite: !!it.favorite
        };
      });
    }

    function enqueue(newItems) {
      items = items.concat(makeItems(newItems)).slice(-MAX_ITEMS);
      emit();
      return items;
    }

    // Novo lote: pendentes de sessão anterior são DESCARTADOS com
    // aviso visível (nunca rodam silenciosamente antes do prompt
    // novo); concluídos/falhos/cancelados antigos são arquivados
    // (saem da galeria). Itens desta sessão (lote rodando agora)
    // ficam — o lote novo entra atrás deles, declarado no aviso.
    function startNewBatch(newItems) {
      var discarded = 0, archived = 0, keptPending = 0;
      items = items.filter(function (it) {
        var old = it.sessionId !== sessionId;
        if (!old) {
          if (it.status === "queued" || it.status === "waiting" ||
              it.status === "running") keptPending++;
          return true;
        }
        if (it.status === "running") { keptPending++; return true; } // já consumindo quota
        if (it.status === "queued" || it.status === "waiting") { discarded++; return false; }
        archived++;
        return false;
      });
      var parts = [];
      if (discarded) parts.push(discarded + " imagem(ns) pendente(s) da sessão anterior foram descartadas para o lote novo não rodar atrás da fila antiga.");
      if (archived) parts.push(archived + " item(ns) antigo(s) (prontas/falhas) foram arquivados da galeria.");
      if (keptPending) parts.push("O lote novo entra atrás de " + keptPending + " imagem(ns) ainda pendente(s) desta sessão.");
      notice = parts.length ? parts.join(" ") : null;
      // Lote novo é ordem nova: desfaz pausa/cancelamento anteriores
      // para o run ativo não cancelar os itens recém-criados.
      paused = false;
      cancelled = false;
      items = items.concat(makeItems(newItems)).slice(-MAX_ITEMS);
      emit();
      return { discarded: discarded, archived: archived,
               keptPending: keptPending, notice: notice, items: items.slice() };
    }

    function intervalMs() {
      return getKey() ? KEY_INTERVAL_MS : ANON_INTERVAL_MS;
    }

    // Espera até um instante do relógio real, em fatias de 1 s com
    // tick p/ countdown. Se o iOS suspender o app, ao voltar a
    // conta é refeita de nextRunAt: vencido = segue na hora.
    async function waitUntil(target) {
      while (!cancelled) {
        if (paused) { tick(); await sleep(250); continue; }
        var remaining = target - now();
        if (remaining <= 0) return;
        tick();
        await sleep(Math.min(1000, remaining));
      }
    }

    async function pace() {
      var target = nextRunAt;
      if (lastCallAt != null) {
        target = Math.max(target || 0, lastCallAt + intervalMs());
      }
      if (target && target > now()) {
        nextRunAt = target;
        emit();
        await waitUntil(target);
      }
    }

    // Tradução opcional com cache e fallback: falha/limite nunca
    // bloqueia a fila — usa o prompt original e registra o motivo.
    async function maybeTranslate(item) {
      if (item.effectivePrompt || !translateEnabled()) return;
      if (translationCache[item.prompt]) {
        item.effectivePrompt = translationCache[item.prompt];
        item.translationNote = "traduzido PT→EN";
        emit();
        return;
      }
      item.translationNote = "traduzindo PT→EN…";
      emit();
      try {
        var impl = translateImpl || function (p) {
          return translateViaPollinations(fetchImpl, p, opts.translateTimeoutMs);
        };
        var translated = await impl(item.prompt);
        translated = String(translated || "").trim().slice(0, 500);
        if (!translated) throw new Error("Tradução vazia.");
        item.effectivePrompt = translated;
        translationCache[item.prompt] = translated;
        item.translationNote = "traduzido PT→EN";
      } catch (e) {
        item.effectivePrompt = item.prompt;
        item.translationNote = "tradução falhou (" +
          (e && e.status ? "HTTP " + e.status : (e && e.message || "rede")) +
          ") — usando o prompt original";
      }
      emit();
    }

    // Prompt final = tradução (ou original) + direção de arte.
    // Mapa de identidade (effectivePrompt pré-montado) não recebe
    // sufixo: o mapa já é a direção completa e não pode diluir.
    function finalizePrompt(item) {
      if (item.finalPrompt) return;
      var base = item.effectivePrompt || item.prompt;
      var isIdentity = item.translationNote &&
        item.translationNote.indexOf("mapa de identidade") >= 0;
      item.finalPrompt = isIdentity ? base : applyArtDirection(base, item);
    }

    async function generateOne(item) {
      finalizePrompt(item);
      var key = getKey();
      item.modelUsed = modelLabel(!!key);
      var url = buildUrl(item, !!key);
      var headers = {};
      if (key) headers.Authorization = "Bearer " + key;
      // Pacing persistido ANTES da chamada: se o app fechar no meio,
      // a retomada respeita o intervalo a partir desta chamada.
      lastCallAt = now();
      nextRunAt = lastCallAt + intervalMs();
      emit();
      var res = await fetchWithTimeout(fetchImpl, url,
        { method: "GET", headers: headers }, fetchTimeoutMs);
      if (!res.ok) {
        var err = new Error("HTTP " + res.status);
        err.status = res.status;
        try { err.retryAfter = res.headers.get("Retry-After"); } catch (e) {}
        throw err;
      }
      var blob = await res.blob();
      if (!blob || !blob.size) throw new Error("Imagem vazia do provedor.");
      item.url = url;
      item.blob = blob;
      item.size = blob.size;
      item.type = blob.type || "image/jpeg";
    }

    function nextPending() {
      for (var i = 0; i < items.length; i++) {
        if (items[i].status === "queued" || items[i].status === "waiting") {
          return items[i];
        }
      }
      return null;
    }

    async function run() {
      if (running) return;
      running = true;
      cancelled = false;
      try {
        var item;
        while ((item = nextPending()) && !cancelled) {
          while (paused && !cancelled) { tick(); await sleep(250); }
          if (cancelled) break;
          item.status = "waiting";
          item.error = null;
          emit();
          await maybeTranslate(item);
          var done = false;
          while (!done && !cancelled) {
            while (paused && !cancelled) { tick(); await sleep(250); }
            if (cancelled) break;
            await pace();
            if (cancelled) break;
            item.status = "running";
            item.attempts++;
            emit();
            try {
              await generateOne(item);
              item.status = "done";
              item.error = null;
              done = true;
            } catch (e) {
              var status = e && e.status;
              var retryable = status === 402 || status === 429 || status === 503 ||
                !status; // rede/timeout
              if (!retryable || item.attempts > maxRetries) {
                item.status = "failed";
                item.error = status === 402
                  ? "Limite gratuito do provedor atingido (HTTP 402). A fila guarda os já gerados; retome depois ou salve uma chave gratuita."
                  : (e && e.timeout
                      ? e.message + " Toque em \"Tentar de novo\" neste item."
                      : "Falhou (HTTP " + (status || "rede") + "): " + (e && e.message || e));
                done = true;
              } else {
                var retryAfterMs = e.retryAfter ? parseInt(e.retryAfter, 10) * 1000 : 0;
                var backoff = Math.max(retryAfterMs,
                  Math.min(120000, intervalMs() * Math.pow(1.5, item.attempts - 1)));
                // Backoff também persistido em nextRunAt: suspender/
                // fechar o app não perde nem encurta a espera devida.
                nextRunAt = Math.max(nextRunAt || 0, now() + backoff);
                item.status = "waiting";
                item.error = (e && e.timeout
                  ? e.message + " Tentando de novo em "
                  : "Limite do provedor (HTTP " + status + ") — tentando de novo em ") +
                  Math.round((nextRunAt - now()) / 1000) +
                  "s, sem perder os já gerados.";
                emit();
                await waitUntil(nextRunAt);
                item.error = null;
              }
            }
            emit();
          }
          if (cancelled && item.status !== "done" && item.status !== "failed") {
            item.status = "cancelled";
            emit();
          }
        }
        if (cancelled) {
          items.forEach(function (it) {
            if (it.status === "queued" || it.status === "waiting") {
              it.status = "cancelled";
            }
          });
          emit();
        }
      } finally {
        running = false;
        emit();
      }
    }

    // Retomada automática (abertura, visibilitychange, pageshow,
    // focus, online): só roda se há pendente e nenhum run ativo.
    function autoResume() {
      if (running || paused) return false;
      if (!nextPending()) return false;
      run();
      return true;
    }

    // Retry manual de item falho/cancelado, respeitando o pacing.
    function retryItem(id) {
      var item = null;
      items.forEach(function (it) { if (it.id === id) item = it; });
      if (!item || (item.status !== "failed" && item.status !== "cancelled")) {
        return false;
      }
      item.status = "queued";
      item.attempts = 0;
      item.error = null;
      item.sessionId = sessionId;
      cancelled = false;
      emit();
      if (!running && !paused) run();
      return true;
    }

    return {
      load: load,
      enqueue: enqueue,
      startNewBatch: startNewBatch,
      run: run,
      autoResume: autoResume,
      retryItem: retryItem,
      toggleFavorite: function (id) {
        var found = null;
        items.forEach(function (it) { if (it.id === id) found = it; });
        if (!found) return false;
        found.favorite = !found.favorite;
        emit();
        return found.favorite;
      },
      pause: function () { paused = true; emit(); },
      resume: function () { paused = false; emit(); if (!running) run(); },
      cancel: function () { cancelled = true; paused = false; emit(); },
      clearDone: function () {
        items = items.filter(function (it) { return it.status !== "done"; });
        emit();
      },
      clearNotice: function () { notice = null; emit(); },
      items: function () { return items.slice(); },
      snapshot: snapshot,
      isRunning: function () { return running; },
      isPaused: function () { return paused; },
      intervalMs: intervalMs
    };
  }

  var api = {
    createQueue: createQueue,
    expandPrompts: expandPrompts,
    parsePromptCount: parsePromptCount,
    buildUrl: buildUrl,
    STYLES: STYLES,
    FORMATS: FORMATS,
    DEFAULT_NEGATIVE: DEFAULT_NEGATIVE,
    normalizeQuality: normalizeQuality,
    applyArtDirection: applyArtDirection,
    modelLabel: modelLabel,
    translateViaPollinations: translateViaPollinations,
    ANON_INTERVAL_MS: ANON_INTERVAL_MS,
    KEY_INTERVAL_MS: KEY_INTERVAL_MS,
    FETCH_TIMEOUT_MS: FETCH_TIMEOUT_MS,
    STORAGE_KEY: STORAGE_KEY
  };
  global.NashBatch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
