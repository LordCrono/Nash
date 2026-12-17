/*
 * NASH — Tutora de inglês por voz, grátis (R$0), sem copiar ninguém.
 *
 * Como funciona de verdade:
 * - A tutora FALA com a voz do próprio iPhone (speechSynthesis,
 *   en-US/pt-BR) — nenhum serviço pago, nenhuma assinatura.
 * - Você responde falando: o reconhecimento de voz do navegador
 *   (webkitSpeechRecognition, quando o aparelho oferece) transcreve.
 *   Se o aparelho não oferecer, dá pra digitar — a lição não trava.
 * - A conversa usa o cérebro do Nash (NashCore.chat, rota gratuita
 *   do CORE): ela corrige UM erro por vez, explica em português e
 *   devolve uma frase em inglês pra você repetir.
 * - Sem login/cota, as lições do dia funcionam offline neste
 *   aparelho: ouvir, repetir e nota de pronúncia pela semelhança
 *   entre o que você falou e a frase alvo.
 * - Nada de áudio é gravado nem guardado pelo Nash. Progresso e
 *   sequência de dias ficam só neste aparelho (localStorage).
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "nash:tutora-ingles:v1";

  /* Lições originais do Nash: vida real + música/trap, que é o
   * mundo do dono. Cada lição: tema, frases EN com tradução PT. */
  var LESSONS = [
    { tema: "Se apresentar", frases: [
      ["My name is Havoc and I make music.", "Meu nome é Havoc e eu faço música."],
      ["I am a music producer from Brazil.", "Sou produtor musical do Brasil."],
      ["Nice to meet you, where are you from?", "Prazer em conhecer você, de onde você é?"],
      ["I work during the day and record at night.", "Trabalho de dia e gravo à noite."]
    ]},
    { tema: "No estúdio", frases: [
      ["Turn the beat up a little bit.", "Aumenta o beat um pouquinho."],
      ["Let me record that verse again.", "Deixa eu gravar esse verso de novo."],
      ["The hook needs more energy.", "O refrão precisa de mais energia."],
      ["Send me the files when you finish.", "Me manda os arquivos quando terminar."]
    ]},
    { tema: "Na rua / skate", frases: [
      ["I skate almost every day.", "Ando de skate quase todo dia."],
      ["Watch out, that trick is hard.", "Cuidado, essa manobra é difícil."],
      ["We are going to the skate park later.", "Vamos pra pista de skate mais tarde."],
      ["That was clean, do it again.", "Foi limpo, faz de novo."]
    ]},
    { tema: "Trabalho e dinheiro", frases: [
      ["How much does this cost?", "Quanto custa isso?"],
      ["I need the payment before I start.", "Preciso do pagamento antes de começar."],
      ["I can deliver the video tomorrow.", "Consigo entregar o vídeo amanhã."],
      ["Let us talk about the price first.", "Vamos falar do preço primeiro."]
    ]},
    { tema: "Conversa do dia a dia", frases: [
      ["What are you doing today?", "O que você vai fazer hoje?"],
      ["I am a little tired, but I am fine.", "Estou um pouco cansado, mas estou bem."],
      ["Can you speak more slowly, please?", "Pode falar mais devagar, por favor?"],
      ["I did not understand, say it again.", "Não entendi, fala de novo."]
    ]},
    { tema: "Sonho e plano", frases: [
      ["I want my music to reach the world.", "Quero que minha música chegue ao mundo."],
      ["Nobody gave me anything for free.", "Ninguém me deu nada de graça."],
      ["I choose my own path.", "Eu escolho meu próprio caminho."],
      ["One day at a time, we keep building.", "Um dia de cada vez, seguimos construindo."]
    ]},
    { tema: "Rede social / divulgação", frases: [
      ["New song out now, link in bio.", "Música nova no ar, link na bio."],
      ["Share this with someone who needs it.", "Compartilha com quem precisa disso."],
      ["Thank you for listening to my work.", "Obrigado por ouvir meu trabalho."],
      ["Follow me for more music every week.", "Me segue pra mais música toda semana."]
    ]}
  ];

  function normalize(text) {
    return String(text || "").toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  /* Nota de pronúncia honesta: semelhança de palavras entre o que
   * foi transcrito e a frase alvo (0–100). Não é fonética de
   * laboratório — é o que o aparelho consegue medir de verdade. */
  function pronunciationScore(target, spoken) {
    var t = normalize(target).split(" ").filter(Boolean);
    var s = normalize(spoken).split(" ").filter(Boolean);
    if (!t.length || !s.length) return 0;
    var pool = s.slice();
    var hit = 0;
    t.forEach(function (w) {
      var i = pool.indexOf(w);
      if (i >= 0) { hit += 1; pool.splice(i, 1); }
    });
    return Math.round((hit / t.length) * 100);
  }

  function lessonForDate(date) {
    var d = date instanceof Date ? date : new Date(date || Date.now());
    var day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    return LESSONS[((day % LESSONS.length) + LESSONS.length) % LESSONS.length];
  }

  /* Instrução da tutora pro cérebro do Nash: um erro por vez,
   * explicação em PT, frase EN pra repetir, formato parseável. */
  function buildTutorMessages(history, userText) {
    var system = "Você é a tutora de inglês do Nash, para um brasileiro " +
      "produtor de trap que está aprendendo inglês falado. Responda SEMPRE " +
      "neste formato exato, sem nada fora dele:\n" +
      "EN: <sua resposta curta em inglês simples, 1-2 frases>\n" +
      "CORRECAO: <se ele errou, corrija UM erro só, em português, curto; " +
      "se não errou, escreva: Sem erro dessa vez.>\n" +
      "REPITA: <uma frase curta em inglês pra ele repetir em voz alta>\n" +
      "Seja direta e parceira, sem enrolação. Nunca peça pagamento.";
    var msgs = [{ role: "system", content: system }];
    (Array.isArray(history) ? history : []).slice(-8).forEach(function (m) {
      if (m && m.role && m.content) msgs.push({ role: m.role, content: String(m.content) });
    });
    msgs.push({ role: "user", content: String(userText || "").trim() });
    return msgs;
  }

  function parseTutorReply(text) {
    var raw = String(text || "");
    function grab(label) {
      var m = raw.match(new RegExp(label + ":\\s*([^\\n]+)", "i"));
      return m ? m[1].trim() : "";
    }
    var en = grab("EN");
    var correcao = grab("CORRECAO") || grab("CORREÇÃO");
    var repita = grab("REPITA");
    if (!en && !repita) return { en: raw.trim(), correcao: "", repita: "" };
    return { en: en, correcao: correcao, repita: repita };
  }

  /* Sequência de dias: praticou hoje mantém, ontem soma, antes zera. */
  function updateStreak(state, todayISO) {
    var s = state && typeof state === "object" ? Object.assign({}, state) : {};
    var last = s.ultimoDia || "";
    if (last === todayISO) return s;
    var ontem = new Date(todayISO + "T12:00:00Z");
    ontem.setUTCDate(ontem.getUTCDate() - 1);
    var ontemISO = ontem.toISOString().slice(0, 10);
    s.sequencia = last === ontemISO ? (s.sequencia || 0) + 1 : 1;
    s.ultimoDia = todayISO;
    s.diasPraticados = (s.diasPraticados || 0) + 1;
    return s;
  }

  function loadState(storage) {
    try {
      var raw = storage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveState(storage, state) {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    LESSONS: LESSONS,
    normalize: normalize,
    pronunciationScore: pronunciationScore,
    lessonForDate: lessonForDate,
    buildTutorMessages: buildTutorMessages,
    parseTutorReply: parseTutorReply,
    updateStreak: updateStreak,
    loadState: loadState,
    saveState: saveState
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.NashTutora = api;

  /* ---------- UI (só no navegador) ---------- */
  if (typeof document === "undefined") return;

  function $(id) { return document.getElementById(id); }
  var history = [];
  var currentPhrase = "";

  function speak(text, lang) {
    if (!("speechSynthesis" in global) || !text) return false;
    global.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = lang || "en-US";
    u.rate = 0.92;
    var voices = global.speechSynthesis.getVoices() || [];
    var want = (lang || "en-US").slice(0, 2);
    var voice = voices.filter(function (v) { return v.lang && v.lang.slice(0, 2) === want; })[0];
    if (voice) u.voice = voice;
    global.speechSynthesis.speak(u);
    return true;
  }

  function recognitionCtor() {
    return global.SpeechRecognition || global.webkitSpeechRecognition || null;
  }

  function listen(onText, onError) {
    var Ctor = recognitionCtor();
    if (!Ctor) { onError("sem-reconhecimento"); return; }
    var rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = function (ev) {
      var t = ev.results && ev.results[0] && ev.results[0][0]
        ? ev.results[0][0].transcript : "";
      onText(t);
    };
    rec.onerror = function (ev) { onError(ev && ev.error ? ev.error : "erro"); };
    try { rec.start(); } catch (e) { onError("erro"); }
  }

  function status(msg) { var el = $("tutora-status"); if (el) el.textContent = msg; }

  function markPracticed() {
    var today = new Date().toISOString().slice(0, 10);
    var state = updateStreak(loadState(global.localStorage), today);
    saveState(global.localStorage, state);
    renderProgress(state);
  }

  function renderProgress(state) {
    var el = $("tutora-progresso");
    if (!el) return;
    state = state || loadState(global.localStorage);
    el.textContent = "Sequência: " + (state.sequencia || 0) +
      " dia(s) · dias praticados: " + (state.diasPraticados || 0) +
      " · grátis pra sempre, sem assinatura";
  }

  function renderLesson() {
    var box = $("tutora-licao");
    if (!box) return;
    var lesson = lessonForDate(new Date());
    var title = $("tutora-tema");
    if (title) title.textContent = "Lição de hoje: " + lesson.tema;
    box.innerHTML = "";
    lesson.frases.forEach(function (pair) {
      var row = document.createElement("div");
      row.className = "tutora-frase";
      var txt = document.createElement("p");
      txt.innerHTML = "<strong></strong><br><small></small>";
      txt.querySelector("strong").textContent = pair[0];
      txt.querySelector("small").textContent = pair[1];
      var btns = document.createElement("div");
      btns.className = "batch-actions";
      var ouvir = document.createElement("button");
      ouvir.type = "button"; ouvir.className = "settings-clear";
      ouvir.textContent = "🔊 Ouvir";
      ouvir.addEventListener("click", function () { speak(pair[0], "en-US"); });
      var repetir = document.createElement("button");
      repetir.type = "button"; repetir.className = "settings-test";
      repetir.textContent = "🎙 Repetir e ganhar nota";
      repetir.addEventListener("click", function () {
        currentPhrase = pair[0];
        status("Ouvindo… fala a frase em inglês.");
        listen(function (heard) {
          var nota = pronunciationScore(pair[0], heard);
          status("Você falou: “" + heard + "” · Nota de pronúncia: " + nota + "/100" +
            (nota >= 80 ? " — mandou bem!" : nota >= 50 ? " — quase lá, ouve e tenta de novo." : " — ouve a frase e repete devagar."));
          markPracticed();
        }, function () {
          status("Este aparelho não liberou reconhecimento de voz aqui. " +
            "Ouve a frase, repete em voz alta e usa a conversa digitando — a lição continua valendo.");
        });
      });
      btns.appendChild(ouvir); btns.appendChild(repetir);
      row.appendChild(txt); row.appendChild(btns);
      box.appendChild(row);
    });
  }

  function addBubble(who, text) {
    var box = $("tutora-conversa");
    if (!box) return;
    var p = document.createElement("p");
    p.className = "tutora-bolha tutora-" + who;
    p.textContent = (who === "voce" ? "Você: " : "Tutora: ") + text;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
  }

  function askTutor(userText) {
    var text = String(userText || "").trim();
    if (!text) return;
    addBubble("voce", text);
    status("Tutora pensando…");
    if (!global.NashCore || !global.NashCore.chat) {
      status("Cérebro do Nash indisponível aqui — usa a lição do dia, que funciona offline.");
      return;
    }
    global.NashCore.chat(buildTutorMessages(history, text)).then(function (res) {
      var reply = parseTutorReply(res.text);
      history.push({ role: "user", content: text });
      history.push({ role: "assistant", content: res.text });
      if (reply.en) { addBubble("tutora", reply.en); speak(reply.en, "en-US"); }
      if (reply.correcao) addBubble("tutora", "Correção: " + reply.correcao);
      if (reply.repita) {
        currentPhrase = reply.repita;
        addBubble("tutora", "Repita: " + reply.repita);
      }
      status("Sua vez: fala ou digita em inglês (pode misturar português se travar).");
      markPracticed();
    }).catch(function () {
      status("Não consegui falar com o cérebro do Nash agora (login/cota). " +
        "A lição do dia continua funcionando offline, grátis.");
    });
  }

  function init() {
    if (!$("tutora-studio")) return;
    renderLesson();
    renderProgress();
    if (!recognitionCtor()) {
      status("Nota: este navegador não oferece reconhecimento de voz — " +
        "a tutora fala, você ouve/repete e conversa digitando.");
    }
    var falar = $("tutora-falar");
    if (falar) falar.addEventListener("click", function () {
      status("Ouvindo… fala em inglês.");
      listen(function (heard) { askTutor(heard); }, function () {
        status("Não ouvi nada ou o aparelho não liberou o microfone. Digita aqui embaixo que funciona igual.");
      });
    });
    var form = $("tutora-form");
    if (form) form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var input = $("tutora-input");
      var v = input ? input.value : "";
      if (input) input.value = "";
      askTutor(v);
    });
    var comecar = $("tutora-comecar");
    if (comecar) comecar.addEventListener("click", function () {
      var lesson = lessonForDate(new Date());
      var first = lesson.frases[0][0];
      addBubble("tutora", "Hi! Today we practice: " + lesson.tema + ". Listen and repeat: " + first);
      speak("Hi! Today we practice. Listen and repeat: " + first, "en-US");
      currentPhrase = first;
      markPracticed();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})(typeof window !== "undefined" ? window : globalThis);
