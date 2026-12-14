/**
 * NASH FASE 1 — Motor de missões (nash-mission.js)
 * -------------------------------------------------
 * Menos demonstração, mais execução. Uma missão é um trabalho real:
 * ela tem etapas, guarda um checkpoint em localStorage depois de
 * CADA etapa concluída (fechar o navegador e voltar depois continua
 * de onde parou), tenta de novo uma vez quando o erro é recuperável
 * e nunca diz que terminou sem apresentar evidência.
 *
 * Regras duras deste arquivo:
 * - CUSTO ZERO: nenhuma etapa pode pedir pagamento, cartão ou chave
 *   paga. A guarda `assertZeroCost` recusa a missão antes de qualquer
 *   rede se alguma etapa declarar isso.
 * - NUNCA INVENTAR RESULTADO: só entra em `files[]` um arquivo com
 *   bytes reais verificados (content-type image/* + magic bytes).
 *   Uma imagem que não chegou é falha, com o erro exato — nunca um
 *   PNG falso.
 * - NUNCA REPETIR ETAPA: uma etapa com status "ok" não roda de novo
 *   num `resumeMission`. Só a etapa que falhou (ou a próxima) roda.
 * - SEM CHAVES: a geração de imagem usa a API gratuita do
 *   Pollinations, sem chave, sem cadastro, sem pagamento.
 *
 * Armazenamento: localStorage (`nash:missions`, `nash:skills`).
 * Se o localStorage não existir (modo privado, Node), usa uma
 * memória em RAM — a missão continua, só não sobrevive ao reload.
 */

(function (global) {
  "use strict";

  var STORE_MISSIONS = "nash:missions";
  var STORE_SKILLS = "nash:skills";
  var IMAGE_TIMEOUT_MS = 60000;
  var RETRY_BACKOFF_MS = 1500;
  var MAX_LOG_MISSIONS = 50;

  // ---------- Armazenamento (localStorage com fallback em RAM) ----------
  var memoryStore = {};
  var storage = (function () {
    try {
      if (global.localStorage) {
        var probe = "__nash_probe__";
        global.localStorage.setItem(probe, "1");
        global.localStorage.removeItem(probe);
        return global.localStorage;
      }
    } catch (e) {
      /* sem localStorage: cai para a memória em RAM */
    }
    return {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(memoryStore, k)
          ? memoryStore[k]
          : null;
      },
      setItem: function (k, v) {
        memoryStore[k] = String(v);
      },
      removeItem: function (k) {
        delete memoryStore[k];
      }
    };
  })();

  function loadJson(key, fallback) {
    try {
      var raw = storage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* armazenamento cheio/indisponível: a missão segue em RAM */
    }
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "imagem";
  }

  // ---------- Guarda de custo zero ----------
  // Uma missão só roda se for declaradamente gratuita e nenhuma etapa
  // pedir pagamento, cartão ou chave paga. Qualquer outra coisa é
  // recusada ANTES de qualquer chamada de rede.
  function assertZeroCost(def) {
    if (!def || typeof def !== "object") {
      throw new Error("zero-cost: definição de missão inválida.");
    }
    if (def.cost && def.cost !== "free") {
      throw new Error(
        "zero-cost: missão recusada — custo declarado '" + def.cost +
        "'. Só missões gratuitas entram no NASH."
      );
    }
    (def.steps || []).forEach(function (step) {
      if (step.needsPayment || step.needsCard || step.needsPaidKey) {
        throw new Error(
          "zero-cost: etapa '" + (step.label || step.id) +
          "' recusada — pede pagamento, cartão ou chave paga."
        );
      }
    });
  }

  // ---------- Registro de missões ----------
  function loadMissions() {
    var list = loadJson(STORE_MISSIONS, []);
    return Array.isArray(list) ? list : [];
  }

  function saveMissions(list) {
    saveJson(STORE_MISSIONS, list.slice(-MAX_LOG_MISSIONS));
  }

  function findMission(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function upsertMission(record) {
    var list = loadMissions();
    var existing = findMission(list, record.id);
    if (existing) {
      var idx = list.indexOf(existing);
      list[idx] = record;
    } else {
      list.push(record);
    }
    record.updatedAt = nowIso();
    saveMissions(list);
    return record;
  }

  // Erros recuperáveis: rede caiu, timeout, 429, 408 e 5xx.
  // 4xx (exceto 429) e erros de validação NÃO são recuperáveis.
  function isRecoverable(error) {
    if (!error) return false;
    if (error.recoverable === false) return false;
    if (error.name === "AbortError" || error.name === "TimeoutError") return true;
    if (error.httpStatus) {
      var s = error.httpStatus;
      return s === 408 || s === 429 || (s >= 500 && s <= 599);
    }
    // TypeError de fetch = rede indisponível (offline, DNS, CORS).
    if (error.name === "TypeError") return true;
    return false;
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  // Missões em execução agora (evita rodar a mesma duas vezes).
  var running = {};

  // Arquivos produzidos nesta sessão da página (Blob + object URL).
  // Não vão para o localStorage: bytes grandes não cabem lá. A URL
  // do gerador fica no registro e permite baixar a imagem de novo.
  var sessionFiles = {};

  // Bytes da imagem nesta sessão (para retomar sem baixar de novo).
  // Depois de recarregar a página eles somem — aí a etapa
  // "pedir-imagem" é considerada obsoleta e roda de novo.
  var sessionBytes = {};

  function runStep(record, stepDef, ctx, opts, onStep) {
    var stepRec = null;
    record.steps.forEach(function (s) {
      if (s.id === stepDef.id) stepRec = s;
    });
    if (!stepRec) {
      stepRec = {
        id: stepDef.id,
        label: stepDef.label,
        status: "pending",
        attempts: 0,
        error: null,
        durationMs: 0,
        startedAt: null,
        finishedAt: null
      };
      record.steps.push(stepRec);
    }

    // Etapa já concluída: nunca roda de novo (checkpoint) — a não
    // ser que a etapa declare que está obsoleta neste contexto
    // (ex.: os bytes da imagem sumiram após recarregar a página).
    if (stepRec.status === "ok") {
      if (typeof stepDef.stale === "function" && stepDef.stale(ctx, record)) {
        stepRec.status = "pending";
        stepRec.error = null;
        upsertMission(record);
        if (onStep) onStep(record, stepRec, "stale");
      } else {
        if (onStep) onStep(record, stepRec, "skipped");
        return Promise.resolve(stepRec);
      }
    }

    stepRec.status = "running";
    stepRec.startedAt = nowIso();
    upsertMission(record);
    if (onStep) onStep(record, stepRec, "running");

    var started = Date.now();
    var attempt = 0;

    function attemptOnce() {
      attempt++;
      stepRec.attempts = attempt;
      return Promise.resolve()
        .then(function () {
          return stepDef.run(ctx, opts);
        })
        .then(function () {
          stepRec.status = "ok";
          stepRec.error = null;
          stepRec.finishedAt = nowIso();
          stepRec.durationMs = Date.now() - started;
          upsertMission(record);
          if (onStep) onStep(record, stepRec, "ok");
          return stepRec;
        })
        .catch(function (err) {
          // Uma única nova tentativa, só para erro recuperável.
          if (attempt === 1 && isRecoverable(err)) {
            return sleep(RETRY_BACKOFF_MS).then(attemptOnce);
          }
          var message = err && err.message ? err.message : String(err);
          stepRec.status = "failed";
          stepRec.error = message;
          stepRec.finishedAt = nowIso();
          stepRec.durationMs = Date.now() - started;
          upsertMission(record);
          if (onStep) onStep(record, stepRec, "failed");
          var fail = new Error(message);
          fail.stepId = stepDef.id;
          fail.stepLabel = stepDef.label;
          fail.httpStatus = err && err.httpStatus;
          throw fail;
        });
    }

    return attemptOnce();
  }

  function buildEvidence(record) {
    var elapsed =
      record.startedAt && record.finishedAt
        ? new Date(record.finishedAt) - new Date(record.startedAt)
        : null;
    return {
      missionId: record.id,
      kind: record.kind,
      title: record.title,
      asked: record.asked,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      elapsedMs: elapsed,
      toolsUsed: record.toolsUsed.slice(),
      identity:
        record.context && record.context.identity
          ? record.context.identity
          : null,
      steps: record.steps.map(function (s) {
        return {
          id: s.id,
          label: s.label,
          status: s.status,
          attempts: s.attempts,
          error: s.error,
          durationMs: s.durationMs
        };
      }),
      files: record.files.map(function (f) {
        return {
          name: f.name,
          size: f.size,
          type: f.type,
          sourceUrl: f.sourceUrl || null
        };
      }),
      nextStep: record.status === "done" ? null : record.nextStep || null
    };
  }

  function finishMission(record, status, nextStep) {
    record.status = status;
    record.finishedAt = nowIso();
    if (nextStep) record.nextStep = nextStep;
    record.evidence = buildEvidence(record);
    upsertMission(record);
    return record;
  }

  // Roda (ou continua) uma missão a partir da definição.
  // Se já existir um registro com o mesmo id, continua dele.
  function runMission(def, opts) {
    opts = opts || {};
    assertZeroCost(def);
    if (running[def.id]) {
      return Promise.reject(
        new Error("Missão '" + def.id + "' já está em execução.")
      );
    }
    running[def.id] = true;

    var list = loadMissions();
    var record = findMission(list, def.id);
    var resumed = !!record;
    if (!record) {
      record = {
        id: def.id,
        kind: def.kind,
        title: def.title,
        asked: def.asked,
        status: "running",
        steps: [],
        toolsUsed: def.toolsUsed ? def.toolsUsed.slice() : [],
        files: [],
        context: {},
        nextStep: null,
        evidence: null,
        createdAt: nowIso(),
        startedAt: nowIso(),
        finishedAt: null,
        updatedAt: nowIso()
      };
      upsertMission(record);
    } else if (record.status === "done") {
      delete running[def.id];
      return Promise.resolve(record);
    } else {
      record.status = "running";
      record.finishedAt = null;
      upsertMission(record);
    }

    // Contexto vivo da missão (bytes da imagem, URLs). Não vai para
    // o localStorage: só metadados entram no registro.
    var ctx = {
      record: record,
      resumed: resumed,
      fetchImpl: opts.fetchImpl || global.fetch || null,
      onStep: opts.onStep || null
    };
    if (sessionBytes[def.id]) {
      ctx.imageBytes = sessionBytes[def.id].bytes;
      ctx.contentType = sessionBytes[def.id].contentType;
    }
    if (record.context) {
      Object.keys(record.context).forEach(function (k) {
        ctx[k] = record.context[k];
      });
    }

    var chain = Promise.resolve();
    def.steps.forEach(function (stepDef) {
      chain = chain.then(function () {
        return runStep(record, stepDef, ctx, opts, opts.onStep);
      });
    });

    return chain
      .then(function () {
        // Missão concluída: marca as habilidades provadas por ela.
        if (def.kind === "gerar-imagem" || def.kind === "gerar-imagem-identidade") {
          markSkillTested("gerar-imagem", true, record.id);
        }
        if (resumed) {
          markSkillTested("motor-missoes", true, record.id);
        }
        return finishMission(record, "done", null);
      })
      .catch(function (err) {
        var failedStep = null;
        record.steps.forEach(function (s) {
          if (s.status === "failed") failedStep = s;
        });
        var next =
          "Corrigir a etapa '" +
          (failedStep ? failedStep.label : "desconhecida") +
          "' e retomar a missão — as etapas concluídas estão salvas.";
        return finishMission(record, "failed", next);
      })
      .then(function (finalRecord) {
        delete running[def.id];
        return finalRecord;
      })
      .catch(function (err) {
        delete running[def.id];
        throw err;
      });
  }

  // ---------- Missão 1: Gerar imagem (Pollinations, grátis, sem chave) ----------
  var POLLINATIONS_BASE = "https://image.pollinations.ai/prompt/";

  // ---------- Trava de identidade — NASH ID v1 ----------
  // Por que existe: o teste ao vivo de 2026-12-06 no site mandou só
  // texto para o Pollinations e voltou um homem aleatório (cabelo
  // longo liso, sem sorriso, sem piercings, peito nu tatuado, fundo
  // cinza, 560.514 bytes). O Pollinations é só texto: não aceita
  // foto de referência. A trava, aqui, é o máximo honesto que o
  // caminho gratuito entrega: o pedido do usuário SEMPRE carrega o
  // mapa exato de identidade (piercings, cabelo, roupa, cenário),
  // e a missão só roda se todos os marcadores estiverem no prompt.
  // A validação VISUAL continua humana: o motor não enxerga pixels
  // e nunca declara que a identidade passou sozinho — a evidência
  // traz o checklist com o veredicto "pendente" para o dono conferir
  // contra a foto exata. A trava de verdade (FaceID + Wan 2.1 no
  // ComfyUI) é outro motor; esta trava não finge ser ela.
  // A foto exata de referência NÃO vai para o repo (é a imagem do
  // dono, repo público): só o mapa, em IDENTIDADE.md.
  var NASH_IDENTITY = {
    version: "1.0",
    method: "NASH ID v1",
    referenceFile: "IDENTIDADE.md",
    exactImageLocal:
      "workspace/imagine_media/media-generation-nash-labio-cima-embaixo-0-1fc88576-1217-4cca-aff1-5609f84e3dcb.webp",
    exactImageApproved: "2026-12-06 — usuário: \"Está exata\"",
    promptEn:
      "same man in all photos: black curly mullet hair, thin mustache, silver chain, " +
      "single curved barbell eyebrow piercing only on right eyebrow (one ball above, one below, vertical), " +
      "septum horseshoe piercing, two studs above upper lip left and right, " +
      "two studs on lower lip edge left and right, one stud below lower lip only on left side, " +
      "no center lip piercing, heavy black gothic outfit SMOKY 2 with chains, " +
      "underground parking garage at night, blue and violet neon, smoke, photorealistic, no beautifying, no exaggeration"
  };

  // Checklist humana de validação (NASH-ID.md §6, adaptado): cada
  // item é conferido pelo dono, olhando a imagem gerada lado a lado
  // com a foto exata. Nenhum item é marcado pelo motor.
  var IDENTITY_CHECKLIST = [
    { id: "rosto", label: "Rosto igual ao da foto exata (formato, queixo, nariz, boca)" },
    { id: "cabelo", label: "Cabelo cacheado preto mullet, volume em cima e atrás, não liso nem arrumado" },
    { id: "sobrancelha", label: "Sobrancelha: 1 barra curva só na direita, 2 bolinhas na vertical, nada na esquerda" },
    { id: "septum", label: "Septum: ferradura com 2 bolinhas" },
    { id: "labio-superior", label: "Lábio superior: 2 studs ACIMA do lábio superior, esquerdo e direito" },
    { id: "labio-inferior", label: "Lábio inferior: 2 studs NA borda do lábio inferior, esquerdo e direito" },
    { id: "abaixo-labio", label: "Abaixo do lábio inferior: só 1 stud, do lado esquerdo, sem centro e sem lado direito" },
    { id: "roupa-cenario", label: "Roupa gótica preta SMOKY 2 com correntes, estacionamento subterrâneo, neon azul e violeta" }
  ];

  var IDENTITY_MARKERS = [
    { id: "sobrancelha", test: /barbell eyebrow piercing only on right eyebrow/i },
    { id: "septum", test: /septum horseshoe/i },
    { id: "labio-superior", test: /two studs above upper lip/i },
    { id: "labio-inferior", test: /two studs on lower lip edge/i },
    { id: "abaixo-labio", test: /one stud below lower lip only on left side/i },
    { id: "sem-centro", test: /no center lip piercing/i },
    { id: "cabelo", test: /black curly mullet/i },
    { id: "roupa", test: /SMOKY 2/i },
    { id: "cenario", test: /underground parking garage/i }
  ];

  var MAX_USER_PROMPT_LOCKED = 300;
  var MAX_LOCKED_PROMPT = 900;

  // Compõe o prompt travado: pedido do usuário + mapa exato.
  function buildIdentityPrompt(userPrompt) {
    var user = String(userPrompt || "").trim();
    return user + ", " + NASH_IDENTITY.promptEn;
  }

  // Verificação programática do prompt (não da imagem): garante que
  // nenhum marcador do mapa se perdeu na composição. A imagem em si
  // só o olho humano valida — ver IDENTITY_CHECKLIST.
  function checkIdentityPrompt(prompt) {
    var text = String(prompt || "");
    var missing = [];
    IDENTITY_MARKERS.forEach(function (m) {
      if (!m.test.test(text)) missing.push(m.id);
    });
    return { locked: missing.length === 0, missing: missing };
  }

  function detectImageFormat(bytes, contentType) {
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
      bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a &&
      bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
      return { type: "image/png", ext: "png" };
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return { type: "image/jpeg", ext: "jpg" };
    }
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
      bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 &&
      bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return { type: "image/webp", ext: "webp" };
    }
    // Magic bytes desconhecidos: confia no content-type só se for imagem.
    if (contentType && contentType.indexOf("image/") === 0) {
      var ext = contentType.split("/")[1] || "img";
      return { type: contentType.split(";")[0].trim(), ext: ext };
    }
    return null;
  }

  function buildImageMission(prompt, opts) {
    opts = opts || {};
    var identityLock = !!opts.identityLock;
    var cleanPrompt = String(prompt || "").trim();
    var lockedPrompt = identityLock ? buildIdentityPrompt(cleanPrompt) : cleanPrompt;
    var seed = opts.seed != null ? opts.seed : Math.floor(Math.random() * 1000000);
    var width = opts.width || 832;
    var height = opts.height || 1040;
    // Qualidade 2.0.6: direção de arte vem pronta da UI
    // (NashBatch.applyArtDirection); identidade nunca recebe sufixo.
    var finalPrompt = (!identityLock && opts.finalPrompt) ? opts.finalPrompt : lockedPrompt;
    var negative = opts.negativePrompt != null ? String(opts.negativePrompt) : "";
    var id =
      "img-" + slugify(cleanPrompt) + "-" + String(seed);
    var url =
      POLLINATIONS_BASE +
      encodeURIComponent(finalPrompt) +
      "?width=" + width +
      "&height=" + height +
      "&model=flux&nologo=true&private=true&enhance=true" +
      (negative ? "&negative_prompt=" + encodeURIComponent(negative) : "") +
      "&seed=" + seed;

    return {
      id: id,
      kind: identityLock ? "gerar-imagem-identidade" : "gerar-imagem",
      title: (identityLock ? "Nash (mapa de identidade): " : "Gerar imagem: ") + cleanPrompt.slice(0, 80),
      asked: cleanPrompt,
      cost: "free",
      toolsUsed: identityLock
        ? [
            "Pollinations image API — modelo flux/sana, " + width + "x" + height + ", gratuito, sem chave, sem cadastro",
            "NASH ID v1 — trava de identidade (mapa exato de piercings, IDENTIDADE.md)"
          ]
        : [
            "Pollinations image API — modelo flux/sana, " + width + "x" + height + ", gratuito, sem chave, sem cadastro"
          ],
      steps: [
        {
          id: "validar-prompt",
          label: "Validar o pedido",
          run: function (ctx) {
            if (!cleanPrompt || cleanPrompt.length < 3) {
              var e = new Error("Pedido vazio ou curto demais — escreva o que a imagem deve mostrar.");
              e.recoverable = false;
              throw e;
            }
            var maxLen = identityLock ? MAX_USER_PROMPT_LOCKED : 500;
            if (cleanPrompt.length > maxLen) {
              var e2 = new Error(
                "Pedido longo demais (máx. " + maxLen + " caracteres" +
                (identityLock ? " com o mapa de identidade" : "") + ")."
              );
              e2.recoverable = false;
              throw e2;
            }
            if (identityLock && lockedPrompt.length > MAX_LOCKED_PROMPT) {
              var e3 = new Error("Pedido travado longo demais (máx. " + MAX_LOCKED_PROMPT + " caracteres no total).");
              e3.recoverable = false;
              throw e3;
            }
            ctx.prompt = cleanPrompt;
            ctx.lockedPrompt = lockedPrompt;
            ctx.imageUrl = url;
            ctx.record.context = ctx.record.context || {};
            ctx.record.context.imageUrl = url;
            if (identityLock) {
              ctx.record.context.identity = {
                locked: false,
                method: "NASH ID v1 — mapa exato de piercings (IDENTIDADE.md)",
                checklist: IDENTITY_CHECKLIST.map(function (c) { return c.label; }),
                humanVerdict: "pendente — conferir a imagem gerada contra a foto exata antes de aprovar",
                reference: "IDENTIDADE.md — a foto exata NÃO vai para o repo"
              };
            }
            upsertMission(ctx.record);
            return Promise.resolve();
          }
        },
        {
          id: "travar-identidade",
          label: "Aplicar mapa de identidade (NASH ID)",
          run: function (ctx) {
            if (!identityLock) return Promise.resolve();
            var check = checkIdentityPrompt(ctx.lockedPrompt || "");
            if (!check.locked) {
              var e = new Error(
                "Mapa de identidade falhou — marcadores ausentes no prompt: " +
                check.missing.join(", ") + "."
              );
              e.recoverable = false;
              throw e;
            }
            return Promise.resolve();
          }
        },
        {
          id: "pedir-imagem",
          label: "Pedir a imagem ao gerador gratuito",
          // Obsoleta quando não há bytes na sessão (página recarregada):
          // baixa de novo, sem repetir a validação nem as outras etapas.
          stale: function (ctx) {
            return !ctx.imageBytes;
          },
          run: function (ctx) {
            var fetchImpl = ctx.fetchImpl;
            if (!fetchImpl) {
              var e = new Error("fetch indisponível neste navegador.");
              e.recoverable = false;
              throw e;
            }
            var imageUrl = ctx.imageUrl || ctx.record.context.imageUrl || url;
            var controller = null;
            var timeoutId = null;
            try {
              if (typeof AbortController !== "undefined") {
                controller = new AbortController();
                timeoutId = setTimeout(function () {
                  controller.abort();
                }, IMAGE_TIMEOUT_MS);
              }
            } catch (abortErr) {
              controller = null;
            }
            var fetchOpts = controller ? { signal: controller.signal } : {};
            return fetchImpl(imageUrl, fetchOpts)
              .then(function (res) {
                if (timeoutId) clearTimeout(timeoutId);
                if (!res || !res.ok) {
                  var status = res ? res.status : 0;
                  var err = new Error(
                    "Gerador respondeu HTTP " + status +
                    " — tente de novo em instantes."
                  );
                  err.httpStatus = status;
                  throw err;
                }
                ctx.response = res;
                return res.arrayBuffer ? res.arrayBuffer() : Promise.resolve(null);
              })
              .then(function (buf) {
                if (!buf || buf.byteLength === 0) {
                  var e2 = new Error("Gerador respondeu sem bytes — imagem vazia.");
                  e2.recoverable = false;
                  throw e2;
                }
                ctx.imageBytes = new Uint8Array(buf);
                ctx.contentType =
                  ctx.response &&
                  ctx.response.headers &&
                  typeof ctx.response.headers.get === "function"
                    ? ctx.response.headers.get("content-type")
                    : null;
                sessionBytes[ctx.record.id] = {
                  bytes: ctx.imageBytes,
                  contentType: ctx.contentType
                };
                return Promise.resolve();
              })
              .catch(function (err) {
                if (timeoutId) clearTimeout(timeoutId);
                if (err && err.name === "AbortError") {
                  var timeoutErr = new Error(
                    "Tempo esgotado (" + IMAGE_TIMEOUT_MS / 1000 +
                    "s) esperando o gerador."
                  );
                  timeoutErr.name = "TimeoutError";
                  throw timeoutErr;
                }
                throw err;
              });
          }
        },
        {
          id: "verificar-imagem",
          label: "Verificar se é uma imagem real",
          stale: function (ctx) {
            return !ctx.imageBytes;
          },
          run: function (ctx) {
            var bytes = ctx.imageBytes;
            if (!bytes || bytes.length === 0) {
              var e = new Error("Sem bytes para verificar — a etapa anterior não entregou a imagem.");
              e.recoverable = false;
              throw e;
            }
            var format = detectImageFormat(bytes, ctx.contentType);
            if (!format) {
              var e2 = new Error(
                "A resposta não é uma imagem válida (content-type: " +
                (ctx.contentType || "desconhecido") + ")."
              );
              e2.recoverable = false;
              throw e2;
            }
            ctx.format = format;
            return Promise.resolve();
          }
        },
        {
          id: "produzir-arquivo",
          label: "Produzir o arquivo da imagem",
          stale: function (ctx) {
            return !ctx.imageBytes || !ctx.format;
          },
          run: function (ctx) {
            var bytes = ctx.imageBytes;
            var format = ctx.format;
            var fileName =
              "nash-imagem-" + slugify(ctx.prompt) + "-" + String(seed) + "." + format.ext;
            var blob = null;
            var objectUrl = null;
            // Em navegador, cria o Blob e a URL para prévia + download.
            try {
              if (typeof Blob !== "undefined") {
                blob = new Blob([bytes], { type: format.type });
                if (typeof URL !== "undefined" && URL.createObjectURL) {
                  objectUrl = URL.createObjectURL(blob);
                }
              }
            } catch (blobErr) {
              blob = null;
              objectUrl = null;
            }
            ctx.fileBlob = blob;
            ctx.fileObjectUrl = objectUrl;
            ctx.fileConvertedToPng = false;

            // Melhor esforço: se o gerador devolveu JPEG/WebP, tenta
            // re-codificar para PNG de verdade no canvas do navegador.
            // Se falhar (CORS, sem canvas), mantém o arquivo original
            // com o formato real — nunca inventa um PNG.
            var canConvert =
              typeof document !== "undefined" &&
              typeof createImageBitmap !== "undefined" &&
              format.ext !== "png" &&
              blob;
            if (!canConvert) {
              ctx.record.files = [
                {
                  name: fileName,
                  size: bytes.length,
                  type: format.type,
                  sourceUrl: ctx.imageUrl || url
                }
              ];
              sessionFiles[ctx.record.id] = {
                blob: ctx.fileBlob,
                objectUrl: ctx.fileObjectUrl
              };
              upsertMission(ctx.record);
              return Promise.resolve();
            }
            return createImageBitmap(blob)
              .then(function (bitmap) {
                var canvas = document.createElement("canvas");
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                var g = canvas.getContext("2d");
                g.drawImage(bitmap, 0, 0);
                return new Promise(function (resolve) {
                  canvas.toBlob(function (pngBlob) {
                    if (!pngBlob) {
                      resolve(null);
                      return;
                    }
                    resolve(pngBlob);
                  }, "image/png");
                });
              })
              .then(function (pngBlob) {
                if (!pngBlob) {
                  throw new Error("canvas-vazio");
                }
                return pngBlob.arrayBuffer();
              })
              .then(function (pngBuf) {
                var pngName =
                  "nash-imagem-" + slugify(ctx.prompt) + "-" + String(seed) + ".png";
                ctx.fileBlob = new Blob([pngBuf], { type: "image/png" });
                if (typeof URL !== "undefined" && URL.createObjectURL) {
                  if (ctx.fileObjectUrl) URL.revokeObjectURL(ctx.fileObjectUrl);
                  ctx.fileObjectUrl = URL.createObjectURL(ctx.fileBlob);
                }
                ctx.fileConvertedToPng = true;
                ctx.record.files = [
                  {
                    name: pngName,
                    size: pngBuf.byteLength,
                    type: "image/png",
                    sourceUrl: ctx.imageUrl || url
                  }
                ];
                sessionFiles[ctx.record.id] = {
                  blob: ctx.fileBlob,
                  objectUrl: ctx.fileObjectUrl
                };
                upsertMission(ctx.record);
              })
              .catch(function () {
                // Conversão falhou: entrega o arquivo original, com o
                // formato real registrado na evidência.
                ctx.fileConvertedToPng = false;
                ctx.record.files = [
                  {
                    name: fileName,
                    size: bytes.length,
                    type: format.type,
                    sourceUrl: ctx.imageUrl || url
                  }
                ];
                sessionFiles[ctx.record.id] = {
                  blob: ctx.fileBlob,
                  objectUrl: ctx.fileObjectUrl
                };
                upsertMission(ctx.record);
              });
          }
        },
        {
          id: "evidencia",
          label: "Escrever o relatório de evidência",
          run: function () {
            return Promise.resolve();
          }
        }
      ]
    };
  }

  // ---------- Registro de habilidades (Skill Store, Fase 1: mínimo) ----------
  // Uma habilidade só é "funcional" depois de um teste REAL que passou,
  // com a referência da missão que provou. Nada aqui é marcado à mão.
  function loadSkills() {
    var list = loadJson(STORE_SKILLS, []);
    return Array.isArray(list) ? list : [];
  }

  function saveSkills(list) {
    saveJson(STORE_SKILLS, list);
  }

  function ensureSeedSkills() {
    var list = loadSkills();
    var seeds = [
      {
        id: "gerar-imagem",
        name: "Gerar imagem",
        version: "1.0",
        requires: "internet; API gratuita Pollinations (sem chave)",
        tested: false,
        functional: false,
        evidenceRef: null,
        testedAt: null
      },
      {
        id: "motor-missoes",
        name: "Motor de missões (checkpoints + recuperação)",
        version: "1.0",
        requires: "localStorage ou memória do navegador",
        tested: false,
        functional: false,
        evidenceRef: null,
        testedAt: null
      },
      {
        id: "roteador-hibrido",
        name: "Chat por roteador (Pollinations sem chave ou chave salva)",
        version: "3.1",
        requires: "internet; Pollinations sem chave ou chave gratuita salva",
        tested: false,
        functional: false,
        evidenceRef: null,
        testedAt: null
      },
      {
        id: "agente-executor",
        name: "Agente executor (branch + PR no GitHub)",
        version: "0.2",
        requires: "token do GitHub só do repo Nash, salvo no navegador",
        tested: false,
        functional: false,
        evidenceRef: null,
        testedAt: null
      }
    ];
    var changed = false;
    seeds.forEach(function (seed) {
      var found = null;
      list.forEach(function (s) {
        if (s.id === seed.id) found = s;
      });
      if (!found) {
        list.push(seed);
        changed = true;
      } else if (found.name !== seed.name || found.version !== seed.version || found.requires !== seed.requires) {
        found.name = seed.name;
        found.version = seed.version;
        found.requires = seed.requires;
        changed = true;
      }
    });
    if (changed) saveSkills(list);
    return list;
  }

  function registerSkill(skill) {
    if (!skill || !skill.id || !skill.name) {
      throw new Error("Habilidade inválida: precisa de id e nome.");
    }
    var list = loadSkills();
    var found = null;
    list.forEach(function (s) {
      if (s.id === skill.id) found = s;
    });
    if (found) {
      found.name = skill.name;
      found.version = skill.version || found.version;
      found.requires = skill.requires || found.requires;
    } else {
      list.push({
        id: skill.id,
        name: skill.name,
        version: skill.version || "1.0",
        requires: skill.requires || "",
        tested: false,
        functional: false,
        evidenceRef: null,
        testedAt: null
      });
    }
    saveSkills(list);
    return list;
  }

  function markSkillTested(id, ok, evidenceRef) {
    // Garante as sementes antes de marcar: sem isso, marcar uma
    // habilidade num armazenamento novo não encontrava nada.
    var list = ensureSeedSkills();
    var found = null;
    list.forEach(function (s) {
      if (s.id === id) found = s;
    });
    if (!found) return null;
    found.tested = true;
    found.functional = !!ok;
    found.evidenceRef = evidenceRef || null;
    found.testedAt = nowIso();
    saveSkills(list);
    return found;
  }

  // Placar de realidade: só números de testes reais. Campo sem dado
  // mostra null — a UI exibe "—", nunca um número inventado.
  function realityCheck() {
    var skills = ensureSeedSkills();
    var missions = loadMissions();
    var tested = 0;
    var functional = 0;
    skills.forEach(function (s) {
      if (s.tested) tested++;
      if (s.tested && s.functional) functional++;
    });
    var missionsDone = 0;
    missions.forEach(function (m) {
      if (m.status === "done") missionsDone++;
    });
    return {
      registered: skills.length > 0 ? skills.length : null,
      tested: tested > 0 ? tested : null,
      functional: functional > 0 ? functional : null,
      missionsDone: missionsDone > 0 ? missionsDone : null
    };
  }

  // ---------- API pública ----------
  var api = {
    startMission: function (def, opts) {
      return runMission(def, opts);
    },
    resumeMission: function (id, def, opts) {
      var record = findMission(loadMissions(), id);
      if (!record) {
        return Promise.reject(new Error("Missão '" + id + "' não encontrada."));
      }
      if (record.status === "done") return Promise.resolve(record);
      if (!def) {
        return Promise.reject(
          new Error("Para retomar, informe a definição da missão.")
        );
      }
      // A retomada usa o mesmo id: as etapas "ok" são puladas.
      def.id = id;
      return runMission(def, opts);
    },
    getMission: function (id) {
      return findMission(loadMissions(), id);
    },
    listMissions: function () {
      return loadMissions();
    },
    getEvidence: function (id) {
      var record = findMission(loadMissions(), id);
      if (!record) return null;
      return record.evidence || buildEvidence(record);
    },
    // URL do arquivo produzido nesta sessão (para prévia/download).
    // Depois de recarregar a página ela não existe mais — aí a UI
    // usa a sourceUrl do gerador, que sempre pode baixar de novo.
    getFileObjectUrl: function (id) {
      var entry = sessionFiles[id];
      return entry && entry.objectUrl ? entry.objectUrl : null;
    },
    buildImageMission: buildImageMission,
    startImageMission: function (prompt, opts) {
      opts = opts || {};
      var def = buildImageMission(prompt, opts);
      return runMission(def, opts);
    },
    // Trava de identidade (NASH ID v1): mesma missão de imagem, com
    // o mapa exato sempre no prompt. A missão genérica não muda.
    NASH_IDENTITY: NASH_IDENTITY,
    IDENTITY_CHECKLIST: IDENTITY_CHECKLIST,
    buildIdentityPrompt: buildIdentityPrompt,
    checkIdentityPrompt: checkIdentityPrompt,
    buildIdentityImageMission: function (userPrompt, opts) {
      opts = opts || {};
      return buildImageMission(userPrompt, {
        seed: opts.seed,
        width: opts.width,
        height: opts.height,
        negativePrompt: opts.negativePrompt,
        identityLock: true
      });
    },
    startIdentityImageMission: function (prompt, opts) {
      opts = opts || {};
      var def = buildImageMission(prompt, {
        seed: opts.seed,
        width: opts.width,
        height: opts.height,
        negativePrompt: opts.negativePrompt,
        identityLock: true
      });
      return runMission(def, opts);
    },
    registerSkill: registerSkill,
    markSkillTested: markSkillTested,
    listSkills: function () {
      return ensureSeedSkills();
    },
    realityCheck: realityCheck,
    assertZeroCost: assertZeroCost,
    POLLINATIONS_BASE: POLLINATIONS_BASE
  };

  // Expõe no navegador e no Node (testes).
  global.NashMission = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
