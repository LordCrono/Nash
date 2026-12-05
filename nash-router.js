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
  var COOLDOWN_MS = 10 * 60 * 1000; // 10 minutos após 429/limite

  // Provedores que precisam de chave (Ollama não precisa; Colab só se o
  // túnel exigir, via cfg.apiKey — vazio por padrão).
  var KEYED_PROVIDERS = ['gemini', 'groq', 'openrouter', 'mistral', 'cloudflare', 'nvidia', 'cohere', 'sambanova'];

  // Modelos padrão são SUGESTÕES configuráveis. Nomes de modelo mudam
  // com frequência — confirme o nome atual no painel de cada provedor
  // antes de usar em produção. O usuário pode trocar em NashRouter.setConfig.
  var DEFAULT_CONFIG = {
    localFirst: true, // v3: locais primeiro, depois nuvem gratuita.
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
      model: 'gemini-2.5-flash',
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
    var all = ['ollama', 'lmstudio', 'jan', 'llamacpp', 'gpt4all', 'webllm', 'gemini', 'groq', 'openrouter', 'mistral', 'cloudflare', 'nvidia', 'cohere', 'sambanova', 'colab', 'kaggle'];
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
    var localFirst = config.localFirst !== false; // padrão v3: local primeiro
    var cloudOrders = {
      simple: ['cloudflare', 'groq', 'mistral', 'openrouter', 'gemini', 'nvidia', 'cohere', 'sambanova'],
      code: ['mistral', 'groq', 'nvidia', 'openrouter', 'gemini', 'cohere', 'cloudflare', 'sambanova'],
      fast: ['cloudflare', 'groq', 'mistral', 'openrouter', 'gemini', 'nvidia', 'cohere', 'sambanova'],
      long: ['gemini', 'nvidia', 'openrouter', 'groq', 'mistral', 'cohere', 'cloudflare', 'sambanova'],
      rag: ['cohere', 'gemini', 'nvidia', 'openrouter', 'groq', 'mistral', 'cloudflare', 'sambanova'],
      large: (colabOn ? ['colab'] : []).concat(kaggleOn ? ['kaggle'] : []).concat(['nvidia', 'gemini', 'groq', 'mistral', 'openrouter', 'cohere', 'cloudflare', 'sambanova']),
      heavy: (colabOn ? ['colab'] : []).concat(kaggleOn ? ['kaggle'] : []).concat(['gemini', 'nvidia', 'groq', 'mistral', 'openrouter', 'cohere', 'cloudflare', 'sambanova'])
    };
    var cloud = (cloudOrders[kind] || cloudOrders.simple).slice();
    if (colabOn && cloud.indexOf('colab') === -1) cloud.push('colab');
    if (kaggleOn && cloud.indexOf('kaggle') === -1) cloud.push('kaggle');

    // Monta a ordem: locais primeiro (se localFirst), depois nuvem.
    var order = localFirst ? LOCAL_ORDER.concat(cloud) : cloud.concat(LOCAL_ORDER);
    // Em localFirst:false, a ordem de nuvem por força vem antes; os
    // locais continuam no fim como reserva — sem loop, uma vez cada.

    // Filtra: desativado, sem chave (quando precisa), sem URL (Colab,
    // Kaggle e Cloudflare, que exigem URL configurada), em cooldown.
    // WebLLM não precisa de baseUrl nem chave; é pulado fora do
    // navegador (sem WebGPU) na hora da chamada, não aqui.
    var filtered = order.filter(function (name) {
      var cfg = config[name];
      if (!cfg || !cfg.enabled) return false;
      if (name === 'colab' && !cfg.baseUrl) return false;
      if (name === 'kaggle' && !cfg.baseUrl) return false;
      if (name === 'cloudflare' && !cfg.baseUrl) return false;
      if (KEYED_PROVIDERS.indexOf(name) !== -1 && !getKey(name)) return false;
      if (isCoolingDown(name)) return false;
      return true;
    });
    if (filtered.length) return filtered;

    // Relaxamento: se o filtro zerou tudo, devolve a ordem sem o filtro
    // de cooldown/chave, exceto desativados e provedores sem URL — o
    // chat() vai falhar com clareza e cair no fallback local, sem loop.
    return order.filter(function (name) {
      var cfg = config[name];
      if (!cfg || !cfg.enabled) return false;
      if (name === 'colab' && !cfg.baseUrl) return false;
      if (name === 'kaggle' && !cfg.baseUrl) return false;
      if (name === 'cloudflare' && !cfg.baseUrl) return false;
      return true;
    });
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
    if (status === 401 || status === 403) return 'auth';
    if (status && status >= 500) return 'server';
    if (/quota|rate limit|too many|429/i.test(msg)) return 'rate_limited';
    if (/abort|timeout|network|fetch failed|failed to fetch/i.test(msg)) return 'network';
    return 'unknown';
  }

  // ---------- adaptadores por provedor ----------

  function toOpenAI(messages) {
    return (messages || []).map(function (m) {
      return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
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
      if (!res.ok) {
        var err = new Error('HTTP ' + res.status);
        err.status = res.status;
        throw err;
      }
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
      if (!res.ok) {
        var err = new Error('HTTP ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }).then(function (json) {
      var text = json && json.message ? String(json.message.content || '').trim() : '';
      if (!text) throw new Error('Resposta vazia do Ollama local.');
      return text;
    });
  }

  function callGemini(cfg, key, messages) {
    // Gemini usa formato próprio (contents/parts), não OpenAI.
    // A chave vai como parâmetro ?key= na URL, NÃO no header
    // 'x-goog-api-key': chaves novas do Google AI Studio (formato 'AQ.')
    // devolvem 404 de corpo vazio quando a chave vai só no header.
    // Com ?key=, a mesma chave funciona (ver FIX-DIAGNOSTICO.md).
    var model = encodeURIComponent(cfg.model || 'gemini-2.5-flash');
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model +
      ':generateContent?key=' + encodeURIComponent(key);
    var contents = (messages || []).map(function (m) {
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }]
      };
    });
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ contents: contents })
    }, cfg.timeoutMs || 30000).then(function (res) {
      if (!res.ok) {
        var err = new Error('HTTP ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }).then(function (json) {
      var parts = json && json.candidates && json.candidates[0] &&
        json.candidates[0].content && json.candidates[0].content.parts;
      var text = parts ? parts.map(function (p) { return p.text || ''; }).join('').trim() : '';
      if (!text) throw new Error('Resposta vazia do Gemini.');
      return text;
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
      if (!res.ok) { var e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
      return res.json();
    }).then(function (json) {
      var text = json && json.choices && json.choices[0] && json.choices[0].message
        ? String(json.choices[0].message.content || '').trim() : '';
      if (!text) throw new Error('Resposta vazia de ' + (label || 'endpoint sob demanda') + '.');
      return text;
    });
  }

  function callProvider(name, cfg, messages) {
    if (name === 'ollama') return callOllama(cfg, messages);
    if (name === 'lmstudio') return callOpenAICompatible(cfg, '', messages);
    if (name === 'jan') return callOpenAICompatible(cfg, '', messages);
    if (name === 'llamacpp') return callOpenAICompatible(cfg, '', messages);
    if (name === 'gpt4all') return callOpenAICompatible(cfg, '', messages);
    if (name === 'webllm') return callWebLLM(cfg, messages);
    if (name === 'gemini') return callGemini(cfg, getKey('gemini'), messages);
    if (name === 'groq') return callOpenAICompatible(cfg, getKey('groq'), messages);
    if (name === 'openrouter') return callOpenAICompatible(cfg, getKey('openrouter'), messages);
    if (name === 'mistral') return callOpenAICompatible(cfg, getKey('mistral'), messages);
    if (name === 'cloudflare') return callOpenAICompatible(cfg, getKey('cloudflare'), messages);
    if (name === 'nvidia') return callOpenAICompatible(cfg, getKey('nvidia'), messages);
    if (name === 'cohere') return callOpenAICompatible(cfg, getKey('cohere'), messages);
    if (name === 'sambanova') return callOpenAICompatible(cfg, getKey('sambanova'), messages);
    if (name === 'colab') return callOnDemand(cfg, messages, 'Colab');
    if (name === 'kaggle') return callOnDemand(cfg, messages, 'Kaggle');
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

  var LOCAL_FALLBACK_TEXT = 'Recebi sua mensagem. Ainda estou em modo local. Minha conexão com uma IA será implementada na próxima etapa.';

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

    // Sem provedor configurado: fallback local direto, sem tentar rede.
    if (!order.length) {
      return Promise.resolve({
        text: LOCAL_FALLBACK_TEXT,
        provider: 'local-fallback',
        model: null,
        classification: classification,
        fallbackUsed: true,
        attempts: [{ provider: 'local-fallback', ok: false, reason: 'Nenhum provedor habilitado/configurado. Configure uma chave gratuita ou ligue o Ollama local.' }]
      });
    }

    var chain = Promise.resolve(null);
    order.forEach(function (name) {
      chain = chain.then(function (done) {
        if (done) return done;
        var cfg = config[name];
        return callProvider(name, cfg, messages).then(function (text) {
          recordUsage(name, estTokens, true, false);
          return {
            text: text,
            provider: name,
            model: cfg.model || null,
            classification: classification,
            fallbackUsed: attempts.length > 0,
            attempts: attempts.concat([{ provider: name, ok: true }])
          };
        }).catch(function (err) {
          var kind = errorKind(err && err.status, err && err.message);
          var is429 = kind === 'rate_limited';
          recordUsage(name, estTokens, false, is429);
          attempts.push({ provider: name, ok: false, reason: kind, status: err && err.status ? err.status : null });
          // Não registra a chave no erro. Não tenta o mesmo provedor de novo.
          return null;
        });
      });
    });

    return chain.then(function (done) {
      if (done) return done;
      return {
        text: LOCAL_FALLBACK_TEXT,
        provider: 'local-fallback',
        model: null,
        classification: classification,
        fallbackUsed: true,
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
    colab: 'Colab', kaggle: 'Kaggle'
  };

  // Provedores testados pelo "Testar conexão": os de nuvem com chave e
  // as GPUs sob demanda com endpoint. Os locais já têm probeLocals().
  var TESTABLE_PROVIDERS = [
    'gemini', 'groq', 'openrouter', 'mistral', 'cloudflare',
    'nvidia', 'cohere', 'sambanova', 'colab', 'kaggle'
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
    function done(ok, error) {
      var res = { provider: name, label: label, ok: ok, ms: Date.now() - start };
      if (!ok) res.error = error;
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
      .then(function () { return done(true); })
      .catch(function (err) {
        var error = err && err.status
          ? 'HTTP ' + err.status
          : (err && err.message ? String(err.message) : 'erro desconhecido');
        return done(false, scrubKey(error, key));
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
    var chain = Promise.resolve([]);
    TESTABLE_PROVIDERS.forEach(function (name) {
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
    LOCAL_ORDER: LOCAL_ORDER.slice(),
    DEFAULT_CONFIG: clone(DEFAULT_CONFIG),
    KEYED_PROVIDERS: KEYED_PROVIDERS.slice(),
    LOCAL_FALLBACK_TEXT: LOCAL_FALLBACK_TEXT,
    COOLDOWN_MS: COOLDOWN_MS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.NashRouter = api;

})(typeof window !== 'undefined' ? window : globalThis);
