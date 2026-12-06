/* ==========================================================================
   NASH — Avatar Life Engine, Fase 2 (nash-avatar.js)
   Dispatcher único dos estados do avatar + toggle de animações.
   (AVATAR-LIFE.md §4 — State Engine, Fase 2: só o essencial; o motor
   completo de 9 estados com eventos do cliente é a Fase 3.)

   Princípio anti-simulação (§4): cada estado é acionado por UM EVENTO REAL
   do sistema. Nenhum estado existe "porque ficou bonito". Se o evento não
   existe, o estado não dispara — e isso é registrado, não improvisado.

   Eventos reais ligados nesta fase (sem tocar em App.js):
   - input em #user-input            → LISTENING (usuário digitando)
   - submit em #chat-form            → THINKING (mensagem enviada, modelo trabalhando)
   - nova .nash-message em #messages → TALKING (resposta sendo renderizada)
   - document.visibilitychange       → SLEEPING (aba oculta) / IDLE (aba visível)
   - IntersectionObserver (.avatar-strip) → SLEEPING (fora da tela) / IDLE

   NÃO ligados nesta fase (dependem de código que ainda não existe):
   - HAPPY / SURPRISED (sucesso/erro de missão — Fase 3/6, motor de eventos)
   - WORKING (etapa de missão — Fase 3/6)
   - REACTING por notificação (poll App.js:2353 — Fase 6)
   Esses estados existem na tabela de transições e podem ser chamados por
   window.NashAvatar.setAvatarState(), mas nada os dispara sozinho.

   Lip sync: NESTA FASE NÃO HÁ movimento de boca. A boca só se move por
   eventos reais de fala (onstart/onboundary/onend) — o viseme-lite é a
   Fase 5. Amplitude aleatória é proibida (§2.4) e não existe aqui.
   O piscar usa intervalo aleatório de 3–6 s: é piscar fisiológico do
   estado IDLE, não "lip sync" — e pausa em SLEEPING e no modo estático.
   ========================================================================== */
(function () {
  'use strict';

  var PERSONAS = ['nash', 'fashionbat'];

  var STATES = ['idle', 'thinking', 'listening', 'talking', 'happy', 'surprised', 'working', 'reacting', 'sleeping'];

  /* Tabela de transições permitidas (§4.2). SLEEPING pode ser entrado a
     partir de qualquer estado; SLEEPING só sai para IDLE. */
  var ALLOWED = {
    idle: ['thinking', 'listening', 'talking', 'happy', 'surprised', 'working', 'reacting', 'sleeping'],
    thinking: ['talking', 'working', 'idle', 'sleeping'],
    listening: ['thinking', 'idle', 'sleeping'],
    talking: ['idle', 'reacting', 'sleeping'],
    working: ['happy', 'reacting', 'idle', 'sleeping'],
    happy: ['idle', 'sleeping'],
    surprised: ['idle', 'thinking', 'sleeping'],
    reacting: ['idle', 'talking', 'sleeping'],
    sleeping: ['idle']
  };

  var LABELS = {
    idle: 'em repouso',
    thinking: 'pensando…',
    listening: 'ouvindo…',
    talking: 'falando',
    happy: 'feliz',
    surprised: 'surpreso',
    working: 'trabalhando',
    reacting: 'reagindo',
    sleeping: 'dormindo'
  };

  /* Retorno automático ao IDLE por quietude (só para estados transitórios
     ou com fim observável; THINKING/WORKING/SLEEPING persistem até o
     evento real que os encerra). Valores em ms. */
  var QUIET_TIMEOUT = {
    listening: 2000, /* pausa de digitação > 2 s → IDLE */
    talking: 2500, /* sem nova renderização por 2,5 s → IDLE */
    reacting: 4000,
    happy: 4000, /* transitório, 2–4 s → IDLE */
    surprised: 3000 /* transitório, 1,5–3 s → IDLE */
  };

  var QUALITY_KEY = 'nash:avatar-animations';
  var QUALITIES = ['total', 'reduzido', 'estatico'];

  var state = { nash: 'idle', fashionbat: 'idle' };
  var lastChange = { nash: 0, fashionbat: 0 };
  var quality = 'total';
  var hosts = {};

  function $(selector) { return document.querySelector(selector); }

  function hostFor(persona) {
    if (!hosts[persona]) hosts[persona] = document.querySelector('[data-avatar="' + persona + '"]');
    return hosts[persona];
  }

  /* --- Dispatcher único: um só lugar troca o estado do avatar (§4.2) --- */
  function setAvatarState(persona, next, eventName) {
    if (PERSONAS.indexOf(persona) === -1) {
      console.warn('[avatar] persona desconhecida:', persona);
      return false;
    }
    if (STATES.indexOf(next) === -1) {
      console.warn('[avatar] estado desconhecido:', next);
      return false;
    }
    var current = state[persona];
    if (current === next) return true;
    if (ALLOWED[current].indexOf(next) === -1) {
      console.warn('[avatar] transição proibida:', persona, current, '→', next, '(evento:', eventName || '—', ')');
      return false;
    }
    state[persona] = next;
    lastChange[persona] = Date.now();
    var host = hostFor(persona);
    if (host) {
      host.setAttribute('data-avatar-state', next);
      var label = host.querySelector('.avatar-state');
      if (label) label.textContent = LABELS[next];
    }
    if (typeof console.debug === 'function') {
      console.debug('[avatar]', persona, current, '→', next, '| evento:', eventName || '—');
    }
    return true;
  }

  function getAvatarState(persona) { return state[persona] || null; }

  /* --- Qualidade das animações (§6): total / reduzido / estático --- */
  function applyQuality(next, opts) {
    if (QUALITIES.indexOf(next) === -1) return;
    quality = next;
    var root = document.documentElement;
    root.classList.toggle('avatar-quality-reduced', next === 'reduzido');
    root.classList.toggle('avatar-quality-static', next === 'estatico');
    if (opts && opts.explicit) {
      root.classList.add('avatar-animations-explicit');
      try { localStorage.setItem(QUALITY_KEY, next); } catch (e) { /* armazenamento indisponível */ }
    }
    var toggle = $('#avatar-animations-toggle');
    if (toggle) {
      toggle.textContent = 'Animações: ' + next;
      toggle.setAttribute('aria-pressed', next === 'total' ? 'true' : 'false');
    }
  }

  function initQuality() {
    var stored = null;
    try { stored = localStorage.getItem(QUALITY_KEY); } catch (e) { /* sem acesso */ }
    if (stored && QUALITIES.indexOf(stored) !== -1) {
      applyQuality(stored, { explicit: true });
      return;
    }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyQuality('estatico', { explicit: false });
      return;
    }
    applyQuality('total', { explicit: false });
  }

  /* --- Inline dos SVGs: o CSS externo só alcança o SVG se ele estiver
         inline no documento (via <img> o CSS não atravessa). O <img> fica
         como fallback estático se o fetch falhar. Ids são prefixados por
         persona para não colidir quando os dois SVGs estão na mesma página. --- */
  function inlineAvatar(persona) {
    var host = hostFor(persona);
    if (!host) return;
    var frame = host.querySelector('.avatar-frame');
    var src = host.getAttribute('data-avatar-src');
    if (!frame || !src || !window.fetch) return;
    fetch(src, { cache: 'force-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (svgText) {
      var clean = svgText.replace(/<\?xml[^?]*\?>/, '').trim();
      var namespaced = clean
        .replace(/id="([^"]+)"/g, 'id="' + persona + '-$1"')
        .replace(/url\(#([^)]+)\)/g, 'url(#' + persona + '-$1)');
      frame.innerHTML = namespaced;
      var svg = frame.querySelector('svg');
      if (svg) svg.classList.add('avatar-svg');
    }).catch(function (err) {
      /* Fallback estático: o <img> original continua visível. */
      console.warn('[avatar] SVG de', persona, 'não inlineado; usando <img> estático:', err.message);
    });
  }

  /* --- Piscar (IDLE): intervalo 3–6 s, 120 ms fechado. Pausa em SLEEPING,
         em SURPRISED (olhos arregalados) e no modo estático. --- */
  function scheduleBlink(persona) {
    setTimeout(function () {
      var ok = quality !== 'estatico'
        && document.visibilityState === 'visible'
        && state[persona] !== 'sleeping'
        && state[persona] !== 'surprised';
      if (ok) {
        var host = hostFor(persona);
        var eyes = host && host.querySelector('.avatar-eyes');
        if (eyes) {
          eyes.classList.add('is-blinking');
          setTimeout(function () { eyes.classList.remove('is-blinking'); }, 120);
        }
      }
      scheduleBlink(persona);
    }, 3000 + Math.random() * 3000);
  }

  /* --- Retorno ao IDLE por quietude (só estados com QUIET_TIMEOUT) --- */
  function startQuietWatcher() {
    setInterval(function () {
      var now = Date.now();
      PERSONAS.forEach(function (persona) {
        var timeout = QUIET_TIMEOUT[state[persona]];
        if (timeout && now - lastChange[persona] > timeout) {
          setAvatarState(persona, 'idle', 'quiet-timeout');
        }
      });
    }, 1000);
  }

  /* --- Ligação aos eventos reais do app (sem tocar em App.js) --- */
  function bindRealEvents() {
    var input = $('#user-input');
    if (input) {
      input.addEventListener('input', function () {
        setAvatarState('nash', 'listening', 'user-typing');
      });
    }
    var form = $('#chat-form');
    if (form) {
      form.addEventListener('submit', function () {
        setAvatarState('nash', 'thinking', 'chat-submit');
      });
    }
    /* Resposta renderizada no chat → TALKING (a fala é a renderização, §4.5). */
    var messages = $('#messages');
    if (messages && 'MutationObserver' in window) {
      var observer = new MutationObserver(function (mutations) {
        var rendered = false;
        mutations.forEach(function (m) {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType === 1 && node.classList && node.classList.contains('nash-message')) rendered = true;
          });
        });
        if (rendered) setAvatarState('nash', 'talking', 'message-rendered');
      });
      observer.observe(messages, { childList: true });
    }
    /* Aba oculta → SLEEPING; aba visível → IDLE (§6, redução em 2º plano). */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        setAvatarState('nash', 'sleeping', 'tab-hidden');
        setAvatarState('fashionbat', 'sleeping', 'tab-hidden');
      } else {
        setAvatarState('nash', 'idle', 'tab-visible');
        setAvatarState('fashionbat', 'idle', 'tab-visible');
      }
    });
    /* Avatar fora da tela → SLEEPING; visível → IDLE (§6). */
    var strip = $('.avatar-strip');
    if (strip && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) {
            setAvatarState('nash', 'sleeping', 'avatar-offscreen');
            setAvatarState('fashionbat', 'sleeping', 'avatar-offscreen');
          } else if (document.visibilityState === 'visible') {
            setAvatarState('nash', 'idle', 'avatar-visible');
            setAvatarState('fashionbat', 'idle', 'avatar-visible');
          }
        });
      });
      io.observe(strip);
    }
    /* Toggle manual de animações (persistido). */
    var toggle = $('#avatar-animations-toggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = QUALITIES[(QUALITIES.indexOf(quality) + 1) % QUALITIES.length];
        applyQuality(next, { explicit: true });
      });
    }
  }

  function init() {
    initQuality();
    PERSONAS.forEach(function (persona) {
      inlineAvatar(persona);
      scheduleBlink(persona);
    });
    bindRealEvents();
    startQuietWatcher();
  }

  window.NashAvatar = {
    setAvatarState: setAvatarState,
    getAvatarState: getAvatarState,
    setQuality: function (next) { applyQuality(next, { explicit: true }); },
    getQuality: function () { return quality; },
    STATES: STATES
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
