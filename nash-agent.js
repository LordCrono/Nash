/**
 * NASH AGENT 0.1 — Núcleo do agente do Nash
 * ------------------------------------------
 * O Nash deixa de ser só um chat que responde e passa a ser um
 * AGENTE: ele percebe o próprio estado, planeja, age, verifica o
 * resultado e lembra — sempre junto com o Muse, nunca sozinho.
 *
 * Ciclo do agente (perceive → plan → act → verify → remember):
 *   1. perceber — levanta o estado: provedores com chave salva,
 *      último diagnóstico, propostas abertas, log de evolução.
 *   2. planejar — monta 2 a 4 passos curtos em pt-BR para a meta.
 *   3. agir — executa cada passo: testar provedor (NashRouter),
 *      raciocinar com a melhor IA disponível, criar proposta.
 *   4. verificar — confere se o resultado bate com a meta.
 *   5. lembrar — grava tudo no log de evolução (localStorage).
 *
 * REGRAS DE SEGURANÇA (nunca mudam sem revisão humana):
 * - O agente NUNCA muda arquivos de produção, chaves, configurações
 *   ou pagamentos. Ele só PROPÕE — quem aplica é uma pessoa (ou o
 *   Muse, por PR revisada).
 * - O agente NUNCA lê valores de chave: só verifica se existe chave
 *   salva (sim/não) e mostra o erro HTTP do provedor.
 * - O agente NUNCA inventa que uma IA respondeu: se só há fallback
 *   local, o passo de raciocínio é marcado como "sem IA real".
 * - Tudo que o agente faz fica no log de evolução, neste navegador.
 *
 * Uso no navegador (depois de nash-router.js, antes de App.js):
 *   <script src="nash-router.js" defer></script>
 *   <script src="nash-agent.js" defer></script>
 *   <script src="App.js"></script>
 *   // window.NashAgent.setGoal('fazer o Gemini responder de verdade')
 *   // window.NashAgent.listProposals()
 *
 * Uso em Node para teste:
 *   const Agent = require('./nash-agent.js');
 */

(function (global) {
  'use strict';

  var STORAGE_PREFIX = 'nash:';
  var LOG_KEY = STORAGE_PREFIX + 'agent-log';
  var PROPOSALS_KEY = STORAGE_PREFIX + 'agent-proposals';
  var GOAL_KEY = STORAGE_PREFIX + 'agent-goal';
  var MAX_LOG_ENTRIES = 200;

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

  // ---------- propostas de evolução ----------

  function listProposals() {
    var list = loadJSON(PROPOSALS_KEY, []);
    return Array.isArray(list) ? list.slice() : [];
  }

  function saveProposals(list) {
    saveJSON(PROPOSALS_KEY, list);
  }

  // Cria uma proposta a partir de texto livre. Primeira linha vira o
  // título (até 80 caracteres); o resto vira o motivo. Nunca altera
  // nada fora do localStorage — propor não é aplicar.
  function proposeEvolution(text) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    var lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var title = lines[0] || raw;
    if (title.length > 80) title = title.slice(0, 77) + '...';
    var why = lines.slice(1).join('\n') || raw;
    var proposal = {
      id: newId('prop'),
      title: title,
      why: why,
      changes: '',
      status: 'proposta',
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    var list = listProposals();
    list.push(proposal);
    saveProposals(list);
    log('propose', 'Proposta criada: ' + proposal.title);
    return proposal;
  }

  function markProposal(id, status) {
    var allowed = ['proposta', 'aplicada', 'recusada'];
    if (allowed.indexOf(status) === -1) return null;
    var list = listProposals();
    var found = null;
    list.forEach(function (p) {
      if (p.id === id) {
        p.status = status;
        p.updatedAt = nowISO();
        found = p;
      }
    });
    if (!found) return null;
    saveProposals(list);
    log('propose', 'Proposta "' + found.title + '" marcada como ' + status + '.');
    return found;
  }

  function exportProposal(id) {
    var found = null;
    listProposals().forEach(function (p) {
      if (p.id === id) found = p;
    });
    if (!found) return null;
    var lines = [
      '# Proposta de evolução — ' + found.title,
      '',
      '**Status:** ' + found.status,
      '**Criada em:** ' + found.createdAt,
      '**Atualizada em:** ' + found.updatedAt,
      '',
      '## Por quê',
      found.why || '(sem motivo registrado)',
      '',
      '## O que muda',
      found.changes || '(a definir na revisão)',
      '',
      '## Origem',
      'NASH AGENT 0.1 — proposta local, criada no navegador. ',
      'Propor não é aplicar: a mudança só vai para o repositório ',
      'depois de revisão humana, via PR.'
    ];
    return lines.join('\n');
  }

  // Sementes reais, do estado atual do Nash em 05/12/2026. Só cria
  // quando ainda não existe nenhuma proposta salva.
  function seedProposals() {
    if (listProposals().length) return listProposals();
    var seeds = [
      {
        title: 'Gemini: descoberta automática de modelo',
        why: 'O roteador fixava o modelo gemini-2.5-flash e o Google devolvia HTTP 404 com as chaves novas do AI Studio (formato AQ.). A chave estava salva e válida, mas o nome do modelo não existia mais para aquela conta.',
        changes: 'No roteador, antes de chamar o generateContent, listar os modelos com GET /v1beta/models?key=, escolher um flash estável (nunca experimental) e guardar a escolha por 7 dias. O diagnóstico (Testar conexão) passa a mostrar o modelo realmente usado.'
      },
      {
        title: 'Mistral 402: verificar créditos gratuitos e modelo alternativo',
        why: 'O teste de conexão retorna HTTP 402 no Mistral mesmo com a chave salva — 402 é "pagamento necessário", ou seja, a conta pode estar sem créditos gratuitos ou o modelo escolhido não está no plano gratuito.',
        changes: 'Abrir o console.mistral.ai e confirmar se o modo gratuito está ativo e se há créditos; testar mistral-small-latest e, como alternativa, ministral-8b-latest. Se o gratuito exigir verificação por telefone, documentar o passo a passo em HYBRID.md.'
      },
      {
        title: 'Groq e OpenRouter: desbloquear o cadastro pelo iPhone',
        why: 'O Groq recusa o cadastro (signup_blocked: a conta não pertence a nenhuma organização, pede convite de administrador) e o OpenRouter trava na verificação humana do Cloudflare (Turnstile) no navegador da nuvem. Sem esses dois, o Nash perde seus provedores mais rápidos e variados.',
        changes: 'Tentar o cadastro do Groq com outro e-mail ou com convite de organização; concluir o Turnstile do OpenRouter no navegador do próprio iPhone (não no da nuvem) e criar a chave gratuita. Registrar o resultado em HYBRID.md e no log de evolução.'
      }
    ];
    var list = seeds.map(function (s) {
      return {
        id: newId('prop'),
        title: s.title,
        why: s.why,
        changes: s.changes,
        status: 'proposta',
        createdAt: nowISO(),
        updatedAt: nowISO()
      };
    });
    saveProposals(list);
    log('propose', '3 propostas iniciais criadas a partir do estado atual do Nash.');
    return list;
  }

  // ---------- ciclo do agente ----------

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
    var proposals = listProposals();
    var open = proposals.filter(function (p) { return p.status === 'proposta'; }).length;
    return {
      at: nowISO(),
      goal: loadJSON(GOAL_KEY, '') || '',
      routerAvailable: !!r,
      providersWithKey: withKey,
      providers: providers,
      openProposals: open,
      totalProposals: proposals.length,
      logEntries: getLog().length
    };
  }

  // 2. PLANEJAR — 2 a 4 passos curtos em pt-BR para a meta.
  // Regras fixas (sem depender de IA): a meta escolhe o passo
  // específico; raciocinar e registrar sempre fecham o ciclo.
  function plan(state, goal) {
    var g = String(goal || '').toLowerCase();
    var steps = [
      { id: 'perceber', action: 'perceive', text: 'Levantar o estado atual: provedores com chave, propostas abertas e log de evolução.' }
    ];
    if (/gemini|modelo|404/.test(g)) {
      steps.push({ id: 'testar-gemini', action: 'test-gemini', text: 'Testar o Gemini com a chave salva e verificar qual modelo foi descoberto.' });
    } else if (/mistral|402|cr[eé]dito/.test(g)) {
      steps.push({ id: 'testar-mistral', action: 'test-mistral', text: 'Testar o Mistral e registrar o erro exato para decidir o próximo passo.' });
    } else if (/groq|openrouter|cadastro|desbloquear|conta/.test(g)) {
      steps.push({
        id: 'propor-desbloqueio', action: 'propose',
        text: 'Criar proposta com o passo a passo para desbloquear o cadastro do provedor.',
        proposal: {
          title: 'Desbloquear cadastro do provedor',
          why: 'Meta do usuário: ' + (goal || ''),
          changes: 'Passo a passo de desbloqueio a definir na revisão, com o resultado registrado no log.'
        }
      });
    } else if (/proposta|evolu/.test(g)) {
      steps.push({ id: 'revisar-propostas', action: 'test-all', text: 'Testar todos os provedores com chave para atualizar o estado das propostas.' });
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
      '. Propostas abertas: ' + state.openProposals + ' de ' + state.totalProposals +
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
    if (step.action === 'propose') {
      var p = step.proposal || { title: step.text, why: stateSummary(state), changes: '' };
      var created = proposeEvolution(p.title + '\n' + p.why);
      if (created && p.changes) {
        created.changes = p.changes;
        created.updatedAt = nowISO();
        var list = listProposals();
        list.forEach(function (x) { if (x.id === created.id) x.changes = p.changes; });
        saveProposals(list);
      }
      return done('Proposta criada: ' + (created ? created.title : step.text));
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

  // 4. VERIFICAR — o resultado bate com a meta? Regra simples e
  // honesta: valeu se ao menos um passo de fundo (teste, raciocínio
  // ou proposta) deu certo. Perceber e registrar não contam.
  function verify(goal, results) {
    var substantive = (results || []).filter(function (x) {
      return ['test-gemini', 'test-mistral', 'test-all', 'reason', 'propose'].indexOf(x.action) !== -1;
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

  var api = {
    setGoal: setGoal,
    getGoal: getGoal,
    runCycle: runCycle,
    perceive: perceive,
    plan: plan,
    getLog: getLog,
    proposeEvolution: proposeEvolution,
    listProposals: listProposals,
    markProposal: markProposal,
    exportProposal: exportProposal,
    seedProposals: seedProposals
  };

  // Na primeira abertura, semeia as 3 propostas reais do estado atual.
  try { seedProposals(); } catch (e) { /* sem storage: segue sem sementes */ }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.NashAgent = api;

})(typeof window !== 'undefined' ? window : globalThis);
