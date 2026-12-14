/**
 * NASH AGENT 0.2 — Executor: o Nash EXECUTA melhorias, não só propõe
 * --------------------------------------------------------------------
 * Mudança de direção (05/12/2026, pedido do usuário): a ideia não é
 * criar propostas, e sim executar as melhorias juntos. O agente 0.1
 * só propunha; o 0.2 executa de verdade, pelo navegador, usando a
 * API REST do GitHub com um token de acesso pessoal (fine-grained)
 * que o usuário salva no painel Configurar.
 *
 * Ciclo do agente (detectar → implementar → testar → abrir PR →
 * revisar com o Muse → fundir):
 *   1. detectar — perceber o estado (provedores com chave, erros
 *      recentes, melhorias pendentes) e escolher a próxima melhoria.
 *   2. implementar — aplicar as edições da melhoria nos arquivos
 *      lidos do repositório (em memória, nunca na main direto).
 *   3. testar — cada edição é verificada antes de ir ao GitHub
 *      (o trecho a trocar precisa existir exatamente uma vez).
 *   4. abrir PR — cria a branch nash/evolucao-<slug>-<data>, commita
 *      os arquivos nela e abre o PR para a main, com o link guardado
 *      no log de execução.
 *   5. revisar com o Muse — o PR fica aberto para revisão humana.
 *      O agente só funde o próprio PR quando ele mesmo o criou,
 *      sem conflitos e com os checks aprovados (mergeOwnPullRequest).
 *   6. fundir — o agente funde o próprio PR apenas nessas condições;
 *      qualquer outro merge é feito por uma pessoa (o usuário ou o Muse).
 *
 * REGRAS DE GUARDA (VISION.md e DECISOES.md — nunca mudam sem
 * revisão humana):
 * - O agente NUNCA toca em chaves, segredos, pagamentos ou
 *   configurações de produção. O token do GitHub só vive no
 *   localStorage deste navegador (nash:key:github) e nunca é
 *   exibido, registrado em log ou enviado para outro lugar além
 *   de api.github.com.
 * - O agente NUNCA envia nada direto para a main: sempre branch +
 *   PR. O agente só funde um PR quando ele mesmo o criou, sem
 *   conflitos e com os checks aprovados (mergeOwnPullRequest). Nunca
 *   funde PR criado por outra pessoa, com conflitos ou com checks
 *   falhando.
 * - O agente NUNCA apaga arquivos nem branches.
 * - O agente só muda arquivos de código e documentação, dentro
 *   da lista de caminhos permitidos (sem .github/workflows,
 *   sem arquivos ocultos, sem segredos).
 * - O agente NUNCA inventa que uma IA respondeu: sem IA real,
 *   o passo de raciocínio é marcado como "sem IA real".
 * - Tudo que o agente faz fica no log de evolução e no log de
 *   execução, neste navegador.
 *
 * Uso no navegador (depois de nash-router.js, antes de App.js):
 *   <script src="nash-router.js" defer></script>
 *   <script src="nash-agent.js" defer></script>
 *   <script src="App.js"></script>
 *   // window.NashAgent.executeImprovement(window.NashAgent.listImprovements()[1])
 *
 * Uso em Node para teste:
 *   const Agent = require('./nash-agent.js');
 */

(function (global) {
  'use strict';

  var STORAGE_PREFIX = 'nash:';
  var LOG_KEY = STORAGE_PREFIX + 'agent-log';
  var IMPROVEMENTS_KEY = STORAGE_PREFIX + 'agent-improvements';
  var OLD_PROPOSALS_KEY = STORAGE_PREFIX + 'agent-proposals';
  var GOAL_KEY = STORAGE_PREFIX + 'agent-goal';
  var EXECUTIONS_KEY = STORAGE_PREFIX + 'agent-executions';
  var GITHUB_TOKEN_KEY = STORAGE_PREFIX + 'key:github';
  var MAX_LOG_ENTRIES = 200;

  var GITHUB_OWNER = 'LordCrono';
  var GITHUB_REPO = 'Nash';
  var GITHUB_API = 'https://api.github.com';

  // ---------- armazenamento seguro (nunca quebra sem localStorage) ----------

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
    try { s.setItem(key, value); } catch (e) { /* storage cheio/bloqueado */ }
  }

  function storeRemove(key) {
    var s = safeStorage();
    if (!s) return;
    try { s.removeItem(key); } catch (e) { /* segue sem apagar */ }
  }

  function loadJSON(key, fallback) {
    try {
      var raw = storeGet(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try { storeSet(key, JSON.stringify(value)); } catch (e) { /* segue sem salvar */ }
  }

  function nowISO() {
    return new Date().toISOString();
  }

  var idCounter = 0;
  function newId(prefix) {
    idCounter += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + idCounter;
  }

  function router() {
    return global.NashRouter || null;
  }

  // Remove o valor do token de qualquer texto, por precaução: nenhum
  // erro ou log do executor pode vazar o token.
  function scrubToken(text, token) {
    if (!text || !token) return text;
    return String(text).split(token).join('[token]');
  }

  // ---------- log de evolução (remember) ----------

  function log(type, text) {
    var entries = loadJSON(LOG_KEY, []);
    if (!Array.isArray(entries)) entries = [];
    entries.push({ at: nowISO(), type: type, text: String(text || '') });
    while (entries.length > MAX_LOG_ENTRIES) entries.shift();
    saveJSON(LOG_KEY, entries);
    return entries;
  }

  function getLog() {
    var entries = loadJSON(LOG_KEY, []);
    return Array.isArray(entries) ? entries.slice() : [];
  }

  // ---------- token do GitHub (só localStorage, nunca exibido) ----------

  function getGithubToken() {
    var t = storeGet(GITHUB_TOKEN_KEY);
    return t ? String(t).trim() : '';
  }

  // Guarda o token do GitHub (fine-grained, só repo LordCrono/Nash).
  // O valor nunca é devolvido por nenhuma função nem registrado.
  function setGithubToken(token) {
    var t = String(token || '').trim();
    if (!t) return false;
    storeSet(GITHUB_TOKEN_KEY, t);
    log('github', 'Token do GitHub salvo neste navegador (valor nunca registrado).');
    return true;
  }

  function clearGithubToken() {
    storeRemove(GITHUB_TOKEN_KEY);
    log('github', 'Token do GitHub apagado deste navegador.');
    return true;
  }

  // Só diz se existe token — nunca o valor.
  function getGithubStatus() {
    return {
      hasToken: !!getGithubToken(),
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO
    };
  }

  // ---------- melhorias (antes "propostas" no 0.1) ----------

  function listImprovements() {
    var list = loadJSON(IMPROVEMENTS_KEY, []);
    return Array.isArray(list) ? list.slice() : [];
  }

  function saveImprovements(list) {
    saveJSON(IMPROVEMENTS_KEY, list);
  }

  function findImprovement(id) {
    var found = null;
    listImprovements().forEach(function (p) {
      if (p.id === id) found = p;
    });
    return found;
  }

  function updateImprovement(updated) {
    var list = listImprovements();
    var found = null;
    list.forEach(function (p) {
      if (p.id === updated.id) {
        Object.keys(updated).forEach(function (k) { p[k] = updated[k]; });
        p.updatedAt = nowISO();
        found = p;
      }
    });
    if (found) saveImprovements(list);
    return found;
  }

  // Cria uma melhoria a partir de texto livre (sem edições: só vira
  // executável quando alguém anexar as edições na revisão). Primeira
  // linha vira o título (até 80 caracteres); o resto vira o motivo.
  function createImprovement(text, edits) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    var lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var title = lines[0] || raw;
    if (title.length > 80) title = title.slice(0, 77) + '...';
    var why = lines.slice(1).join('\n') || raw;
    var improvement = {
      id: newId('imp'),
      title: title,
      why: why,
      changes: '',
      edits: Array.isArray(edits) ? edits : [],
      status: 'pendente',
      branch: null,
      prUrl: null,
      prNumber: null,
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    var list = listImprovements();
    list.push(improvement);
    saveImprovements(list);
    log('improve', 'Melhoria criada: ' + improvement.title);
    return improvement;
  }

  // Status permitidos: pendente | executando | pr-aberta | fundida | recusada
  function markImprovement(id, status) {
    var allowed = ['pendente', 'pr-aberta', 'fundida', 'recusada'];
    if (allowed.indexOf(status) === -1) return null;
    var found = findImprovement(id);
    if (!found) return null;
    found.status = status;
    return updateImprovement(found);
  }

  function exportImprovement(id) {
    var found = findImprovement(id);
    if (!found) return null;
    var lines = [
      '# Melhoria — ' + found.title,
      '',
      '**Status:** ' + found.status,
      '**Criada em:** ' + found.createdAt,
      '**Atualizada em:** ' + found.updatedAt,
      ''
    ];
    if (found.prUrl) lines.push('**PR:** ' + found.prUrl, '');
    lines.push(
      '## Por quê',
      found.why || '(sem motivo registrado)',
      '',
      '## O que muda',
      found.changes || '(a definir na revisão)',
      '',
      '## Edições',
      (found.edits || []).map(function (e) {
        return '- ' + e.path + ' (' + (e.kind || 'replace') + ')';
      }).join('\n') || '(sem edições anexadas)',
      '',
      '## Origem',
      'NASH AGENT 0.2 — melhoria executável, criada no navegador. ',
      'A mudança só vai para o repositório por branch + PR, depois ',
      'de revisão humana. O agente só funde o próprio PR quando ele mesmo o criou, sem conflitos e com os checks aprovados.'
    );
    return lines.join('\n');
  }

  // A próxima melhoria executável: a primeira pendente que já tem
  // edições anexadas. Sem edições, não há o que executar.
  function topExecutable() {
    var list = listImprovements();
    for (var i = 0; i < list.length; i++) {
      if (list[i].status === 'pendente' && list[i].edits && list[i].edits.length) {
        return list[i];
      }
    }
    return null;
  }

  // ---------- sementes: 3 melhorias reais do estado atual ----------

  // Edições no formato que o executor aplica:
  //   { kind: 'replace', path, oldText, newText } — troca um trecho que
  //   precisa existir exatamente uma vez no arquivo atual da main.
  //   { kind: 'append', path, text } — acrescenta no fim do arquivo.
  //   { kind: 'full', path, content } — substitui o arquivo inteiro.
  var SEED_MISTRAL_EDITS = [
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: '  var COOLDOWN_MS = 10 * 60 * 1000; // 10 minutos após 429/limite',
      newText: '  var COOLDOWN_MS = 10 * 60 * 1000; // 10 minutos após 429/limite\n' +
        '  // Mistral sem créditos (HTTP 402): quando o Mistral devolve 402, o\n' +
        '  // agente marca aqui por 24h e o roteador o deixa por último na ordem\n' +
        '  // até os créditos voltarem. Ver AGENTE.md (executor 0.2).\n' +
        "  var MISTRAL_NO_CREDITS_KEY = STORAGE_PREFIX + 'mistral-no-credits';\n" +
        '  var MISTRAL_NO_CREDITS_TTL_MS = 24 * 60 * 60 * 1000;\n' +
        '  function setMistralNoCredits() { storeSet(MISTRAL_NO_CREDITS_KEY, String(Date.now())); }\n' +
        '  function clearMistralNoCredits() { storeRemove(MISTRAL_NO_CREDITS_KEY); }\n' +
        '  function isMistralNoCredits() {\n' +
        '    var at = parseInt(storeGet(MISTRAL_NO_CREDITS_KEY) || "0", 10);\n' +
        '    if (!at) return false;\n' +
        '    if (Date.now() - at > MISTRAL_NO_CREDITS_TTL_MS) { clearMistralNoCredits(); return false; }\n' +
        '    return true;\n' +
        '  }'
    },
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: "    if (status === 401 || status === 403) return 'auth';",
      newText: "    if (status === 402) return 'no_credits';\n    if (status === 401 || status === 403) return 'auth';"
    },
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: '          var kind = errorKind(err && err.status, err && err.message);\n          var is429 = kind === \'rate_limited\';\n          recordUsage(name, estTokens, false, is429);',
      newText: '          var kind = errorKind(err && err.status, err && err.message);\n          var is429 = kind === \'rate_limited\';\n          recordUsage(name, estTokens, false, is429);\n          if (name === \'mistral\' && err && err.status === 402) setMistralNoCredits();'
    },
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: '      .catch(function (err) {\n        var error = err && err.status\n          ? \'HTTP \' + err.status\n          : (err && err.message ? String(err.message) : \'erro desconhecido\');',
      newText: '      .catch(function (err) {\n        if (name === \'mistral\' && err && err.status === 402) {\n          setMistralNoCredits();\n          return done(false, \'HTTP 402 — sem créditos: verifique o plano gratuito em console.mistral.ai\');\n        }\n        var error = err && err.status\n          ? \'HTTP \' + err.status\n          : (err && err.message ? String(err.message) : \'erro desconhecido\');'
    },
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: '    var cloud = (cloudOrders[kind] || cloudOrders.simple).slice();',
      newText: '    var cloud = (cloudOrders[kind] || cloudOrders.simple).slice();\n    // Mistral sem créditos (402 recente): vai para o fim da fila da\n    // nuvem até os créditos voltarem — continua tentando, por último.\n    if (isMistralNoCredits()) {\n      var mi = cloud.indexOf(\'mistral\');\n      if (mi !== -1) { cloud.splice(mi, 1); cloud.push(\'mistral\'); }\n    }'
    },
    {
      kind: 'replace',
      path: 'nash-router.js',
      oldText: '    testProvider: testProvider,\n    testAll: testAll,',
      newText: '    testProvider: testProvider,\n    testAll: testAll,\n    isMistralNoCredits: isMistralNoCredits,'
    }
  ];

  var SEED_GROQ_EDITS = [
    {
      kind: 'append',
      path: 'HYBRID.md',
      text: '\n## Como desbloquear Groq e OpenRouter (pelo iPhone)\n\n- **Groq (`signup_blocked`)**: o cadastro recusa a conta quando ela não pertence a nenhuma organização. Tente criar a conta pelo iPhone, em console.groq.com, ou com outro e-mail; se pedir convite de organização, só um administrador da organização resolve.\n- **OpenRouter (Turnstile)**: a verificação humana do Cloudflare trava no navegador da nuvem. Conclua o cadastro no navegador do próprio iPhone, em openrouter.ai, e crie a chave gratuita lá.\n- Sem esses dois, o Nash continua funcionando com Gemini e Mistral — eles são reserva, não bloqueio.\n'
    },
    {
      kind: 'replace',
      path: 'index.html',
      oldText: '<small>Groq Console — console.groq.com</small>',
      newText: '<small>Groq Console — console.groq.com · Se o cadastro travar (signup_blocked), tente criar a conta pelo iPhone.</small>'
    },
    {
      kind: 'replace',
      path: 'index.html',
      oldText: '<small>Opcional — openrouter.ai</small>',
      newText: '<small>Opcional — openrouter.ai · Se a verificação humana (Turnstile) travar, conclua o cadastro no iPhone.</small>'
    }
  ];

  // Sementes reais, do estado atual do Nash em 05/12/2026. Só cria
  // quando ainda não existe nenhuma melhoria salva. Migra as propostas
  // do 0.1 (nash:agent-proposals), se existirem, em vez de duplicar.
  function seedImprovements() {
    var existing = listImprovements();
    if (existing.length) {
      var migratedStale = false;
      existing.forEach(function (imp) {
        if (imp && imp.status === 'pendente' && imp.title &&
            imp.title.indexOf('Mistral 402:') === 0) {
          // Esta melhoria já está aplicada na main; reexecutar criaria
          // um PR duplicado/quebrado a partir de sementes antigas.
          imp.status = 'fundida';
          imp.edits = [];
          imp.updatedAt = nowISO();
          migratedStale = true;
        }
      });
      if (migratedStale) saveImprovements(existing);
      return existing;
    }
    var old = loadJSON(OLD_PROPOSALS_KEY, []);
    if (Array.isArray(old) && old.length) {
      var migrated = old.map(function (p) {
        var status = p.status === 'aplicada' ? 'fundida' : (p.status === 'recusada' ? 'recusada' : 'pendente');
        return {
          id: newId('imp'),
          title: p.title,
          why: p.why || '',
          changes: p.changes || '',
          edits: [],
          status: status,
          branch: null,
          prUrl: null,
          prNumber: null,
          createdAt: p.createdAt || nowISO(),
          updatedAt: nowISO()
        };
      });
      saveImprovements(migrated);
      log('improve', 'Propostas do agente 0.1 migradas para melhorias (' + migrated.length + ').');
      return migrated;
    }
    var seeds = [
      {
        title: 'Gemini: descoberta automática de modelo',
        why: 'O roteador fixava o modelo gemini-2.5-flash e o Google devolvia HTTP 404 com as chaves novas do AI Studio (formato AQ.). A chave estava salva e válida, mas o nome do modelo não existia mais para aquela conta.',
        changes: 'No roteador, antes de chamar o generateContent, listar os modelos com GET /v1beta/models?key=, escolher um flash estável (nunca experimental) e guardar a escolha por 7 dias. O diagnóstico (Testar conexão) passa a mostrar o modelo realmente usado.',
        edits: [],
        status: 'fundida',
        branch: 'nash-agent',
        prUrl: 'https://github.com/LordCrono/Nash/pull/236',
        prNumber: 236
      },
      {
        title: 'Mistral 402: avisar "sem créditos" e deixar o Mistral por último',
        why: 'O teste de conexão retorna HTTP 402 no Mistral mesmo com a chave salva — 402 é "pagamento necessário", ou seja, a conta está sem créditos gratuitos. Hoje o Nash só mostra "HTTP 402" e continua tentando o Mistral no meio da fila.',
        changes: 'No roteador: (1) erro 402 vira tipo no_credits; (2) o diagnóstico passa a mostrar "HTTP 402 — sem créditos: verifique o plano gratuito em console.mistral.ai"; (3) depois de um 402, o Mistral vai para o fim da ordem da nuvem por 24h. Nada muda no modelo nem na chave.',
        edits: [],
        status: 'fundida',
        branch: null,
        prUrl: null,
        prNumber: null
      },
      {
        title: 'Groq e OpenRouter: ajuda de desbloqueio no app e na documentação',
        why: 'O Groq recusa o cadastro (signup_blocked: a conta não pertence a nenhuma organização, pede convite de administrador) e o OpenRouter trava na verificação humana do Cloudflare (Turnstile) no navegador da nuvem. Sem esses dois, o Nash perde seus provedores mais rápidos e variados.',
        changes: 'Acrescentar em HYBRID.md o passo a passo de desbloqueio pelo iPhone e mostrar a dica nos campos de Groq e OpenRouter do painel Configurar.',
        edits: SEED_GROQ_EDITS,
        status: 'pendente',
        branch: null,
        prUrl: null,
        prNumber: null
      }
    ];
    var list = seeds.map(function (s) {
      return {
        id: newId('imp'),
        title: s.title,
        why: s.why,
        changes: s.changes,
        edits: s.edits,
        status: s.status,
        branch: s.branch,
        prUrl: s.prUrl,
        prNumber: s.prNumber,
        createdAt: nowISO(),
        updatedAt: nowISO()
      };
    });
    saveImprovements(list);
    log('improve', '3 melhorias iniciais criadas a partir do estado atual do Nash.');
    return list;
  }

  // ---------- aplicação de edições (em memória, antes do GitHub) ----------

  // Aplica UMA edição a um texto e devolve o texto novo. Lança erro se
  // o trecho não existir ou existir mais de uma vez (nunca aplica
  // troca ambígua).
  function applyEditToText(text, edit) {
    var source = String(text == null ? '' : text);
    if (!edit || !edit.path) throw new Error('Edição inválida: sem caminho.');
    if (edit.kind === 'full') {
      if (typeof edit.content !== 'string') throw new Error('Edição full sem conteúdo: ' + edit.path);
      return edit.content;
    }
    if (edit.kind === 'append') {
      if (typeof edit.text !== 'string') throw new Error('Edição append sem texto: ' + edit.path);
      return source + edit.text;
    }
    if (edit.kind === 'replace' || !edit.kind) {
      if (typeof edit.oldText !== 'string' || typeof edit.newText !== 'string') {
        throw new Error('Edição replace sem oldText/newText: ' + edit.path);
      }
      var first = source.indexOf(edit.oldText);
      if (first === -1) throw new Error('Trecho não encontrado em ' + edit.path + ' — o arquivo mudou desde a revisão.');
      if (source.indexOf(edit.oldText, first + edit.oldText.length) !== -1) {
        throw new Error('Trecho ambíguo em ' + edit.path + ' — aparece mais de uma vez.');
      }
      return source.slice(0, first) + edit.newText + source.slice(first + edit.oldText.length);
    }
    throw new Error('Tipo de edição desconhecido: ' + (edit.kind || '?'));
  }

  function applyEditsToText(text, edits) {
    var out = String(text == null ? '' : text);
    (edits || []).forEach(function (edit) {
      out = applyEditToText(out, edit);
    });
    return out;
  }

  // ---------- guarda do executor (GUARD) ----------

  // Caminhos que o executor pode mudar: código e documentação do app.
  // Fora: arquivos ocultos (começam com '.'), workflows do GitHub
  // (o executor não mexe na automação), segredos e qualquer caminho
  // que tente sair do repositório ('..' ou '/').
  function editPathAllowed(path) {
    if (typeof path !== 'string' || !path) return false;
    if (path.indexOf('..') !== -1) return false;
    if (path.charAt(0) === '/' || path.charAt(0) === '.') return false;
    if (path.indexOf('.github/workflows/') === 0) return false;
    var lower = path.toLowerCase();
    if (/\.pem$|\.key$|\.env$/.test(lower)) return false;
    if (lower.indexOf('secret') !== -1 || lower.indexOf('token') !== -1 || lower.indexOf('chave') !== -1) return false;
    if (!/^[A-Za-z0-9._\-\/]+$/.test(path)) return false;
    return true;
  }

  function validateEdits(edits) {
    if (!Array.isArray(edits) || !edits.length) return 'Melhoria sem edições — nada para executar.';
    for (var i = 0; i < edits.length; i++) {
      var e = edits[i];
      if (!e || !e.path) return 'Edição inválida: sem caminho.';
      if (!editPathAllowed(e.path)) return 'Caminho fora do escopo do executor: ' + e.path;
      if (e.kind === 'replace' && (typeof e.oldText !== 'string' || typeof e.newText !== 'string')) {
        return 'Edição replace incompleta em ' + e.path + '.';
      }
      if (e.kind === 'full' && typeof e.content !== 'string') return 'Edição full incompleta em ' + e.path + '.';
      if (e.kind === 'append' && typeof e.text !== 'string') return 'Edição append incompleta em ' + e.path + '.';
      if (e.kind && ['replace', 'full', 'append'].indexOf(e.kind) === -1) return 'Tipo de edição desconhecido em ' + e.path + '.';
    }
    return null;
  }

  function slugify(text) {
    var s = String(text || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* sem normalize: segue */ }
    s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return s || 'melhoria';
  }

  function branchNameFor(improvement) {
    var d = new Date();
    var ymd = d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, '0') +
      String(d.getDate()).padStart(2, '0');
    return 'nash/evolucao-' + slugify(improvement.title) + '-' + ymd;
  }

  // ---------- base64 UTF-8 (navegador e Node) ----------

  function toBase64(text) {
    var s = String(text == null ? '' : text);
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      return Buffer.from(s, 'utf8').toString('base64');
    }
    return btoa(unescape(encodeURIComponent(s)));
  }

  function fromBase64(b64) {
    var s = String(b64 || '').replace(/\s/g, '');
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      return Buffer.from(s, 'base64').toString('utf8');
    }
    return decodeURIComponent(escape(atob(s)));
  }

  // ---------- chamadas à API do GitHub ----------

  function ghFetch(path, method, token, body) {
    var fetchFn = global.fetch;
    if (typeof fetchFn !== 'function') {
      return Promise.reject(new Error('fetch indisponível neste ambiente.'));
    }
    var headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Authorization': 'Bearer ' + token
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetchFn(GITHUB_API + path, {
      method: method,
      headers: headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).then(function (res) {
      if (res.ok) return res.json().catch(function () { return {}; });
      return res.json().catch(function () { return {}; }).then(function (json) {
        var msg = (json && json.message) ? String(json.message) : ('HTTP ' + res.status);
        throw new Error('GitHub HTTP ' + res.status + ': ' + scrubToken(msg, token));
      });
    }).catch(function (err) {
      // Nunca deixa o token vazar numa mensagem de erro de rede.
      if (err && err.message) err.message = scrubToken(err.message, token);
      throw err;
    });
  }

  // Lê um arquivo da main. Volta { text, sha } ou { text: '', sha: null }
  // quando o arquivo ainda não existe (criação, não erro).
  function readRepoFile(path, token) {
    return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + path + '?ref=main', 'GET', token)
      .then(function (json) {
        if (!json || typeof json.content !== 'string') return { text: '', sha: null };
        return { text: fromBase64(json.content), sha: json.sha || null };
      })
      .catch(function (err) {
        if (err && /HTTP 404/.test(err.message || '')) return { text: '', sha: null };
        throw err;
      });
  }

  // ---------- log de execução ----------

  function getExecutions() {
    var list = loadJSON(EXECUTIONS_KEY, []);
    return Array.isArray(list) ? list.slice() : [];
  }

  function recordExecution(entry) {
    var list = getExecutions();
    list.push(entry);
    saveJSON(EXECUTIONS_KEY, list);
    return list;
  }

  // ---------- EXECUTOR: branch + commit + PR (nunca main direto) ----------

  /**
   * executeImprovement(improvement) — executa uma melhoria de verdade:
   * lê os arquivos da main, aplica as edições em memória, cria a
   * branch nash/evolucao-<slug>-<data>, commita nela e abre o PR.
   * Resolve { ok: true, branch, prUrl, prNumber } ou
   * { ok: false, error } — nunca rejeita por erro de execução, para
   * o ciclo do agente registrar a falha em vez de travar.
   */
  function executeImprovement(improvement) {
    var imp = improvement && improvement.id ? findImprovement(improvement.id) || improvement : improvement;
    if (!imp || !imp.title) return Promise.resolve({ ok: false, error: 'Melhoria inválida.' });
    if (imp.status === 'fundida') return Promise.resolve({ ok: false, error: 'Melhoria já aplicada.' });
    if (imp.status === 'recusada') return Promise.resolve({ ok: false, error: 'Melhoria recusada.' });
    var guardError = validateEdits(imp.edits);
    if (guardError) return Promise.resolve({ ok: false, error: guardError });
    var token = getGithubToken();
    if (!token) return Promise.resolve({ ok: false, error: 'sem token do GitHub' });

    var branch = branchNameFor(imp);
    var commitMessage = 'feat(agent): ' + imp.title;
    var prTitle = 'feat(agent): ' + imp.title;
    var prBody = [
      'Melhoria executada pelo NASH AGENT 0.2 a partir do navegador.',
      '',
      '## Por quê',
      imp.why || '(sem motivo registrado)',
      '',
      '## O que muda',
      imp.changes || '(ver arquivos alterados)',
      '',
      '## Revisão necessária',
      'Esta PR foi aberta pelo agente e precisa de revisão humana antes de fundir. O agente só funde o próprio PR quando ele mesmo o criou, sem conflitos e com os checks aprovados.',
      '',
      'Arquivos alterados: ' + imp.edits.map(function (e) { return e.path; }).join(', ')
    ].join('\n');

    // Marca "executando" antes de tocar na rede.
    imp.status = 'executando';
    imp.branch = branch;
    updateImprovement(imp);
    log('execute', 'Executando "' + imp.title + '" na branch ' + branch + '…');

    var baseSha = null;
    var byPath = {};
    var paths = [];
    imp.edits.forEach(function (edit) {
      if (!byPath[edit.path]) { byPath[edit.path] = []; paths.push(edit.path); }
      byPath[edit.path].push(edit);
    });
    var prepared = {};
    var prepareChain = Promise.resolve();
    paths.forEach(function (path) {
      prepareChain = prepareChain.then(function () {
        return readRepoFile(path, token).then(function (current) {
          try {
            prepared[path] = {
              sha: current.sha,
              text: applyEditsToText(current.text, byPath[path])
            };
          } catch (e) {
            throw new Error('Edição falhou em ' + path + ': ' + e.message + ' Nenhuma branch foi criada.');
          }
        });
      });
    });

    return prepareChain.then(function () {
      return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/ref/heads/main', 'GET', token);
    }).then(function (ref) {
      baseSha = ref && ref.object && ref.object.sha;
      if (!baseSha) throw new Error('Não consegui ler a main do repositório.');
      return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/refs', 'POST', token, {
        ref: 'refs/heads/' + branch,
        sha: baseSha
      });
    }).then(function () {
      var chain = Promise.resolve();
      paths.forEach(function (path) {
        chain = chain.then(function () {
          var body = {
            message: commitMessage,
            content: toBase64(prepared[path].text),
            branch: branch
          };
          if (prepared[path].sha) body.sha = prepared[path].sha;
          return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + path, 'PUT', token, body);
        });
      });
      return chain;
    }).then(function () {
      return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pulls', 'POST', token, {
        title: prTitle,
        head: branch,
        base: 'main',
        body: prBody
      });
    }).then(function (pr) {
        var prUrl = (pr && pr.html_url) || ('https://github.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pull/' + (pr && pr.number));
        var prNumber = pr && pr.number ? pr.number : null;
        imp.status = 'pr-aberta';
        imp.prUrl = prUrl;
        imp.prNumber = prNumber;
        updateImprovement(imp);
        recordExecution({
          at: nowISO(),
          improvementId: imp.id,
          title: imp.title,
          branch: branch,
          prUrl: prUrl,
          prNumber: prNumber,
          result: 'pr-aberta'
        });
        log('execute', 'PR aberta para "' + imp.title + '": ' + prUrl);
        return { ok: true, branch: branch, prUrl: prUrl, prNumber: prNumber };
      })
      .catch(function (err) {
        var message = scrubToken(err && err.message ? err.message : 'erro desconhecido', token);
        imp.status = 'pendente';
        imp.branch = null;
        updateImprovement(imp);
        log('execute', 'Falha ao executar "' + imp.title + '": ' + message);
        return { ok: false, error: message };
      });
  }

  // Lista as PRs abertas do agente (branch nash/evolucao-*).
  function listPullRequests() {
    var token = getGithubToken();
    if (!token) return Promise.resolve({ ok: false, error: 'sem token do GitHub' });
    return ghFetch('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pulls?state=open&per_page=20', 'GET', token)
      .then(function (prs) {
        var mine = (prs || []).filter(function (pr) {
          return pr && pr.head && pr.head.ref && pr.head.ref.indexOf('nash/evolucao-') === 0;
        }).map(function (pr) {
          return {
            number: pr.number,
            title: pr.title,
            url: pr.html_url,
            branch: pr.head.ref,
            state: pr.state
          };
        });
        return { ok: true, prs: mine };
      })
      .catch(function (err) {
        return { ok: false, error: scrubToken(err && err.message ? err.message : 'erro desconhecido', token) };
      });
  }

  // ---------- fundir o próprio PR (com guardas) ----------
  // O agente SÓ funde um PR quando TODAS as condições abaixo valem:
  //   1. o PR foi criado pelo próprio agente: o autor é o dono do
  //      token do GitHub e a branch começa com 'nash/evolucao-';
  //   2. o PR está mergeável, sem conflitos (mergeable e
  //      mergeable_state 'clean');
  //   3. os checks do head SHA passaram: nenhum check falhando ou
  //      pendente (sem checks configurados, nada impede o merge).
  // Qualquer condição não atendida impede o merge. O agente NUNCA
  // funde PR criado por outra pessoa, com conflitos ou com checks
  // falhando. O merge (PUT /pulls/{n}/merge) só acontece no fim,
  // depois de todas as verificações, e nunca entra no ciclo
  // automático: o merge é sempre uma chamada explícita.
  function mergeOwnPullRequest(prNumber) {
    var token = getGithubToken();
    if (!token) return Promise.resolve({ ok: false, merged: false, reason: 'sem token do GitHub' });
    var number = parseInt(prNumber, 10);
    if (!number) return Promise.resolve({ ok: false, merged: false, reason: 'número de PR inválido' });
    var base = '/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO;
    function refuse(reason) {
      log('merge', 'Merge recusado para o PR #' + number + ': ' + reason);
      return { ok: false, merged: false, reason: reason };
    }
    return ghFetch('/user', 'GET', token).then(function (me) {
      var owner = me && me.login ? String(me.login) : '';
      return ghFetch(base + '/pulls/' + number, 'GET', token).then(function (pr) {
        if (!pr || !pr.user) throw new Error('PR #' + number + ' não encontrado.');
        var author = String(pr.user.login || '');
        var branch = pr.head && pr.head.ref ? String(pr.head.ref) : '';
        if (!owner || author !== owner) return refuse('o PR não foi criado pelo próprio agente (autor: ' + author + ').');
        if (branch.indexOf('nash/evolucao-') !== 0) return refuse('a branch do PR não é do agente (' + branch + ').');
        if (pr.state !== 'open') return refuse('o PR não está aberto.');
        if (pr.merged) return refuse('o PR já foi fundido.');
        if (pr.mergeable !== true || pr.mergeable_state !== 'clean') return refuse('o PR tem conflitos ou não está mergeável (mergeable_state: ' + pr.mergeable_state + ').');
        var sha = pr.head && pr.head.sha ? String(pr.head.sha) : '';
        if (!sha) return refuse('sem SHA do head para verificar os checks.');
        return ghFetch(base + '/commits/' + sha + '/check-runs?per_page=100', 'GET', token).then(function (runs) {
          var list = (runs && runs.check_runs) || [];
          for (var i = 0; i < list.length; i++) {
            var run = list[i];
            if (run.status !== 'completed') return refuse('check pendente: ' + run.name + ' (' + run.status + ').');
            if (['failure', 'cancelled', 'timed_out', 'action_required'].indexOf(run.conclusion) !== -1) return refuse('check falhando: ' + run.name + ' (' + run.conclusion + ').');
          }
          return ghFetch(base + '/commits/' + sha + '/status', 'GET', token).then(function (status) {
            var state = status && status.state ? String(status.state) : '';
            var statuses = (status && status.statuses) || [];
            if (state === 'failure' || state === 'error') return refuse('status combinado do commit: ' + state + '. ');
            if (state === 'pending' && statuses.length) return refuse('checks ainda pendentes no commit.');
            return ghFetch(base + '/pulls/' + number + '/merge', 'PUT', token, { merge_method: 'merge' }).then(function (merged) {
              if (!merged || !merged.merged) return refuse('o GitHub não confirmou o merge.');
              log('merge', 'PR #' + number + ' fundido pelo agente (próprio PR, sem conflitos, checks aprovados).');
              var imp = listImprovements().filter(function (p) { return p.prNumber === number; })[0];
              if (imp) { imp.status = 'fundida'; updateImprovement(imp); }
              return { ok: true, merged: true, reason: 'PR próprio fundido: sem conflitos e com os checks aprovados.' };
            });
          });
        });
      });
    }).catch(function (err) {
      var message = scrubToken(err && err.message ? err.message : 'erro desconhecido', token);
      log('merge', 'Falha ao verificar o PR #' + number + ' para merge: ' + message);
      return { ok: false, merged: false, reason: message };
    });
  }

  // ---------- ciclo do agente (0.1, agora terminando em EXECUÇÃO) ----------

  // 1. PERCEBER — estado atual, sem tocar na rede e sem ler chaves.
  function perceive() {
    var r = router();
    var providers = [];
    var names = ['gemini', 'groq', 'openrouter', 'mistral', 'cloudflare', 'nvidia', 'cohere', 'sambanova'];
    var config = null;
    try { config = r && typeof r.getConfig === 'function' ? r.getConfig() : null; } catch (e) { config = null; }
    names.forEach(function (name) {
      var hasKey = false;
      try { hasKey = !!(r && typeof r.getKey === 'function' && r.getKey(name)); } catch (e) { hasKey = false; }
      providers.push({
        name: name,
        hasKey: hasKey,
        enabled: !!(config && config[name] && config[name].enabled !== false)
      });
    });
    var withKey = providers.filter(function (p) { return p.hasKey; }).map(function (p) { return p.name; });
    var improvements = listImprovements();
    var pending = improvements.filter(function (p) { return p.status === 'pendente'; }).length;
    var executable = improvements.filter(function (p) { return p.status === 'pendente' && p.edits && p.edits.length; }).length;
    return {
      at: nowISO(),
      goal: loadJSON(GOAL_KEY, '') || '',
      routerAvailable: !!r,
      providersWithKey: withKey,
      providers: providers,
      openImprovements: pending,
      executableImprovements: executable,
      totalImprovements: improvements.length,
      githubToken: getGithubStatus().hasToken,
      logEntries: getLog().length
    };
  }

  // 2. PLANEJAR — 2 a 4 passos curtos em pt-BR para a meta. O ciclo
  // agora termina EXECUTANDO a próxima melhoria, não só propondo.
  function plan(state, goal) {
    var g = String(goal || '').toLowerCase();
    var steps = [
      { id: 'perceber', action: 'perceive', text: 'Levantar o estado atual: provedores com chave, melhorias pendentes e log de evolução.' }
    ];
    if (/gemini|modelo|404/.test(g)) {
      steps.push({ id: 'testar-gemini', action: 'test-gemini', text: 'Testar o Gemini com a chave salva e verificar qual modelo foi descoberto.' });
    } else if (/mistral|402|cr[eé]dito/.test(g)) {
      steps.push({ id: 'testar-mistral', action: 'test-mistral', text: 'Testar o Mistral e registrar o erro exato para decidir o próximo passo.' });
    } else if (/groq|openrouter|cadastro|desbloquear|conta/.test(g)) {
      steps.push({ id: 'testar-provedores', action: 'test-all', text: 'Testar os provedores com chave para atualizar o estado das melhorias.' });
    } else if (/melhoria|evolu/.test(g)) {
      steps.push({ id: 'testar-provedores', action: 'test-all', text: 'Testar todos os provedores com chave para atualizar o estado das melhorias.' });
    }
    var top = topExecutable();
    if (top) {
      steps.push({
        id: 'executar-melhoria', action: 'execute',
        text: 'Executar a melhoria "' + top.title + '" (branch + PR no GitHub).',
        improvementId: top.id
      });
    }
    steps.push({ id: 'raciocinar', action: 'reason', text: 'Pedir ao melhor provedor disponível um resumo do estado e o próximo passo.' });
    steps.push({ id: 'registrar', action: 'remember', text: 'Registrar o resultado do ciclo no log de evolução.' });
    return steps.slice(0, 4);
  }

  // Resumo curto do estado para o prompt de raciocínio. Sem chaves.
  function stateSummary(state) {
    var withKey = state.providersWithKey.length ? state.providersWithKey.join(', ') : 'nenhum';
    return 'Meta: ' + (state.goal || '(sem meta)') +
      '. Provedores com chave salva: ' + withKey +
      '. Melhorias pendentes: ' + state.openImprovements + ' de ' + state.totalImprovements +
      ' (' + state.executableImprovements + ' executáveis). Token do GitHub: ' + (state.githubToken ? 'salvo' : 'sem token') +
      '. Roteador disponível: ' + (state.routerAvailable ? 'sim' : 'não') + '.';
  }

  // 3. AGIR — executa um passo. Sempre resolve { ok, detail }:
  // nunca deixa o ciclo travar por causa de um passo.
  function actStep(step, state) {
    var r = router();
    function fail(detail) {
      return Promise.resolve({ step: step.id, ok: false, detail: detail });
    }
    function done(detail, extra) {
      var res = { step: step.id, ok: true, detail: detail };
      if (extra) {
        Object.keys(extra).forEach(function (k) { res[k] = extra[k]; });
      }
      return Promise.resolve(res);
    }
    if (step.action === 'perceive') {
      return done('Estado levantado: ' + stateSummary(state));
    }
    if (step.action === 'remember') {
      return done('Ciclo registrado no log de evolução.');
    }
    if (step.action === 'execute') {
      var top = step.improvementId ? findImprovement(step.improvementId) : topExecutable();
      if (!top) return fail('Nenhuma melhoria pendente com edições para executar.');
      return executeImprovement(top).then(function (res) {
        if (res.ok) {
          return { step: step.id, ok: true, detail: 'Melhoria executada: PR aberta — ' + res.prUrl, prUrl: res.prUrl, branch: res.branch };
        }
        return { step: step.id, ok: false, detail: 'Execução falhou: ' + (res.error || 'erro desconhecido') };
      });
    }
    if (!r) return fail('Roteador indisponível — carregue o Nash com o nash-router.js.');
    if (step.action === 'test-gemini' || step.action === 'test-mistral') {
      var name = step.action === 'test-gemini' ? 'gemini' : 'mistral';
      if (typeof r.testProvider !== 'function') return fail('Diagnóstico indisponível nesta versão do roteador.');
      return r.testProvider(name).then(function (res) {
        var detail = res.label + ': ' + (res.ok ? 'OK' : 'falhou — ' + (res.error || 'erro desconhecido')) +
          (res.model ? ' (modelo: ' + res.model + ')' : '');
        return { step: step.id, ok: !!res.ok, detail: detail, provider: name, model: res.model || null };
      }).catch(function (e) {
        return { step: step.id, ok: false, detail: 'Teste falhou: ' + (e && e.message ? e.message : 'erro desconhecido') };
      });
    }
    if (step.action === 'test-all') {
      if (typeof r.testAll !== 'function') return fail('Diagnóstico indisponível nesta versão do roteador.');
      return r.testAll().then(function (results) {
        var okCount = (results || []).filter(function (x) { return x.ok; }).length;
        var detail = 'Testados ' + (results || []).length + ' provedores, ' + okCount + ' OK: ' +
          (results || []).map(function (x) {
            return x.label + ' ' + (x.ok ? 'OK' : 'falhou — ' + (x.error || '?'));
          }).join('; ');
        return { step: step.id, ok: okCount > 0, detail: detail };
      }).catch(function (e) {
        return { step: step.id, ok: false, detail: 'Teste falhou: ' + (e && e.message ? e.message : 'erro desconhecido') };
      });
    }
    if (step.action === 'reason') {
      if (typeof r.chat !== 'function') return fail('Chat do roteador indisponível.');
      var prompt = 'Você é o NASH AGENT, o agente do projeto Nash. ' +
        stateSummary(state) +
        ' Responda em até 3 linhas, em pt-BR: qual é o próximo passo mais útil agora e por quê?';
      return r.chat([{ role: 'user', content: prompt }]).then(function (res) {
        if (!res || res.provider === 'local-fallback') {
          return { step: step.id, ok: false, detail: 'Sem IA real — só há fallback local. O raciocínio ficou para o próximo ciclo, com provedor.' };
        }
        var text = String(res.text || '').trim().slice(0, 500);
        return { step: step.id, ok: true, detail: text, provider: res.provider, model: res.model || null };
      }).catch(function (e) {
        return { step: step.id, ok: false, detail: 'Raciocínio falhou: ' + (e && e.message ? e.message : 'erro desconhecido') };
      });
    }
    return fail('Ação desconhecida: ' + step.action);
  }

  // 4. VERIFICAR — o resultado bate com a meta? Valeu se ao menos um
  // passo de fundo (teste, raciocínio ou execução) deu certo.
  // Perceber e registrar não contam.
  function verify(goal, results) {
    var substantive = (results || []).filter(function (x) {
      return ['test-gemini', 'test-mistral', 'test-all', 'reason', 'execute'].indexOf(x.action) !== -1;
    });
    var okCount = substantive.filter(function (x) { return x.ok; }).length;
    var summary = okCount + ' de ' + substantive.length + ' passos de fundo concluídos. ' +
      substantive.map(function (x) { return x.step + ': ' + (x.ok ? 'ok' : 'falhou'); }).join('; ');
    return { ok: okCount > 0, goal: goal, summary: summary };
  }

  // 5. CICLO COMPLETO — perceber → planejar → agir → verificar →
  // lembrar. Resolve com o relatório do ciclo; nunca rejeita por
  // causa de um passo que falhou (a falha vira registro no log).
  function runCycle(goal) {
    var goalText = String(goal || getGoal() || '').trim();
    var state = perceive();
    log('perceive', 'Meta: ' + (goalText || '(sem meta)') + '. ' + stateSummary(state));
    var steps = plan(state, goalText);
    log('plan', 'Plano (' + steps.length + ' passos): ' + steps.map(function (s) { return s.text; }).join(' | '));
    var chain = Promise.resolve([]);
    steps.forEach(function (step) {
      chain = chain.then(function (results) {
        return actStep(step, state).then(function (res) {
          // Guarda a ação junto com o id: o verify() decide por ação.
          res.action = step.action;
          log('act', '[' + step.id + '] ' + res.detail);
          results.push(res);
          return results;
        });
      });
    });
    return chain.then(function (results) {
      var verdict = verify(goalText, results);
      log('verify', verdict.summary);
      log('remember', 'Ciclo concluído para a meta "' + (goalText || '(sem meta)') + '": ' + (verdict.ok ? 'progresso registrado.' : 'sem progresso de fundo — tentar de novo com provedor.'));
      return { goal: goalText, state: state, steps: steps, results: results, verdict: verdict, log: getLog() };
    });
  }

  function setGoal(text) {
    var goalText = String(text || '').trim();
    saveJSON(GOAL_KEY, goalText);
    log('goal', 'Meta definida: ' + (goalText || '(sem meta)'));
    return runCycle(goalText);
  }

  function getGoal() {
    return loadJSON(GOAL_KEY, '') || '';
  }

  // ---------- compatibilidade com o 0.1 (nomes antigos) ----------

  // O 0.1 chamava melhorias de "propostas". Os nomes antigos seguem
  // funcionando como apelidos, para nada quebrado no App.js antigo.
  function listProposals() { return listImprovements(); }
  function proposeEvolution(text) {
    var created = createImprovement(text, []);
    return created;
  }
  function markProposal(id, status) {
    var map = { proposta: 'pendente', aplicada: 'fundida', recusada: 'recusada' };
    return markImprovement(id, map[status] || status);
  }
  function exportProposal(id) { return exportImprovement(id); }

  var api = {
    // Executor (0.2)
    setGithubToken: setGithubToken,
    clearGithubToken: clearGithubToken,
    getGithubStatus: getGithubStatus,
    executeImprovement: executeImprovement,
    listPullRequests: listPullRequests,
    mergeOwnPullRequest: mergeOwnPullRequest,
    getExecutions: getExecutions,
    // Melhorias (0.2)
    createImprovement: createImprovement,
    listImprovements: listImprovements,
    markImprovement: markImprovement,
    exportImprovement: exportImprovement,
    seedImprovements: seedImprovements,
    topExecutable: topExecutable,
    applyEditToText: applyEditToText,
    applyEditsToText: applyEditsToText,
    // Ciclo do agente
    setGoal: setGoal,
    getGoal: getGoal,
    runCycle: runCycle,
    perceive: perceive,
    plan: plan,
    getLog: getLog,
    // Compatibilidade 0.1
    proposeEvolution: proposeEvolution,
    listProposals: listProposals,
    markProposal: markProposal,
    exportProposal: exportProposal,
    seedProposals: seedImprovements
  };

  // Na primeira abertura, semeia as 3 melhorias reais do estado atual
  // (ou migra as propostas do 0.1, se existirem).
  try { seedImprovements(); } catch (e) { /* sem storage: segue sem sementes */ }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.NashAgent = api;

})(typeof window !== 'undefined' ? window : globalThis);
