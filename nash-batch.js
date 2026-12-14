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
 */
(function (global) {
  "use strict";

  var ANON_INTERVAL_MS = 46000; // 45 s oficiais + margem
  var KEY_INTERVAL_MS = 3000;
  var STORAGE_KEY = "nash:batch-queue:v1";
  var MAX_ITEMS = 100;

  function storage() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  function buildUrl(item, hasKey) {
    var prompt = encodeURIComponent(item.prompt);
    if (hasKey) {
      return "https://gen.pollinations.ai/image/" + prompt +
        "?model=black-forest-labs/flux.1-schnell&seed=" + item.seed +
        "&width=1024&height=1024";
    }
    return "https://image.pollinations.ai/prompt/" + prompt +
      "?width=1024&height=1024&model=flux&nologo=true&seed=" + item.seed;
  }

  // Expande entrada do usuário em itens: linhas não vazias viram
  // prompts; "prompt xN" ou variações pedidas geram seeds distintas.
  function expandPrompts(text, variations, baseSeed) {
    var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); })
      .filter(Boolean);
    var items = [];
    var seed = baseSeed != null ? baseSeed : Math.floor(Math.random() * 1000000);
    lines.forEach(function (line) {
      var m = /^(.*?)\s*[x×]\s*(\d{1,2})$/i.exec(line);
      var prompt = m ? m[1].trim() : line;
      var count = m ? Math.min(50, parseInt(m[2], 10)) : Math.max(1, variations || 1);
      for (var i = 0; i < count; i++) {
        items.push({ prompt: prompt.slice(0, 500), seed: seed++ });
      }
    });
    return items.slice(0, MAX_ITEMS);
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
    var maxRetries = opts.maxRetries != null ? opts.maxRetries : 5;

    var items = [];
    var running = false;
    var paused = false;
    var cancelled = false;
    var lastCallAt = null;

    function persist() {
      var s = storage();
      if (!s) return;
      try {
        s.setItem(STORAGE_KEY, JSON.stringify(items.map(function (it) {
          return { id: it.id, prompt: it.prompt, seed: it.seed, status: it.status,
                   attempts: it.attempts, url: it.url || null, error: it.error || null };
        })));
      } catch (e) { /* sem storage: fila segue em memória */ }
    }

    function emit() { persist(); onChange(items.slice()); }

    function load() {
      var s = storage();
      if (!s) return items;
      try {
        var parsed = JSON.parse(s.getItem(STORAGE_KEY) || "[]");
        if (Array.isArray(parsed)) {
          items = parsed.filter(function (it) { return it && it.prompt; }).map(function (it) {
            // Item que estava gerando quando o app fechou volta p/ fila.
            if (it.status === "running" || it.status === "waiting") it.status = "queued";
            return it;
          });
        }
      } catch (e) { items = []; }
      return items;
    }

    function enqueue(newItems) {
      newItems.forEach(function (it, i) {
        items.push({
          id: "batch-" + now() + "-" + items.length + "-" + i,
          prompt: it.prompt, seed: it.seed,
          status: "queued", attempts: 0, url: null, error: null
        });
      });
      items = items.slice(-MAX_ITEMS);
      emit();
      return items;
    }

    function intervalMs() {
      return getKey() ? KEY_INTERVAL_MS : ANON_INTERVAL_MS;
    }

    async function pace() {
      if (lastCallAt == null) return;
      var wait = lastCallAt + intervalMs() - now();
      if (wait > 0) await sleep(wait);
    }

    async function generateOne(item) {
      var key = getKey();
      var url = buildUrl(item, !!key);
      var headers = {};
      if (key) headers.Authorization = "Bearer " + key;
      lastCallAt = now();
      var res = await fetchImpl(url, { method: "GET", headers: headers });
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

    async function run() {
      if (running) return;
      running = true;
      cancelled = false;
      try {
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          if (item.status === "done" || item.status === "cancelled") continue;
          while (paused && !cancelled) await sleep(250);
          if (cancelled) {
            if (item.status === "queued") item.status = "cancelled";
            continue;
          }
          item.status = "waiting";
          item.error = null;
          emit();
          var done = false;
          while (!done && !cancelled) {
            while (paused && !cancelled) await sleep(250);
            if (cancelled) break;
            await pace();
            item.status = "running";
            item.attempts++;
            emit();
            try {
              await generateOne(item);
              item.status = "done";
              done = true;
            } catch (e) {
              var status = e && e.status;
              var retryable = status === 402 || status === 429 || status === 503 ||
                !status; // rede/timeout
              if (!retryable || item.attempts > maxRetries) {
                item.status = "failed";
                item.error = status === 402
                  ? "Limite gratuito do provedor atingido (HTTP 402). A fila guarda os já gerados; retome depois ou salve uma chave gratuita."
                  : "Falhou (HTTP " + (status || "rede") + "): " + (e && e.message || e);
                done = true;
              } else {
                var retryAfterMs = e.retryAfter ? parseInt(e.retryAfter, 10) * 1000 : 0;
                var backoff = Math.max(retryAfterMs,
                  Math.min(120000, intervalMs() * Math.pow(1.5, item.attempts - 1)));
                item.status = "waiting";
                item.error = "Limite do provedor (HTTP " + status + ") — tentando de novo em " +
                  Math.round(backoff / 1000) + "s, sem perder os já gerados.";
                emit();
                await sleep(backoff);
              }
            }
            emit();
          }
          if (cancelled && item.status !== "done" && item.status !== "failed") {
            item.status = "cancelled";
            emit();
          }
        }
      } finally {
        running = false;
        emit();
      }
    }

    return {
      load: load,
      enqueue: enqueue,
      run: run,
      pause: function () { paused = true; emit(); },
      resume: function () { paused = false; emit(); if (!running) run(); },
      cancel: function () { cancelled = true; paused = false; emit(); },
      clearDone: function () {
        items = items.filter(function (it) { return it.status !== "done"; });
        emit();
      },
      items: function () { return items.slice(); },
      isRunning: function () { return running; },
      isPaused: function () { return paused; },
      intervalMs: intervalMs
    };
  }

  var api = {
    createQueue: createQueue,
    expandPrompts: expandPrompts,
    buildUrl: buildUrl,
    ANON_INTERVAL_MS: ANON_INTERVAL_MS,
    KEY_INTERVAL_MS: KEY_INTERVAL_MS,
    STORAGE_KEY: STORAGE_KEY
  };
  global.NashBatch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
