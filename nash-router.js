/**
 * NASH 0.1 — Roteador híbrido gratuito — v3 (redundância local máxima)
 * -------------------------------------------
 * Objetivo: usar o MÁXIMO de IAs gratuitas viáveis, equilibrando por
 * força de cada provedor, para o Nash trabalhar com eficiência e ser
 * praticamente ilimitado — sem depender de um só fornecedor.
 *
 * Ideia (não é promessa de ilimitado — nenhum plano gratuito de nuvem
 * é ilimitado de verdade):
 *   - Local em cadeia — ilimitado em quantidade, privado, $0 por uso.
 *     Limitado pelo hardware: modelo pequeno e resposta mais simples.
 *     v3 tenta os locais nesta ordem e só depois vai para a nuvem:
 *     Ollama -> LM Studio -> Jan -> llama.cpp -> GPT4All -> WebLLM.
 *     Se um local falha, passa ao próximo sem parar o trabalho.
 *   - Kaggle Notebooks — segunda GPU gratuita sob demanda, além do
 *     Colab, desativada por padrão (URL configurável pelo usuário).
 *   - Gemini free (Google AI Studio) — contexto longo, boa qualidade.
 *     AGENT 0.1: o modelo não é mais fixo — o roteador descobre o
 *     flash estável que a chave pode usar (GET /v1beta/models) e
 *     guarda a escolha por 7 dias; sem isso, chaves novas davam
 *     HTTP 404 com o modelo fixo 'gemini-2.5-flash'.
 *   - Groq free — resposta rápida.
 *   - OpenRouter :free — reserva, vários modelos gratuitos.
 *   - Mistral Free mode — código e volume.
 *   - Cloudflare Workers AI — rápido/edge, sem cartão.
 *   - NVIDIA API catalog — modelos grandes, sem cartão.
 *   - Cohere trial key — RAG / chat com boa base para recuperação.
 *   - SambaNova Cloud — modelos grandes open-weight, plano gratuito.
 *   - Colab sob demanda — DESATIVADO por padrão. Só entra se o usuário
 *     ligar e informar a URL do endpoint. Sessão de até ~12h, sem
 *     persistência, não é servidor 24h.
 *
 * NÃO incluídos como gratuitos (ver HYBRID.md):
 *   - Cerebras — agora exige cartão.
 *   - GitHub Models — aposentado em julho de 2026.
 *   - Hugging Face Inference — usuário free sem créditos mensais.
 *
 * SEGURANÇA — LEIA:
 * - NUNCA coloque chave de API neste arquivo ou no repositório.
 * - Chaves são digitadas pelo usuário na interface e guardadas só no
 *   localStorage do navegador (chaves nash:key:<provedor>).
 * - Este arquivo não envia chaves para nenhum lugar além do provedor
 *   escolhido para aquela chamada. Erros nunca incluem a chave.
 *
 * Uso no navegador (GitHub Pages, arquivo estático):
 *   <script src="nash-router.js"></script>
 *   <script src="App.js"></script>
 *   // App.js chama: window.NashRouter.chat([{role:'user', content:'...'}])
 *
 * Uso em Node para teste:
 *   const Router = require('./nash-router.js');
 */

(function (global) {
  'use strict';

  var STORAGE_PREFIX = 'nash:';
  var USAGE_KEY = STORAGE_PREFIX + 'usage';
  var CONFIG_KEY = STORAGE_PREFIX + 'config';
  var KEY_PREFIX = STORAGE_PREFIX + 'key:';
  // Modelo do Gemini descoberto via GET /v1beta/models (ver
  // discoverGeminiModel): { model, at } em JSON. Cache de 7 dias.
  var GEMINI_MODEL_KEY = STORAGE_PREFIX + 'gemini-model';
  var GEMINI_MODEL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  // Fallback do Gemini quando a descoberta falha: 'gemini-3.5-flash-lite'.
  // O antigo 'gemini-2.5-flash' não está mais disponível para usuários
  // novos (HTTP 404 em 06/12/2026) — ver FIX-GEMINI-MODELOS.md.
  var GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
  var COOLDOWN_MS = 10 * 60 * 1000; // 10 minutos após 429/limite
  // Mistral sem créditos (HTTP 402): quando o Mistral devolve 402, o
  // agente marca aqui por 24h e o roteador o deixa por último na ordem
  // até os créditos voltarem. Ver AGENTE.md (executor 0.2).
  var MISTRAL_NO_CREDITS_KEY = STORAGE_PREFIX + 'mistral-no-credits';
  var MISTRAL_NO_CREDITS_TTL_MS = 24 * 60 * 60 * 1000;
  function setMistralNoCredits() { storeSet(MISTRAL_NO_CREDITS_KEY, String(Date.now())); }
  function clearMistralNoCredits() { storeRemove(MISTRAL_NO_CREDITS_KEY); }
  function isMistralNoCredits() {
    var at = parseInt(storeGet(MISTRAL_NO_CREDITS_KEY) || "0", 10);
    if (!at) return false;
    if (Date.now() - at > MISTRAL_NO_CREDITS_TTL_MS) { clearMistralNoCredits(); return false; }
    return true;
  }

  // Provedores que precisam de chave (Ollama não precisa; Colab só se o
  // túnel exigir, via cfg.apiKey — vazio por padrão).
  var KEYED_PROVIDERS = ['gemini', 'groq', 'openrouter', 'mistral', 'cloudflare', 'nvidia', 'cohere', 'sambanova'];

  // Modelos padrão são SUGESTÕES configuráveis. Nomes de modelo mudam
  // com frequência — confirme o nome atual no painel de cada provedor
  // antes de usar em produção. O usuário pode trocar em NashRouter.setConfig.
  var DEFAULT_CONFIG = {
    localFirst: false, // Resgate: nuvem configurada/sem chave primeiro; local só onde ele existe.
    ollama: {
      enabled: true,
      baseUrl: 'http://localhost:11434',
      model: 'llama3.2',
      timeoutMs: 8000
    },
    lmstudio: {
      enabled: true,
      baseUrl: 'http://localhost:1234',
      model: 'local-model',
      timeoutMs: 15000
    },
    jan: {
      enabled: true,
      baseUrl: 'http://localhost:1337',
      model: 'local-model',
      timeoutMs: 15000
    },
    llamacpp: {
      enabled: true,
      baseUrl: 'http://localhost:8080',
      model: 'local-model',
      timeoutMs: 15000
    },
    gpt4all: {
      enabled: true,
      baseUrl: 'http://localhost:4891',
      model: 'local-model',
      timeoutMs: 15000
    },
    webllm: {
      enabled: true,
      // Sem servidor: roda no navegador via WebGPU. Não há baseUrl.
      // O modelo é baixado para o navegador na primeira vez e fica em
      // cache. Desative (enabled:false) se o navegador não tiver WebGPU.
      model: 'Llama-3.2-3B-Instruct-q4f32_1-MLC',
      timeoutMs: 120000
    },
    gemini: {
      enabled: true,
      // Endpoint montado em tempo de execução com o modelo configurado.
      // Padrão = fallback atual; o modelo efetivo é descoberto (abaixo).
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 30000
    },
    groq: {
      enabled: true,
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'openai/gpt-oss-120b',
      timeoutMs: 30000
    },
    openrouter: {
      enabled: true,
      baseUrl: 'https://openrouter.ai/api/v1',
      // Modelo gratuito de exemplo — confirme a lista :free atual.
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      timeoutMs: 30000
    },
    mistral: {
      enabled: true,
      baseUrl: 'https://api.mistral.ai/v1',
      model: 'mistral-small-latest',
      timeoutMs: 30000
    },
    cloudflare: {
      enabled: true,
      // Workers AI OpenAI-compatível: o usuário preenche a URL completa
      // com o Account ID, ex.:
      // https://api.cloudflare.com/client/v4/accounts/SEU_ACCOUNT_ID/ai/v1
      // Sem baseUrl, o provedor é pulado. Sem cartão.
      baseUrl: '',
      model: '@cf/meta/llama-3-8b-instruct',
      timeoutMs: 30000
    },
    nvidia: {
      enabled: true,
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      model: 'meta/llama-3.3-70b-instruct',
      timeoutMs: 30000
    },
    cohere: {
      enabled: true,
      // Endpoint de compatibilidade OpenAI da Cohere.
      baseUrl: 'https://api.cohere.com/compatibility/v1',
      model: 'command-a-03-2025',
      timeoutMs: 30000
    },
    sambanova: {
      enabled: true,
      baseUrl: 'https://api.sambanova.ai/v1',
      model: 'Meta-Llama-3.3-70b-Instruct',
      timeoutMs: 30000
    },
    pollinations: {
      enabled: true,
      // Classic API: gratuita, sem cadastro e sem chave. Limite severo
      // por IP (1 resposta por vez, intervalo de 45s).
      // Modelo EXPLÍCITO obrigatório (2026-12-14): sem o campo model o
      // servidor resolve para um padrão quebrado e responde HTTP 400
      // "Invalid model or alias: openai/gpt-6-luna:classic" — foi o que
      // quebrou o chat no iPhone. Catálogo anônimo provado ao vivo em
      // 2026-12-14 (GET /models): só "openai-fast" (tier anonymous),
      // aliases "openai" e "gpt-oss". Ver POLLINATIONS_MODELS abaixo.
      baseUrl: 'https://text.pollinations.ai',
      model: 'openai-fast',
      timeoutMs: 60000
    },
    colab: {
      enabled: false, // DESATIVADO por padrão, por decisão de segurança.
      baseUrl: '', // ex.: https://SEU-ENDERECO.ngrok-free.app/v1 — só o usuário preenche
      model: 'llama3.2',
      timeoutMs: 30000
    },
    kaggle: {
      enabled: false, // DESATIVADO por padrão. Segunda GPU gratuita sob demanda.
      baseUrl: '', // ex.: https://SEU-ENDPOINT-kaggle/v1 — só o usuário preenche
      model: 'local-model',
      timeoutMs: 30000
    }
  };

  // ---------- utilidades seguras (sem localStorage quebrar em Node/teste) ----------

  function safeStorage() {
    try {
      if (typeof global.localStorage !== 'undefined') return global.localStorage;
    } catch (e) { /* sem storage disponível */ }
    return null;
  }

  function storeGet(key) {
    var s = safeStorage();
    if (!s) return null;
    try { return s.getItem(key); } catch (e) { return null; }
  }

  function storeSet(key, value) {
    var s = safeStorage();
    if (!s) return;
    try { s.setItem(key, value); } catch (e) { /* storage cheio/bloqueado: segue sem salvar */ }
  }

  function storeRemove(key) {
    var s = safeStorage();
    if (!s) return;
    try { s.removeItem(key); } catch (e) { /* storage bloqueado: segue */ }
  }

  function todayKey() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeConfig(base, override) {
    var out = clone(base);
    if (!override) return out;
    Object.keys(override).forEach(function (k) {
      if (out[k] && typeof override[k] === 'object' && override[k] !== null) {
        out[k] = Object.assign({}, out[k], override[k]);
      } else if (override[k] !== undefined) {
        out[k] = override[k];
      }
    });
    return out;
  }

  function getConfig() {
    var saved = null;
    try { saved = JSON.parse(storeGet(CONFIG_KEY) || 'null'); } catch (e) { saved = null; }
    return mergeConfig(DEFAULT_CONFIG, saved);
  }

  function setConfig(patch) {
    var current = getConfig();
    var next = mergeConfig(current, patch || {});
    storeSet(CONFIG_KEY, JSON.stringify(next));
    return clone(next);
  }

  function getKey(provider) {
    return storeGet(KEY_PREFIX + provider) || '';
  }

  function setKey(provider, key) {
    if (!provider) throw new Error('Provedor inválido.');
    if (typeof key !== 'string') throw new Error('Chave inválida.');
    // Guarda só no navegador do usuário. Nunca vai para o repositório.
    storeSet(KEY_PREFIX + provider, key.trim());
    return true;
  }

  function clearKeys() {
    KEYED_PROVIDERS.forEach(function (p) {
      var s = safeStorage();
      if (s) { try { s.removeItem(KEY_PREFIX + p); } catch (e) {} }
    });
  }

  // ---------- uso diário (localStorage, sem enviar nada para fora) ----------

  function emptyUsage() {
    var providers = {};
    var all = ['ollama', 'lmstudio', 'jan', 'llamacpp', 'gpt4all', 'webllm', 'gemini', 'groq', 'openrouter', 'mistral', 'cloudflare', 'nvidia', 'cohere', 'sambanova', 'pollinations', 'colab', 'kaggle'];
    all.forEach(function (p) {
      providers[p] = { requests: 0, estTokens: 0, errors: 0, last429At: 0 };
    });
    return { date: todayKey(), providers: providers };
  }

  function getUsage() {
    var usage = emptyUsage();
    try {
      var saved = JSON.parse(storeGet(USAGE_KEY) || 'null');
      if (saved && saved.date === usage.date && saved.providers) {
        // Completa provedores novos que não existiam no registro salvo.
        Object.keys(usage.providers).forEach(function (p) {
          if (!saved.providers[p]) saved.providers[p] = usage.providers[p];
        });
        return saved;
      }
    } catch (e) {}
    return usage;
  }

  function saveUsage(usage) {
    storeSet(USAGE_KEY, JSON.stringify(usage));
  }

  function recordUsage(provider, estTokens, ok, is429) {
    var usage = getUsage();
    if (!usage.providers[provider]) usage.providers[provider] = { requests: 0, estTokens: 0, errors: 0, last429At: 0 };
    usage.providers[provider].requests += 1;
    usage.providers[provider].estTokens += (estTokens || 0);
    if (!ok) usage.providers[provider].errors += 1;
    if (is429) usage.providers[provider].last429At = Date.now();
    saveUsage(usage);
    return usage;
  }

  function isCoolingDown(provider) {
    var usage = getUsage();
    var entry = usage.providers[provider];
    if (!entry || !entry.last429At) return false;
    return (Date.now() - entry.last429At) < COOLDOWN_MS;
  }

  // ---------- health / circuit breaker (persistido no aparelho) ----------
  // CORE fallback 2026-12-29: quota (402/429) abre o circuito pelo
  // Retry-After do provedor (sem esperar bloqueando a tela e sem
  // insistir contra o limite); 5xx/rede abre após 3 falhas seguidas
  // com backoff. Sucesso fecha. Nada disso cria conta, rotaciona
  // chave ou contorna limite: só evita chamada inútil e cai para o
  // próximo provedor JÁ configurado.
  var HEALTH_KEY = STORAGE_PREFIX + 'provider-health:v1';
  var CIRCUIT_FAILURE_THRESHOLD = 3;
  var CIRCUIT_BASE_MS = 60 * 1000;
  var CIRCUIT_MAX_MS = 10 * 60 * 1000;
  var QUOTA_CIRCUIT_MAX_MS = 24 * 60 * 60 * 1000;

  function parseRetryAfter(value, nowMs) {
    if (value === null || value === undefined || value === '') return null;
    var text = String(value).trim();
    if (/^\d+$/.test(text)) return parseInt(text, 10);
    var at = Date.parse(text);
    if (!isNaN(at)) {
      var diff = Math.ceil((at - (nowMs || Date.now())) / 1000);
      return diff > 0 ? diff : 0;
    }
    return null;
  }

  function getProviderHealth() {
    try {
      var parsed = JSON.parse(storeGet(HEALTH_KEY) || 'null');
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (e) {}
    return {};
  }

  function saveProviderHealth(health) {
    storeSet(HEALTH_KEY, JSON.stringify(health || {}));
  }

  function isCircuitOpen(provider, nowMs) {
    var entry = getProviderHealth()[provider];
    if (!entry || !entry.openUntil) return false;
    return entry.openUntil > (nowMs || Date.now());
  }

  function recordProviderSuccess(provider) {
    var health = getProviderHealth();
    if (health[provider]) {
      delete health[provider];
      saveProviderHealth(health);
    }
  }

  function recordProviderFailure(provider, err) {
    var now = Date.now();
    var health = getProviderHealth();
    var entry = health[provider] || { failures: 0, openUntil: 0, lastStatus: null, lastReason: null };
    var status = err && err.status ? err.status : null;
    var kind = errorKind(status, err && err.message);
    var retryAfterSeconds = err && err.retryAfterSeconds !== undefined && err.retryAfterSeconds !== null
      ? err.retryAfterSeconds
      : parseRetryAfter(err && err.retryAfter, now);
    entry.failures = (entry.failures || 0) + 1;
    entry.lastStatus = status;
    entry.lastReason = kind;
    entry.lastFailureAt = now;
    if (status === 402 || status === 429 || kind === 'rate_limited') {
      var waitMs = retryAfterSeconds !== null && retryAfterSeconds !== undefined
        ? Math.min(retryAfterSeconds * 1000, QUOTA_CIRCUIT_MAX_MS)
        : COOLDOWN_MS;
      entry.openUntil = now + Math.max(waitMs, 1000);
      entry.retryAfterSeconds = retryAfterSeconds;
    } else if (status === 401 || status === 403) {
      entry.openUntil = now + COOLDOWN_MS;
    } else if (entry.failures >= CIRCUIT_FAILURE_THRESHOLD) {
      var backoff = CIRCUIT_BASE_MS * Math.pow(2, entry.failures - CIRCUIT_FAILURE_THRESHOLD);
      entry.openUntil = now + Math.min(backoff, CIRCUIT_MAX_MS);
    }
    health[provider] = entry;
    saveProviderHealth(health);
    return entry;
  }

  function resetProviderHealth(provider) {
    if (!provider) { storeRemove(HEALTH_KEY); return; }
    var health = getProviderHealth();
    delete health[provider];
    saveProviderHealth(health);
  }

  function blockedProviders(nowMs) {
    var now = nowMs || Date.now();
    var health = getProviderHealth();
    return Object.keys(health).filter(function (name) {
      return health[name] && health[name].openUntil > now;
    }).map(function (name) {
      var entry = health[name];
      return {
        provider: name, ok: false, reason: 'circuit_open',
        status: entry.lastStatus || null,
        retryAfter: String(Math.max(0, Math.ceil((entry.openUntil - now) / 1000))),
        retryAfterSeconds: Math.max(0, Math.ceil((entry.openUntil - now) / 1000)),
        message: 'provedor em pausa (quota/limite ou falhas seguidas)'
      };
    });
  }

  function httpError(res) {
    var err = new Error('HTTP ' + res.status);
    err.status = res.status;
    try { err.retryAfter = res.headers.get('Retry-After'); } catch (e) {}
    err.retryAfterSeconds = parseRetryAfter(err.retryAfter);
    return err;
  }

  // ---------- classificação da tarefa (por força, não só por tamanho) ----------

  function estimateTokens(text) {
    // Estimativa grosseira para roteamento: ~4 caracteres por token.
    // Não é contagem exata do modelo — serve só para escolher a rota.
    return Math.ceil((text || '').length / 4);
  }

  function totalChars(messages) {
    return (messages || []).reduce(function (acc, m) {
      return acc + ((m && m.content) ? String(m.content).length : 0);
    }, 0);
  }

  /**
   * Classifica a tarefa para escolher a rota mais forte/barata que caiba.
   * kind: 'simple' | 'code' | 'fast' | 'long' | 'rag' | 'large' | 'heavy'
   */
  function classify(messages) {
    var chars = totalChars(messages);
    var last = '';
    if (messages && messages.length) {
      var lastMsg = messages[messages.length - 1];
      last = lastMsg && lastMsg.content ? String(lastMsg.content) : '';
    }
    var estTokens = estimateTokens(messages.map(function (m) { return m.content || ''; }).join('\n'));

    var codeRe = /```|c[oó]digo|programa|fun[cç][aã]o|debug|stack trace|python|javascript|typescript|\bSQL\b|html|css|corrija.*c[oó]digo|erro.*c[oó]digo/i;
    var ragRe = /pesquise|busque|documento|resuma.*documento|cite.*fonte|fontes|compare.*documentos|o que diz|segundo o texto|\bRAG\b/i;
    var largeRe = /arquitetura|tese|disserta|planeje|planejar|estrat[eé]gia|explique em detalhe|an[aá]lise profunda|racioc[ií]nio/i;
    var heavyRe = /analise|análise|planeje|planejar|explique em detalhe|resuma.*(longo|documento|texto grande)|pesquisa|tese|arquitetura|debug|erro.*código/i;

    if (chars > 8000 || estTokens > 2000) {
      return { kind: 'long', totalChars: chars, estTokens: estTokens, reason: 'Contexto longo: precisa de janela grande.' };
    }
    if (ragRe.test(last)) {
      return { kind: 'rag', totalChars: chars, estTokens: estTokens, reason: 'Precisa de base em documentos/fontes: prioriza RAG.' };
    }
    if (codeRe.test(last)) {
      return { kind: 'code', totalChars: chars, estTokens: estTokens, reason: 'Código: prioriza modelo forte em código e volume.' };
    }
    if (largeRe.test(last) || chars > 4000) {
      return { kind: 'large', totalChars: chars, estTokens: estTokens, reason: 'Tarefa grande/complexa: precisa de modelo grande.' };
    }
    if (heavyRe.test(last) || chars > 1200) {
      return { kind: 'heavy', totalChars: chars, estTokens: estTokens, reason: 'Tarefa complexa/longa: precisa de modelo mais forte.' };
    }
    if (chars < 400) {
      return { kind: 'simple', totalChars: chars, estTokens: estTokens, reason: 'Mensagem curta e simples: cabe no modelo local.' };
    }
    return { kind: 'fast', totalChars: chars, estTokens: estTokens, reason: 'Mensagem média: prioriza resposta rápida.' };
  }

  /**
   * Ordem de provedores por tipo de tarefa — por FORÇA, não só por ordem fixa.
   *   simple → local primeiro (ilimitado, privado)
   *   code   → Mistral / Groq (código e volume)
   *   long   → Gemini (contexto longo)
   *   rag    → Cohere (base para recuperação) + Gemini
   *   large  → NVIDIA (modelos grandes) + Gemini
   *   fast   → Cloudflare / Groq (rápido/edge)
   *   heavy  → Colab (só se ligado) + Gemini / NVIDIA / Groq
   * Colab só entra se estiver ativado E com baseUrl preenchida.
   */
  // Ordem local fixa da v3: Ollama -> LM Studio -> Jan -> llama.cpp
  // -> GPT4All -> WebLLM. Locais primeiro, sempre que habilitados.
  // Só depois vem a nuvem gratuita, ordenada por força da tarefa (v2).
  // localFirst pode ser desligado em setConfig({ localFirst: false })
  // para voltar ao roteamento por força com local misturado à nuvem.
  var LOCAL_ORDER = ['ollama', 'lmstudio', 'jan', 'llamacpp', 'gpt4all', 'webllm'];

  function orderFor(classification, config) {
    var kind = classification && classification.kind ? classification.kind : 'simple';
    var colabOn = !!(config.colab && config.colab.enabled && config.colab.baseUrl);
    var kaggleOn = !!(config.kaggle && config.kaggle.enabled && config.kaggle.baseUrl);
    var localFirst = config.localFirst === true;
    // Decisão do dono (2026-12-16): Gemini é a BASE das respostas do
    // chat em qualquer tipo de pedido. Sem chave do Gemini salva (ou
    // com ele em cooldown/falha), os demais com chave vêm depois e a
    // Pollinations sem chave é só RESERVA (ver noKey abaixo).
    var cloudOrders = {
      simple: ['gemini', 'cloudflare', 'groq', 'mistral', 'openrouter', 'nvidia', 'cohere', 'sambanova'],
      code: ['gemini', 'mistral', 'groq', 'nvidia', 'openrouter', 'cohere', 'cloudflare', 'sambanova'],
      fast: ['gemini', 'cloudflare', 'groq', 'mistral', 'openrouter', 'nvidia', 'cohere', 'sambanova'],
      long: ['gemini', 'nvidia', 'openrouter', 'groq', 'mistral', 'cohere', 'cloudflare', 'sambanova'],
      rag: ['gemini', 'cohere', 'nvidia', 'openrouter', 'groq', 'mistral', 'cloudflare', 'sambanova'],
      large: ['gemini'].concat(colabOn ? ['colab'] : []).concat(kaggleOn ? ['kaggle'] : []).concat(['nvidia', 'groq', 'mistral', 'openrouter', 'cohere', 'cloudflare', 'sambanova']),
      heavy: ['gemini'].concat(colabOn ? ['colab'] : []).concat(kaggleOn ? ['kaggle'] : []).concat(['nvidia', 'groq', 'mistral', 'openrouter', 'cohere', 'cloudflare', 'sambanova'])
    };
    var cloud = (cloudOrders[kind] || cloudOrders.simple).slice();
    if (isMistralNoCredits()) {
      var mi = cloud.indexOf('mistral');
      if (mi !== -1) { cloud.splice(mi, 1); cloud.push('mistral'); }
    }
    if (colabOn && cloud.indexOf('colab') === -1) cloud.push('colab');
    if (kaggleOn && cloud.indexOf('kaggle') === -1) cloud.push('kaggle');

    function pageHostname() {
      try {
        return String((global.location && global.location.hostname) || '').toLowerCase();
      } catch (e) { return ''; }
    }
    function isLoopbackHost(host) {
      return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    }
    function providerUsable(name) {
      var cfg = config[name];
      if (!cfg || !cfg.enabled) return false;
      if ((name === 'colab' || name === 'kaggle' || name === 'cloudflare') && !cfg.baseUrl) return false;
      if (KEYED_PROVIDERS.indexOf(name) !== -1 && !getKey(name)) return false;
      if (isCoolingDown(name)) return false;
      if (isCircuitOpen(name)) return false;
      if (LOCAL_ORDER.indexOf(name) !== -1) {
        if (name === 'webllm') {
          return typeof navigator !== 'undefined' && !!navigator.gpu &&
            !!(global.WebLLM && global.WebLLM.CreateMLCEngine);
        }
        var host = '';
        try { host = new URL(cfg.baseUrl).hostname.toLowerCase(); } catch (e) { return false; }
        // Num PWA publicado (ex.: GitHub Pages no iPhone), localhost é o
        // próprio telefone e não há Ollama/LM Studio/etc. escutando.
        // Não gastar 8-15s por provedor impossível antes da nuvem.
        if (isLoopbackHost(host) && !isLoopbackHost(pageHostname())) return false;
      }
      return true;
    }

    var usableCloud = cloud.filter(providerUsable);
    var usableLocal = LOCAL_ORDER.filter(providerUsable);
    var noKey = providerUsable('pollinations') ? ['pollinations'] : [];
    // Gemini (base) e demais chaves vêm antes da Pollinations (reserva).
    // Local só vem primeiro se ele pediu E o provedor local é alcançável.
    var ordered = localFirst
      ? usableLocal.concat(usableCloud, noKey)
      : usableCloud.concat(noKey, usableLocal);
    // Prioridade configurável (config.providerPriority): nomes
    // listados vêm primeiro, na ordem dada; os demais mantêm a
    // ordem por força. Só reordena provedor já utilizável/configurado.
    if (Array.isArray(config.providerPriority) && config.providerPriority.length) {
      var rank = {};
      config.providerPriority.forEach(function (name, i) { rank[name] = i; });
      ordered = ordered.slice().sort(function (a, b) {
        var ra = rank[a] === undefined ? 1000 + ordered.indexOf(a) : rank[a];
        var rb = rank[b] === undefined ? 1000 + ordered.indexOf(b) : rank[b];
        return ra - rb;
      });
    }
    return ordered;
  }

  // ---------- fetch com timeout ----------

  function fetchWithTimeout(url, options, timeoutMs) {
    var controller = null;
    var signal = null;
    var timer = null;
    if (typeof AbortController !== 'undefined') {
      controller = new AbortController();
      signal = controller.signal;
      timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, timeoutMs || 30000);
    }
    var opts = Object.assign({}, options || {});
    if (signal) opts.signal = signal;
    // Limpa o timer ao resolver/rejeitar, para não manter o processo
    // vivo à toa (em Node) nem disparar abort após sucesso.
    return fetch(url, opts).then(
      function (res) { if (timer) clearTimeout(timer); return res; },
      function (err) { if (timer) clearTimeout(timer); throw err; }
    );
  }

  function errorKind(status, message) {
    var msg = String(message || '');
    if (status === 429) return 'rate_limited';
    if (status === 402) return 'no_credits';
    if (status === 401 || status === 403) return 'auth';
    if (status && status >= 500) return 'server';
    if (/quota|rate limit|too many|429/i.test(msg)) return 'rate_limited';
    if (/abort|timeout|network|fetch failed|failed to fetch/i.test(msg)) return 'network';
    return 'unknown';
  }

  // ---------- adaptadores por provedor ----------

  function toOpenAI(messages) {
    return (messages || []).map(function (m) {
      var role = m.role === 'assistant' || m.role === 'system' ? m.role : 'user';
      return { role: role, content: String(m.content || '') };
    });
  }

  function callOpenAICompatible(cfg, key, messages) {
    var url = String(cfg.baseUrl || '').replace(/\/$/, '') + '/chat/completions';
    var headers = { 'Content-Type': 'application/json' };
    // Servidores locais não precisam de chave: não envia Bearer vazio,
    // que alguns servidores rejeitam com 401.
    if (key) headers.Authorization = 'Bearer ' + key;
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model: cfg.model,
        messages: toOpenAI(messages),
        temperature: 0.7
      })
    }, cfg.timeoutMs || 30000).then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (json) {
      var text = json && json.choices && json.choices[0] && json.choices[0].message
        ? String(json.choices[0].message.content || '').trim()
        : '';
      if (!text) throw new Error('Resposta vazia do provedor.');
      return text;
    });
  }

  function callOllama(cfg, messages) {
    // Ollama local não precisa de chave. Endpoint nativo /api/chat.
    var url = String(cfg.baseUrl || 'http://localhost:11434').replace(/\/$/, '') + '/api/chat';
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: toOpenAI(messages),
        stream: false
      })
    }, cfg.timeoutMs || 8000).then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (json) {
      var text = json && json.message ? String(json.message.content || '').trim() : '';
      if (!text) throw new Error('Resposta vazia do Ollama local.');
      return text;
    });
  }

  // ---------- descoberta de modelo do Gemini (AGENT 0.1) ----------
  //
  // Problema real (05/12/2026): o roteador fixava o modelo
  // 'gemini-2.5-flash' e o Google devolvia HTTP 404 com a chave nova
  // do AI Studio — o nome do modelo disponível para aquela chave e
  // conta muda com o tempo. Em vez de adivinhar o nome, o roteador
  // agora pergunta ao próprio Google quais modelos a chave pode usar
  // (GET /v1beta/models) e escolhe um flash estável. A escolha fica
  // em cache no navegador por 7 dias (nash:gemini-model).
  //
  // Regras de escolha (pickGeminiModel): só modelos com 'flash' no
  // nome; NUNCA experimental/-exp/-preview; prefere flash estável
  // (não-lite) da geração mais nova; flash-lite só se não houver
  // outro flash. Se a lista não trouxer nenhum flash, volta null e
  // quem chamou usa o modelo configurado como fallback.

  function stripModelsPrefix(name) {
    return String(name || '').replace(/^models\//, '');
  }

  function geminiVersionOf(name) {
    var m = /gemini-(\d+)\.(\d+)/.exec(String(name || ''));
    if (!m) return 0;
    return parseInt(m[1], 10) * 100 + parseInt(m[2], 10);
  }

  // Pura e testável: recebe a lista de modelos (strings ou objetos
  // {name, supportedGenerationMethods}) e devolve a LISTA ordenada de
  // candidatos (não-lite primeiro, geração mais nova primeiro; lite
  // depois). Lista vazia quando nenhum flash estável existe.
  function pickGeminiModels(models) {
    var list = (models || []).map(function (entry) {
      if (typeof entry === 'string') return { name: entry, methods: null };
      return { name: entry && entry.name, methods: entry && entry.supportedGenerationMethods };
    }).filter(function (entry) {
      var name = stripModelsPrefix(entry.name);
      if (!name || name.indexOf('flash') === -1) return false;
      // Nunca experimental / prévia.
      if (/(^|-)exp(-|$)|preview/i.test(name)) return false;
      // Modelos de áudio (tts) e de imagem não respondem chat de texto:
      // fora da lista, para não gastar tentativas à toa.
      if (/tts|image/i.test(name)) return false;
      // Só modelos que geram conteúdo (quando a API informa o campo).
      if (entry.methods && entry.methods.indexOf('generateContent') === -1) return false;
      return true;
    });
    list.sort(function (a, b) {
      var na = stripModelsPrefix(a.name);
      var nb = stripModelsPrefix(b.name);
      var liteA = na.indexOf('lite') !== -1 ? 1 : 0;
      var liteB = nb.indexOf('lite') !== -1 ? 1 : 0;
      if (liteA !== liteB) return liteA - liteB; // estável antes de lite
      var va = geminiVersionOf(na);
      var vb = geminiVersionOf(nb);
      if (va !== vb) return vb - va; // geração mais nova primeiro
      if (na < nb) return -1;
      if (na > nb) return 1;
      return 0;
    });
    return list.map(function (entry) { return stripModelsPrefix(entry.name); });
  }

  // Compatibilidade: o modelo escolhido é o 1º candidato da lista,
  // ou null quando nenhum flash estável existe na lista.
  function pickGeminiModel(models) {
    var candidates = pickGeminiModels(models);
    return candidates.length ? candidates[0] : null;
  }

  // Último erro da descoberta (só texto, nunca a chave). Serve para
  // o diagnóstico mostrar o motivo real quando a lista falha.
  var lastGeminiDiscoveryError = null;

  function readCachedGeminiModel() {
    try {
      var raw = storeGet(GEMINI_MODEL_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.model || !parsed.at) return null;
      if (Date.now() - parsed.at > GEMINI_MODEL_TTL_MS) return null;
      return parsed.model;
    } catch (e) {
      return null;
    }
  }

  function saveCachedGeminiModel(model) {
    try {
      storeSet(GEMINI_MODEL_KEY, JSON.stringify({ model: model, at: Date.now() }));
    } catch (e) { /* sem storage: segue sem cache */ }
  }

  // Pergunta ao Google os modelos que esta chave pode usar e monta a
  // lista ordenada de candidatos flash. Resolve { model, models, source }
  // onde 'model' é o 1º candidato e source é 'discovered' ou 'fallback'.
  // Nunca rejeita por falta de modelo: se a lista falhar, usa o modelo
  // configurado como único candidato e guarda o erro real em
  // lastGeminiDiscoveryError (ex.: 'HTTP 404').
  function discoverGeminiModel(key, opts) {
    opts = opts || {};
    var fallback = opts.fallback || GEMINI_FALLBACK_MODEL;
    var url = 'https://generativelanguage.googleapis.com/v1beta/models' +
      '?key=' + encodeURIComponent(key) + '&pageSize=100';
    return fetchWithTimeout(url, { method: 'GET' }, opts.timeoutMs || 15000)
      .then(function (res) {
        if (!res.ok) throw httpError(res);
        return res.json();
      })
      .then(function (json) {
        var candidates = pickGeminiModels(json && json.models);
        if (!candidates.length) {
          lastGeminiDiscoveryError = 'Nenhum modelo flash disponível para esta chave.';
          return { model: fallback, models: [fallback], source: 'fallback' };
        }
        lastGeminiDiscoveryError = null;
        saveCachedGeminiModel(candidates[0]);
        return { model: candidates[0], models: candidates, source: 'discovered' };
      })
      .catch(function (err) {
        lastGeminiDiscoveryError = err && err.status
          ? 'HTTP ' + err.status
          : (err && err.message ? String(err.message) : 'erro desconhecido');
        return { model: fallback, models: [fallback], source: 'fallback' };
      });
  }

  // Modelo efetivo do Gemini para esta chamada: cache válido primeiro,
  // senão descobre na hora; se a descoberta falhar, o configurado.
  // opts.force=true ignora o cache e descobre de novo.
  function resolveGeminiModel(cfg, key, opts) {
    opts = opts || {};
    var fallback = (cfg && cfg.model) || GEMINI_FALLBACK_MODEL;
    if (!opts.force) {
      var cached = readCachedGeminiModel();
      if (cached) {
        // Cache vale como 1º candidato (a preferência salva); se ele
        // falhar na chamada, o callGemini força uma nova descoberta.
        return Promise.resolve({ model: cached, models: [cached], source: 'discovered', cached: true });
      }
    }
    return discoverGeminiModel(key, { fallback: fallback });
  }

  // Último modelo do Gemini realmente usado numa chamada bem-sucedida
  // ou tentada, e como ele foi escolhido. O chat() e o diagnóstico
  // leem daqui para mostrar o modelo de verdade, não o configurado.
  var geminiModelInfo = { model: null, source: null, discoveryError: null };

  function getGeminiModelInfo() {
    return {
      model: geminiModelInfo.model,
      source: geminiModelInfo.source,
      discoveryError: lastGeminiDiscoveryError
    };
  }

  function callGemini(cfg, key, messages) {
    // Gemini usa formato próprio (contents/parts), não OpenAI.
    // A chave vai como parâmetro ?key= na URL, NÃO no header
    // 'x-goog-api-key': chaves novas do Google AI Studio (formato 'AQ.')
    // devolvem 404 de corpo vazio quando a chave vai só no header.
    // Com ?key=, a mesma chave funciona (ver FIX-DIAGNOSTICO.md).
    //
    // O modelo NÃO é mais fixo: resolveGeminiModel descobre o flash
    // estável que esta chave pode usar (cache de 7 dias) e só usa o
    // modelo configurado quando a descoberta falha. O modelo usado
    // fica em geminiModelInfo para o chat e o diagnóstico mostrarem.
    var systemText = (messages || []).filter(function (m) {
      return m && m.role === 'system' && String(m.content || '').trim();
    }).map(function (m) { return String(m.content).trim(); }).join('\n\n');
    var contents = [];
    (messages || []).forEach(function (m) {
      if (!m || m.role === 'system') return;
      var text = String(m.content || '').trim();
      if (!text) return;
      var role = m.role === 'assistant' ? 'model' : 'user';
      // Gemini espera começar pelo usuário; saudação fixa da UI não é
      // turno real da conversa e não pode abrir contents como model.
      if (!contents.length && role === 'model') return;
      var last = contents[contents.length - 1];
      if (last && last.role === role) {
        last.parts[0].text += '\n\n' + text;
      } else {
        contents.push({ role: role, parts: [{ text: text }] });
      }
    });
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: 'Olá' }] });

    // Uma tentativa num modelo específico.
    function tryGeminiModel(model) {
      var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) +
        ':generateContent?key=' + encodeURIComponent(key);
      return fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(systemText
          ? { systemInstruction: { parts: [{ text: systemText }] }, contents: contents }
          : { contents: contents })
      }, cfg.timeoutMs || 30000).then(function (res) {
        if (!res.ok) throw httpError(res);
        return res.json();
      }).then(function (json) {
        var parts = json && json.candidates && json.candidates[0] &&
          json.candidates[0].content && json.candidates[0].content.parts;
        var text = parts ? parts.map(function (p) { return p.text || ''; }).join('').trim() : '';
        if (!text) throw new Error('Resposta vazia do Gemini.');
        return text;
      });
    }

    // Tenta os candidatos em ordem: qualquer falha — HTTP
    // (404/429/503/5xx), rede ou abort/timeout — passa ao próximo.
    // Motivo (06/12/2026): o flash mais novo pode estar fora do ar ou
    // sobrecarregado enquanto um flash-lite responde na hora; antes o
    // roteador tentava um modelo só e caía no modo local.
    // A lista real da API é longa (muitos flash não-lite antes dos
    // lite), então a rodada de tentativas é: até 3 não-lite + até 2
    // lite, nessa ordem — senão o lite que funciona nunca é alcançado.
    function tryGeminiCandidates(resolved, alreadyTried) {
      var all = (resolved.models && resolved.models.length
        ? resolved.models : [resolved.model]).filter(function (m) {
        return m && alreadyTried.indexOf(m) === -1;
      });
      var candidates = all.filter(function (m) { return m.indexOf('lite') === -1; }).slice(0, 3)
        .concat(all.filter(function (m) { return m.indexOf('lite') !== -1; }).slice(0, 2));
      var lastErr = null;
      var chain = Promise.resolve(null);
      candidates.forEach(function (model) {
        chain = chain.then(function (done) {
          if (done !== null) return done;
          alreadyTried.push(model);
          geminiModelInfo = {
            model: model,
            source: resolved.source,
            discoveryError: lastGeminiDiscoveryError
          };
          return tryGeminiModel(model).then(function (text) {
            // Funcionou: este vira a preferência salva no cache.
            saveCachedGeminiModel(model);
            geminiModelInfo = {
              model: model,
              source: resolved.source,
              discoveryError: lastGeminiDiscoveryError
            };
            return text;
          }).catch(function (err) {
            lastErr = err;
            return null;
          });
        });
      });
      return chain.then(function (done) {
        if (done !== null) return done;
        throw lastErr || new Error('Nenhum modelo Gemini disponível.');
      });
    }

    return resolveGeminiModel(cfg, key).then(function (resolved) {
      var tried = [];
      return tryGeminiCandidates(resolved, tried).catch(function (err) {
        // Cache era o único candidato e falhou: descobre a lista de
        // verdade uma vez e tenta os modelos ainda não tentados.
        if (!resolved.cached) throw err;
        return resolveGeminiModel(cfg, key, { force: true }).then(function (fresh) {
          return tryGeminiCandidates(fresh, tried);
        });
      });
    });
  }

  // WebLLM: roda no navegador via WebGPU, sem servidor local.
  // Sem @mlc-ai/web-llm instalado e sem WebGPU, falha rápido para o
  // próximo provedor — nunca trava a cadeia.
  function callWebLLM(cfg, messages) {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      return Promise.reject(new Error('WebLLM indisponível: sem WebGPU neste ambiente.'));
    }
    var model = cfg.model || 'Llama-3.2-3B-Instruct-q4f32_1-MLC';
    return Promise.resolve().then(function () {
      if (global.WebLLM && global.WebLLM.CreateMLCEngine) return global.WebLLM;
      if (typeof importScripts === 'function') throw new Error('WebLLM não carregado.');
      // Import dinâmico só funciona em módulo/ESM; em script clássico
      // falha de forma controlada e o roteador segue para a nuvem.
      return Function('return import("@mlc-ai/web-llm")')();
    }).then(function (webllm) {
      var engine = webllm.CreateMLCEngine ? webllm.CreateMLCEngine(model) : null;
      return Promise.resolve(engine).then(function (eng) {
        var p = eng.chat.completions.create({ messages: toOpenAI(messages) });
        return Promise.resolve(p).then(function (res) {
          var text = res && res.choices && res.choices[0] && res.choices[0].message
            ? String(res.choices[0].message.content || '').trim() : '';
          if (!text) throw new Error('Resposta vazia do WebLLM.');
          return text;
        });
      });
    });
  }

  // Endpoint genérico OpenAI-compatível para GPUs sob demanda
  // (Colab e Kaggle): URL informada pelo usuário, chave opcional.
  function callOnDemand(cfg, messages, label) {
    var key = (cfg.apiKey || '').trim();
    var url = String(cfg.baseUrl || '').replace(/\/$/, '') + '/chat/completions';
    var headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ model: cfg.model, messages: toOpenAI(messages), temperature: 0.7 })
    }, cfg.timeoutMs || 30000).then(function (res) {
      if (!res.ok) throw httpError(res);
      return res.json();
    }).then(function (json) {
      var text = json && json.choices && json.choices[0] && json.choices[0].message
        ? String(json.choices[0].message.content || '').trim() : '';
      if (!text) throw new Error('Resposta vazia de ' + (label || 'endpoint sob demanda') + '.');
      return text;
    });
  }

  // Modelos de texto válidos SEM chave na Classic API, provados ao vivo
  // em 2026-12-14 contra https://text.pollinations.ai/models (catálogo
  // anônimo) + chamada real. Se o provedor renomear de novo, o fallback
  // abaixo tenta o próximo em vez de mostrar erro cru ao usuário.
  var POLLINATIONS_MODELS = ['openai-fast', 'openai', 'gpt-oss'];
  // Valores que já foram padrão/config salva e hoje são inválidos:
  // nunca enviar (config antiga no aparelho pode trazê-los de volta).
  var POLLINATIONS_INVALID_MODELS = ['pollinations-classic', 'openai/gpt-6-luna:classic', ''];

  function pollinationsCandidates(cfg) {
    var configured = cfg && typeof cfg.model === 'string' ? cfg.model.trim() : '';
    var list = [];
    if (configured && POLLINATIONS_INVALID_MODELS.indexOf(configured) === -1) list.push(configured);
    POLLINATIONS_MODELS.forEach(function (m) { if (list.indexOf(m) === -1) list.push(m); });
    return list;
  }

  // Erro curto e humano: nada de JSON cru na tela do usuário.
  function pollinationsError(status, body) {
    var msg;
    if (status === 402 || status === 429) msg = 'limite gratuito atingido, aguarde alguns segundos e envie de novo';
    else if (status === 503) msg = 'provedor gratuito lotado agora, tente de novo em instantes';
    else if (status === 400) msg = 'o provedor recusou o pedido (modelo indisponível)';
    else msg = 'provedor respondeu HTTP ' + status;
    var err = new Error(msg);
    err.status = status;
    err.invalidModel = status === 400 && /invalid model/i.test(String(body || ''));
    return err;
  }

  // Resolve { text, model } com o modelo que de fato respondeu.
  // Rota: POST /openai (OpenAI-compatível). Provado ao vivo em
  // 2026-12-14: POST na raiz "/" ignora o model e responde 400
  // (padrão quebrado do servidor); POST /openai com model
  // "openai-fast" responde 200 sem chave, tier anonymous.
  // O provedor estava inconsistente entre backends nessa noite
  // (mesma chamada válida alternando 200/400/402/503), então em
  // 400 de modelo inválido tentamos os candidatos em 2 rodadas e,
  // por último, a rota GET. Limite (402/429) para na hora e vira
  // mensagem humana — não insistimos contra o limite.
  function callPollinations(cfg, messages) {
    var base = String(cfg.baseUrl || 'https://text.pollinations.ai').replace(/\/$/, '');
    var candidates = pollinationsCandidates(cfg);
    var plan = candidates.concat(candidates); // 2 rodadas
    function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function attempt(i) {
      var model = plan[i];
      return fetchWithTimeout(base + '/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model, messages: toOpenAI(messages) })
      }, cfg.timeoutMs || 60000).then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) {
            var err = pollinationsError(res.status, body);
            try { err.retryAfter = res.headers.get('Retry-After'); } catch (e) {}
            err.retryAfterSeconds = parseRetryAfter(err.retryAfter);
            if (err.invalidModel) {
              if (i + 1 < plan.length) return delay(700).then(function () { return attempt(i + 1); });
              return getFallback(err);
            }
            // 402/429 (quota): NÃO esperar o Retry-After bloqueando a
            // tela (era a espera de 42s) nem insistir no provedor.
            // Falha na hora, o circuito abre pelo prazo informado e o
            // roteador tenta o próximo provedor já configurado; sem
            // fallback, a UI guarda a mensagem na fila com reenvio.
            throw err;
          }
          var text = '';
          try {
            var json = JSON.parse(body);
            text = json && json.choices && json.choices[0] && json.choices[0].message
              ? String(json.choices[0].message.content || '').trim() : '';
          } catch (e) { text = String(body || '').trim(); }
          if (!text) throw new Error('resposta vazia do provedor');
          return { text: text, model: model };
        });
      });
    }
    // Último recurso: GET /{prompt}?model=... com o contexto achatado
    // e truncado (URL tem limite). Só roda se o POST esgotou em 400.
    function getFallback(lastErr) {
      var flat = toOpenAI(messages).map(function (m) {
        return (m.role === 'user' ? 'Usuário: ' : m.role === 'assistant' ? 'NASH: ' : '') + m.content;
      }).join('\n').slice(-1500);
      var url = base + '/' + encodeURIComponent(flat) + '?model=' + encodeURIComponent(candidates[0]);
      return fetchWithTimeout(url, { method: 'GET' }, cfg.timeoutMs || 60000).then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) {
            var err = pollinationsError(res.status, body);
            try { err.retryAfter = res.headers.get('Retry-After'); } catch (e) {}
            err.retryAfterSeconds = parseRetryAfter(err.retryAfter);
            throw err.status === 400 ? lastErr : err;
          }
          var text = String(body || '').trim();
          if (!text || text.charAt(0) === '{') throw lastErr;
          return { text: text, model: candidates[0] };
        });
      });
    }
    return attempt(0);
  }

  // callProvider resolve { text, model }: o modelo de VERDADE que
  // foi usado na chamada (no Gemini, o descoberto; nos demais, o
  // configurado). O chat() e o diagnóstico usam esse modelo, e não
  // o da config, para não mentir sobre o que respondeu.
  function callProvider(name, cfg, messages) {
    function wrap(promise, modelOf) {
      return promise.then(function (text) {
        return { text: text, model: modelOf() };
      });
    }
    if (name === 'ollama') return wrap(callOllama(cfg, messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'lmstudio') return wrap(callOpenAICompatible(cfg, '', messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'jan') return wrap(callOpenAICompatible(cfg, '', messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'llamacpp') return wrap(callOpenAICompatible(cfg, '', messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'gpt4all') return wrap(callOpenAICompatible(cfg, '', messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'webllm') return wrap(callWebLLM(cfg, messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'gemini') return wrap(callGemini(cfg, getKey('gemini'), messages), function () { return geminiModelInfo.model; });
    if (name === 'groq') return wrap(callOpenAICompatible(cfg, getKey('groq'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'openrouter') return wrap(callOpenAICompatible(cfg, getKey('openrouter'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'mistral') return wrap(callOpenAICompatible(cfg, getKey('mistral'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'cloudflare') return wrap(callOpenAICompatible(cfg, getKey('cloudflare'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'nvidia') return wrap(callOpenAICompatible(cfg, getKey('nvidia'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'cohere') return wrap(callOpenAICompatible(cfg, getKey('cohere'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'sambanova') return wrap(callOpenAICompatible(cfg, getKey('sambanova'), messages), function () { return (cfg && cfg.model) || null; });
    if (name === 'pollinations') return callPollinations(cfg, messages); // já resolve { text, model } real
    if (name === 'colab') return wrap(callOnDemand(cfg, messages, 'Colab'), function () { return (cfg && cfg.model) || null; });
    if (name === 'kaggle') return wrap(callOnDemand(cfg, messages, 'Kaggle'), function () { return (cfg && cfg.model) || null; });
    return Promise.reject(new Error('Provedor desconhecido: ' + name));
  }

  function probeOllama(cfg) {
    var url = String((cfg && cfg.baseUrl) || 'http://localhost:11434').replace(/\/$/, '') + '/api/tags';
    return fetchWithTimeout(url, { method: 'GET' }, 2500)
      .then(function (res) { return res.ok; })
      .catch(function () { return false; });
  }

  // Sonda os servidores locais OpenAI-compatíveis via /v1/models.
  // WebLLM não tem servidor: checa só WebGPU no navegador.
  function probeLocals() {
    var config = getConfig();
    var checks = [
      { name: 'ollama', url: String(config.ollama.baseUrl || '').replace(/\/$/, '') + '/api/tags' },
      { name: 'lmstudio', url: String(config.lmstudio.baseUrl || '').replace(/\/$/, '') + '/v1/models' },
      { name: 'jan', url: String(config.jan.baseUrl || '').replace(/\/$/, '') + '/v1/models' },
      { name: 'llamacpp', url: String(config.llamacpp.baseUrl || '').replace(/\/$/, '') + '/v1/models' },
      { name: 'gpt4all', url: String(config.gpt4all.baseUrl || '').replace(/\/$/, '') + '/v1/models' }
    ];
    var results = {};
    var chain = Promise.resolve();
    checks.forEach(function (c) {
      chain = chain.then(function () {
        return fetchWithTimeout(c.url, { method: 'GET' }, 2500)
          .then(function (res) { results[c.name] = !!res.ok; })
          .catch(function () { results[c.name] = false; });
      });
    });
    return chain.then(function () {
      results.webllm = (typeof navigator !== 'undefined' && !!navigator.gpu);
      return results;
    });
  }

  // ---------- entrada principal ----------

  var LOCAL_FALLBACK_TEXT = 'Não consegui falar com nenhum provedor de IA agora.';

  /**
   * chat(messages) — tenta os provedores em ordem, uma vez cada.
   * Sem loop infinito: no máximo 1 tentativa por provedor habilitado.
   * Em caso de falha total, devolve o fallback local (não lança erro),
   * para a UI continuar funcionando.
   */
  function chat(messages, opts) {
    opts = opts || {};
    var config = opts.config ? mergeConfig(getConfig(), opts.config) : getConfig();
    var classification = classify(messages);
    var order = orderFor(classification, config);
    var estTokens = classification.estTokens;
    var attempts = [];

    function quotaOf(attemptsList) {
      var hit = (attemptsList || []).filter(function (a) {
        return a && !a.ok && (a.status === 402 || a.status === 429 || a.reason === 'rate_limited' || a.reason === 'circuit_open');
      })[0];
      if (!hit) return null;
      var seconds = hit.retryAfterSeconds !== undefined && hit.retryAfterSeconds !== null
        ? hit.retryAfterSeconds : parseRetryAfter(hit.retryAfter);
      return {
        provider: hit.provider, status: hit.status || null,
        retryAfterSeconds: seconds,
        retryAt: seconds !== null && seconds !== undefined
          ? new Date(Date.now() + seconds * 1000).toISOString() : null
      };
    }

    // Sem provedor utilizável: fallback local direto, sem tentar
    // rede. Se for circuito aberto (quota), devolve o prazo — a UI
    // mostra o bloqueio e guarda a mensagem, sem loop de retry.
    if (!order.length) {
      var blocked = blockedProviders();
      var attempts0 = blocked.length ? blocked
        : [{ provider: 'local-fallback', ok: false, reason: 'Nenhum provedor utilizável neste aparelho. Verifique a conexão ou configure uma chave gratuita.' }];
      return Promise.resolve({
        text: LOCAL_FALLBACK_TEXT,
        provider: 'local-fallback',
        model: null,
        classification: classification,
        fallbackUsed: true,
        degraded: true,
        quota: quotaOf(attempts0),
        attempts: attempts0
      });
    }

    var chain = Promise.resolve(null);
    order.forEach(function (name) {
      chain = chain.then(function (done) {
        if (done) return done;
        var cfg = config[name];
        return callProvider(name, cfg, messages).then(function (res) {
          recordUsage(name, estTokens, true, false);
          recordProviderSuccess(name);
          return {
            text: res.text,
            provider: name,
            model: res.model || cfg.model || null,
            classification: classification,
            fallbackUsed: attempts.length > 0,
            attempts: attempts.concat([{ provider: name, ok: true }])
          };
        }).catch(function (err) {
          var kind = errorKind(err && err.status, err && err.message);
          var isQuota = kind === 'rate_limited' || (err && (err.status === 402 || err.status === 429));
          recordUsage(name, estTokens, false, isQuota);
          recordProviderFailure(name, err);
          if (name === 'mistral' && err && err.status === 402) setMistralNoCredits();
          attempts.push({ provider: name, ok: false, reason: kind, status: err && err.status ? err.status : null, retryAfter: err && err.retryAfter ? String(err.retryAfter) : null, retryAfterSeconds: err && err.retryAfterSeconds !== undefined ? err.retryAfterSeconds : parseRetryAfter(err && err.retryAfter), quota: !!isQuota, message: err && err.message ? String(err.message).slice(0, 240) : null });
          // Não registra a chave no erro. Não tenta o mesmo provedor de novo.
          return null;
        });
      });
    });

    return chain.then(function (done) {
      if (done) return done;
      // Todos indisponíveis: modo degradado honesto — nenhuma
      // resposta simulada; quota estruturada para a UI mostrar
      // prazo e oferecer reenvio da mensagem preservada.
      return {
        text: LOCAL_FALLBACK_TEXT,
        provider: 'local-fallback',
        model: null,
        classification: classification,
        fallbackUsed: true,
        degraded: true,
        quota: quotaOf(attempts),
        attempts: attempts
      };
    });
  }

  // ---------- diagnóstico de conexão (painel "Testar conexão") ----------

  // Nome de exibição de cada provedor. Usado só nos resultados do
  // diagnóstico — nunca inclui valores de chave.
  var PROVIDER_LABELS = {
    ollama: 'Ollama', lmstudio: 'LM Studio', jan: 'Jan', llamacpp: 'llama.cpp',
    gpt4all: 'GPT4All', webllm: 'WebLLM', gemini: 'Gemini', groq: 'Groq',
    openrouter: 'OpenRouter', mistral: 'Mistral', cloudflare: 'Cloudflare',
    nvidia: 'NVIDIA', cohere: 'Cohere', sambanova: 'SambaNova',
    pollinations: 'Pollinations (sem chave)', colab: 'Colab', kaggle: 'Kaggle'
  };

  // Provedores testados pelo "Testar conexão": os de nuvem com chave e
  // as GPUs sob demanda com endpoint. Os locais já têm probeLocals().
  var TESTABLE_PROVIDERS = [
    'gemini', 'groq', 'openrouter', 'mistral', 'cloudflare',
    'nvidia', 'cohere', 'sambanova', 'pollinations', 'colab', 'kaggle'
  ];

  function providerLabel(name) {
    return PROVIDER_LABELS[name] || name;
  }

  // Remove um valor de chave de uma mensagem de erro, por precaução:
  // nenhuma mensagem que o diagnóstico devolve pode conter a chave.
  function scrubKey(text, key) {
    if (!text || !key) return text;
    return String(text).split(key).join('[chave]');
  }

  /**
   * testProvider(name) — testa UM provedor com um prompt mínimo
   * ("diga oi") e resolve { provider, label, ok, ms } ou
   * { provider, label, ok: false, error, ms }, onde error traz o
   * status HTTP quando há um (ex.: "HTTP 404") ou a mensagem do
   * erro (ex.: erro de CORS). Provedor sem chave/endpoint não é
   * chamado: volta como { ok: false, error: 'sem chave' }.
   * Nunca inclui valores de chave no resultado.
   */
  function testProvider(name) {
    var config = getConfig();
    var cfg = config[name];
    var start = Date.now();
    var label = providerLabel(name);
    function done(ok, error, extra) {
      var res = { provider: name, label: label, ok: ok, ms: Date.now() - start };
      if (!ok) res.error = error;
      // Modelo de verdade usado na tentativa (no Gemini, o descoberto
      // ou o fallback; nos demais, o configurado). Nunca inclui chave.
      if (extra && extra.model) res.model = extra.model;
      if (extra && extra.modelSource) res.modelSource = extra.modelSource;
      if (extra && extra.discoveryError) res.discoveryError = extra.discoveryError;
      return res;
    }
    if (!cfg || !cfg.enabled) return Promise.resolve(done(false, 'provedor desativado'));
    if (KEYED_PROVIDERS.indexOf(name) !== -1 && !getKey(name)) {
      return Promise.resolve(done(false, 'sem chave'));
    }
    if ((name === 'colab' || name === 'kaggle' || name === 'cloudflare') && !cfg.baseUrl) {
      return Promise.resolve(done(false, 'sem endpoint configurado'));
    }
    var key = KEYED_PROVIDERS.indexOf(name) !== -1 ? getKey(name) : '';
    return callProvider(name, cfg, [{ role: 'user', content: 'diga oi' }])
      .then(function (res) {
        var extra = { model: res.model };
        if (name === 'gemini') {
          var info = getGeminiModelInfo();
          extra.modelSource = info.source;
          extra.discoveryError = info.discoveryError;
        }
        return done(true, null, extra);
      })
      .catch(function (err) {
        if (name === 'mistral' && err && err.status === 402) {
          setMistralNoCredits();
          return done(false, 'HTTP 402 — sem créditos: verifique o plano gratuito em console.mistral.ai');
        }
        var error = err && err.status
          ? 'HTTP ' + err.status
          : (err && err.message ? String(err.message) : 'erro desconhecido');
        var extra = {};
        if (name === 'gemini') {
          var info = getGeminiModelInfo();
          extra.model = info.model;
          extra.modelSource = info.source;
          extra.discoveryError = info.discoveryError;
        }
        return done(false, scrubKey(error, key), extra);
      });
  }

  /**
   * testAll() — testa todos os provedores de nuvem/endpoint do painel.
   * Os que têm chave/endpoint são chamados de verdade; os sem chave
   * voltam como { ok: false, error: 'sem chave' }, sem chamada de rede.
   * Resolve um array de resultados no formato de testProvider().
   * Nunca inclui valores de chave nos resultados.
   */
  function testAll() {
    var config = getConfig();
    var relevant = TESTABLE_PROVIDERS.filter(function (name) {
      var cfg = config[name];
      if (!cfg || !cfg.enabled) return false;
      if (name === 'pollinations') return true;
      if (KEYED_PROVIDERS.indexOf(name) !== -1) return !!getKey(name);
      if (name === 'colab' || name === 'kaggle' || name === 'cloudflare') return !!cfg.baseUrl;
      return true;
    });
    var chain = Promise.resolve([]);
    relevant.forEach(function (name) {
      chain = chain.then(function (results) {
        return testProvider(name).then(function (res) {
          results.push(res);
          return results;
        });
      });
    });
    return chain;
  }

  var api = {
    chat: chat,
    classify: classify,
    orderFor: orderFor,
    getConfig: getConfig,
    setConfig: setConfig,
    getKey: getKey,
    setKey: setKey,
    clearKeys: clearKeys,
    getUsage: getUsage,
    probeOllama: probeOllama,
    probeLocals: probeLocals,
    testProvider: testProvider,
    testAll: testAll,
    isMistralNoCredits: isMistralNoCredits,
    // Descoberta de modelo do Gemini (AGENT 0.1): o modelo efetivo
    // não é mais fixo — é descoberto via GET /v1beta/models.
    pickGeminiModel: pickGeminiModel,
    pickGeminiModels: pickGeminiModels,
    discoverGeminiModel: discoverGeminiModel,
    resolveGeminiModel: resolveGeminiModel,
    getGeminiModelInfo: getGeminiModelInfo,
    LOCAL_ORDER: LOCAL_ORDER.slice(),
    DEFAULT_CONFIG: clone(DEFAULT_CONFIG),
    KEYED_PROVIDERS: KEYED_PROVIDERS.slice(),
    LOCAL_FALLBACK_TEXT: LOCAL_FALLBACK_TEXT,
    COOLDOWN_MS: COOLDOWN_MS,
    POLLINATIONS_MODELS: POLLINATIONS_MODELS.slice(),
    parseRetryAfter: parseRetryAfter,
    getProviderHealth: getProviderHealth,
    isCircuitOpen: isCircuitOpen,
    resetProviderHealth: resetProviderHealth,
    blockedProviders: blockedProviders
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.NashRouter = api;

})(typeof window !== 'undefined' ? window : globalThis);
