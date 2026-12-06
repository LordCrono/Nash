// NASH Gameverse — testes do módulo Wukong Cloud Stream.
//
// TODOS os testes abaixo são AUTOMATIZADOS (node --test), não gameplay real.
// - Testes "puros": codificação de entrada, máquina de estados, backoff,
//   qualidade adaptativa, sinalização (módulo puro) — sem executar o Worker.
// - Teste de loopback/echo: dois canais DataChannel MOCKADOS ligados entre si
//   (transporte mockado, código real) — mede RTT e valida o protocolo de
//   entrada. É um teste, e se chama teste: nunca é sessão de jogo.
// - Testes "Worker route: ...": importam ../src/index.js DINAMICAMENTE dentro
//   do callback, para que uma execução só dos testes puros nunca carregue o
//   Worker. Eles cobrem auth (401 sem sessão) e comportamento sem host (503).
//
// Nada aqui gera imagem, joga de verdade ou toca em rede real.

import test from "node:test";
import assert from "node:assert/strict";
import {
  GameverseConnection,
  CONNECTION_STATES,
  ALLOWED_TRANSITIONS,
  GAMEVERSE_MAX_RECONNECT_ATTEMPTS,
  backoffDelayMs,
  qualityForRtt,
  encodeKeyboardInput,
  encodeGamepadInput,
  encodeTouchInput,
  decodeGameverseInput,
  isGamepadSupported,
  isTouchDevice,
} from "../public/nash-wukong-connection.js";
import {
  GAMEVERSE_GAME_ID,
  getGameverseStatus,
  validateSignalBody,
  proxyGameverseSignal,
  endGameverseSession,
} from "../src/gameverse-signal.js";

// --- Ajudantes ---------------------------------------------------------------

function makeFakeTimers() {
  let id = 0;
  const timeouts = new Map();
  return {
    timeouts,
    setTimeout(fn, ms) { const handle = ++id; timeouts.set(handle, { fn, ms }); return handle; },
    clearTimeout(handle) { timeouts.delete(handle); },
    setInterval(fn, ms) { const handle = ++id; timeouts.set(handle, { fn, ms, interval: true }); return handle; },
    clearInterval(handle) { timeouts.delete(handle); },
    delays() { return [...timeouts.values()].filter((t) => !t.interval).map((t) => t.ms); },
    run(handle) { const t = timeouts.get(handle); if (t) { timeouts.delete(handle); t.fn(); } },
    runFirstTimeout() {
      const entry = [...timeouts.entries()].find(([, t]) => !t.interval);
      if (entry) { timeouts.delete(entry[0]); entry[1].fn(); }
    },
  };
}

function makeFetchStub(handlers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", body: init.body });
    const key = `${init.method || "GET"} ${url}`;
    const handler = handlers[key];
    if (!handler) return { ok: false, status: 404, json: async () => ({ error: "Rota não encontrada no mock." }) };
    const result = typeof handler === "function" ? handler({ url, init, calls }) : handler;
    return { ok: result.status >= 200 && result.status < 300, status: result.status, json: async () => result.body ?? {} };
  };
  fn.calls = calls;
  return fn;
}

class MockDataChannel {
  constructor() {
    this.readyState = "connecting";
    this.sent = [];
    this.peer = null;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
  }
  send(data) {
    this.sent.push(data);
    if (this.peer && typeof this.peer.onmessage === "function") this.peer.onmessage({ data });
  }
  open() {
    this.readyState = "open";
    if (typeof this.onopen === "function") this.onopen();
  }
  close() {
    this.readyState = "closed";
    if (typeof this.onclose === "function") this.onclose();
  }
}

let lastMockPc = null;
class MockRTCPeerConnection {
  constructor() {
    lastMockPc = this;
    this.connectionState = "new";
    this.localDescription = null;
    this.remoteDescription = null;
    this.onicecandidate = null;
    this.ontrack = null;
    this.onconnectionstatechange = null;
    this.dataChannel = new MockDataChannel();
    this.closed = false;
  }
  createDataChannel() { return this.dataChannel; }
  async createOffer() { return { type: "offer", sdp: "v=0\r\nmock-offer" }; }
  async setLocalDescription(description) { this.localDescription = description; }
  async setRemoteDescription(description) { this.remoteDescription = description; }
  close() { this.closed = true; this.connectionState = "closed"; }
}

function connectedFetchStub({ configured = true } = {}) {
  return makeFetchStub({
    "GET /api/gameverse/status": { status: 200, body: configured
      ? { game: GAMEVERSE_GAME_ID, configured: true, hostConfigured: true, sessionActive: false }
      : { game: GAMEVERSE_GAME_ID, configured: false, hostConfigured: false, sessionActive: false, reason: "Nenhum host WebRTC configurado para o Gameverse." } },
    "POST /api/gameverse/signal": { status: 200, body: { type: "answer", sdp: "v=0\r\nmock-answer" } },
    "POST /api/gameverse/session/end": { status: 200, body: { ended: true, game: GAMEVERSE_GAME_ID } },
  });
}

function makeConnection(overrides = {}) {
  const timers = overrides.timers || makeFakeTimers();
  let nowValue = overrides.nowStart ?? 1000;
  const now = overrides.now || (() => nowValue);
  const connection = new GameverseConnection({
    fetchFn: overrides.fetchFn || connectedFetchStub(overrides),
    RTCPeerConnectionClass: overrides.RTCPeerConnectionClass === undefined ? MockRTCPeerConnection : overrides.RTCPeerConnectionClass,
    timers,
    now,
    navigatorRef: overrides.navigatorRef === undefined ? {} : overrides.navigatorRef,
    requestAnimationFrameFn: overrides.requestAnimationFrameFn || null,
    onState: overrides.onState || (() => {}),
    onStats: overrides.onStats || (() => {}),
    onRemoteStream: overrides.onRemoteStream || (() => {}),
    onError: overrides.onError || (() => {}),
  });
  return { connection, timers, setNow: (value) => { nowValue = value; }, getNow: () => nowValue };
}

// --- Codificação de entrada --------------------------------------------------

test("input encoding: teclado vira {type:'key', code, down, t}", () => {
  assert.deepEqual(encodeKeyboardInput({ code: "KeyW", down: true }, 1000), { type: "key", code: "KeyW", down: true, t: 1000 });
  assert.deepEqual(encodeKeyboardInput({ code: "Space", down: false }, 2000), { type: "key", code: "Space", down: false, t: 2000 });
  assert.throws(() => encodeKeyboardInput({ down: true }, 1000), TypeError);
  assert.throws(() => encodeKeyboardInput({ code: "KeyW" }, 1000), TypeError);
});

test("input encoding: gamepad normaliza botões eixos (clamp + 3 casas)", () => {
  const encoded = encodeGamepadInput({ index: 0, buttons: [true, false, 1], axes: [0.5, -0.25, 2, -2.5] }, 3000);
  assert.deepEqual(encoded, { type: "pad", index: 0, b: [1, 0, 1], a: [0.5, -0.25, 1, -1], t: 3000 });
  assert.throws(() => encodeGamepadInput({ index: -1, buttons: [], axes: [] }, 1000), TypeError);
  assert.throws(() => encodeGamepadInput({ index: 0, buttons: [], axes: [Number.NaN] }, 1000), TypeError);
});

test("input encoding: toque (analógico e botões) com clamp", () => {
  assert.deepEqual(encodeTouchInput({ control: "stick", x: 0.5, y: -1.5 }, 4000), { type: "touch", control: "stick", x: 0.5, y: -1, t: 4000 });
  assert.deepEqual(encodeTouchInput({ control: "btn:A", down: true }, 4000), { type: "touch", control: "btn:A", down: true, t: 4000 });
  assert.deepEqual(encodeTouchInput({ control: "btn:Start", down: false }, 4000), { type: "touch", control: "btn:Start", down: false, t: 4000 });
  assert.throws(() => encodeTouchInput({ control: "unknown", down: true }, 1000), TypeError);
  assert.throws(() => encodeTouchInput({ control: "stick", x: 0 }, 1000), TypeError);
});

test("input encoding: decode valida e faz round-trip (key/pad/touch/ping/pong/quality)", () => {
  const messages = [
    encodeKeyboardInput({ code: "KeyW", down: true }, 1000),
    encodeGamepadInput({ index: 1, buttons: [true], axes: [0.25] }, 1001),
    encodeTouchInput({ control: "stick", x: 0.1, y: 0.2 }, 1002),
    encodeTouchInput({ control: "btn:B", down: false }, 1003),
    { type: "ping", t: 1004 },
    { type: "pong", t: 1005 },
    { type: "quality", level: "medium", t: 1006 },
  ];
  for (const message of messages) {
    assert.deepEqual(decodeGameverseInput(JSON.stringify(message)), message);
    assert.deepEqual(decodeGameverseInput(message), message);
  }
  assert.throws(() => decodeGameverseInput(JSON.stringify({ type: "nonsense", t: 1 })), TypeError);
  assert.throws(() => decodeGameverseInput(JSON.stringify({ type: "key", code: "KeyW", down: true })), TypeError);
  assert.throws(() => decodeGameverseInput("não-json"), SyntaxError);
  assert.throws(() => decodeGameverseInput(JSON.stringify({ type: "quality", level: "ultra", t: 1 })), TypeError);
});

// --- Backoff e qualidade -----------------------------------------------------

test("reconnection backoff: 1s, 2s, 4s, 8s, 16s e teto de 30s", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 10].map(backoffDelayMs), [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  assert.throws(() => backoffDelayMs(-1), TypeError);
});

test("adaptive quality: RTT baixo = high, médio = medium, alto = low, sem medição = null", () => {
  assert.equal(qualityForRtt(null), null);
  assert.equal(qualityForRtt(50), "high");
  assert.equal(qualityForRtt(79), "high");
  assert.equal(qualityForRtt(80), "medium");
  assert.equal(qualityForRtt(179), "medium");
  assert.equal(qualityForRtt(180), "low");
  assert.equal(qualityForRtt(900), "low");
});

// --- Detecção de capacidades do navegador ------------------------------------

test("capability detection: Gamepad API e toque relatam o navegador real", () => {
  assert.equal(isGamepadSupported({ getGamepads: () => [] }), true);
  assert.equal(isGamepadSupported({}), false);
  assert.equal(isGamepadSupported(undefined), false);
  // Safari do iOS não expõe getGamepads: o módulo precisa dizer isso.
  assert.equal(isTouchDevice({ maxTouchPoints: 5 }, {}), true);
  assert.equal(isTouchDevice({ maxTouchPoints: 0 }, {}), false);
  assert.equal(isTouchDevice(undefined, { ontouchstart: true }), true);
});

// --- Máquina de estados ------------------------------------------------------

test("state machine: estados e transições permitidas cobrem o plano da auditoria", () => {
  assert.deepEqual(CONNECTION_STATES, ["idle", "host_check", "waiting_host", "connecting", "handshake", "streaming", "paused", "reconnecting", "ended"]);
  assert.deepEqual(ALLOWED_TRANSITIONS.idle, ["host_check", "ended"]);
  assert.deepEqual(ALLOWED_TRANSITIONS.waiting_host, ["host_check", "ended"]);
  assert.deepEqual(ALLOWED_TRANSITIONS.streaming, ["paused", "reconnecting", "ended"]);
  const { connection } = makeConnection();
  assert.equal(connection.state, "idle");
  assert.throws(() => connection.pause(), /Não é possível pausar no estado idle/);
  assert.throws(() => connection.transition("streaming"), /Transição de estado inválida: idle → streaming/);
});

test("unconfigured host: connect() recusa com o motivo verdadeiro e nunca finge sessão", async () => {
  const errors = [];
  const { connection } = makeConnection({ configured: false, onError: (message) => errors.push(message) });
  const stats = await connection.connect();
  assert.equal(connection.state, "waiting_host");
  assert.equal(stats.hostConfigured, false);
  assert.equal(stats.rttMs, null);
  assert.match(connection.lastError, /host/i);
  assert.equal(errors.length, 1);
  assert.equal(lastMockPc, null, "sem host, nenhum RTCPeerConnection pode ser criado");
});

test("unconfigured host: status indisponível (erro de rede) também cai em waiting_host", async () => {
  const fetchFn = makeFetchStub({ "GET /api/gameverse/status": { status: 500, body: { error: "Servidor indisponível." } } });
  const { connection } = makeConnection({ fetchFn });
  await connection.connect();
  assert.equal(connection.state, "waiting_host");
  assert.equal(connection.lastError, "Servidor indisponível.");
});

test("state machine: fluxo feliz idle → host_check → connecting → handshake → streaming → paused → streaming → ended", async () => {
  const states = [];
  const { connection } = makeConnection({ onState: (state) => states.push(state) });
  await connection.connect();
  assert.equal(connection.state, "handshake");
  assert.deepEqual(states, ["host_check", "connecting", "handshake"]);
  assert.equal(lastMockPc.localDescription.type, "offer");
  assert.equal(lastMockPc.remoteDescription.type, "answer");
  lastMockPc.dataChannel.open();
  assert.equal(connection.state, "streaming");
  connection.pause();
  assert.equal(connection.state, "paused");
  connection.resume();
  assert.equal(connection.state, "streaming");
  await connection.end();
  assert.equal(connection.state, "ended");
  assert.equal(lastMockPc.closed, true);
});

test("state machine: sem WebRTC no navegador, connect() termina com erro honesto", async () => {
  const { connection } = makeConnection({ RTCPeerConnectionClass: null });
  await connection.connect();
  assert.equal(connection.state, "ended");
  assert.match(connection.lastError, /WebRTC não está disponível/);
});

test("state machine: conectar duas vezes (já transmitindo) é recusado", async () => {
  const { connection } = makeConnection();
  await connection.connect();
  lastMockPc.dataChannel.open();
  assert.equal(connection.state, "streaming");
  await assert.rejects(() => connection.connect(), /Não é possível conectar no estado streaming/);
  await connection.end();
});

test("input accounting: envio sem canal aberto conta como descartado, nunca como entregue", async () => {
  const { connection } = makeConnection();
  assert.equal(connection.sendInput(encodeKeyboardInput({ code: "KeyW", down: true }, 1000)), false);
  assert.equal(connection.droppedInputs, 1);
  assert.equal(connection.sentInputs, 0);
  await connection.connect();
  lastMockPc.dataChannel.open();
  assert.equal(connection.sendInput(encodeKeyboardInput({ code: "KeyW", down: true }, 1000)), true);
  assert.equal(connection.sentInputs, 1);
  assert.equal(connection.droppedInputs, 1);
  await connection.end();
});

test("keyboard capture: keydown/keyup chegam ao canal com o código certo", async () => {
  const listeners = {};
  const fakeTarget = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  const { connection } = makeConnection();
  await connection.connect();
  lastMockPc.dataChannel.open();
  connection.attachKeyboard(fakeTarget);
  listeners.keydown({ code: "KeyW", repeat: false, preventDefault: () => {} });
  listeners.keyup({ code: "KeyW", preventDefault: () => {} });
  const decoded = lastMockPc.dataChannel.sent.map((raw) => decodeGameverseInput(raw));
  assert.deepEqual(decoded.map((m) => [m.code, m.down]), [["KeyW", true], ["KeyW", false]]);
  connection.detachKeyboard();
  assert.deepEqual(Object.keys(listeners), []);
  await connection.end();
});

test("gamepad polling: envia na mudança, ignora repetição e respeita a zona morta", async () => {
  let pad = { index: 0, connected: true, buttons: [{ pressed: true }, { pressed: false }], axes: [0.5, -0.2] };
  const navigatorRef = { getGamepads: () => [pad] };
  const { connection, setNow } = makeConnection({ navigatorRef });
  assert.equal(connection.gamepadSupported, true);
  await connection.connect();
  lastMockPc.dataChannel.open();
  setNow(1000);
  const first = connection.pollGamepadsOnce();
  assert.deepEqual(first, { type: "pad", index: 0, b: [1, 0], a: [0.5, -0.2], t: 1000 });
  setNow(1200);
  assert.equal(connection.pollGamepadsOnce(), null, "estado idêntico não reenvia");
  setNow(1400);
  pad = { index: 0, connected: true, buttons: [{ pressed: true }, { pressed: false }], axes: [0.1, -0.1] };
  const deadzone = connection.pollGamepadsOnce();
  assert.deepEqual(deadzone.a, [0, 0], "eixos dentro da zona morta viram 0");
  await connection.end();
});

test("gamepad polling: sem Gamepad API (ex.: Safari do iOS), poll retorna null", async () => {
  const { connection } = makeConnection({ navigatorRef: {} });
  assert.equal(connection.gamepadSupported, false);
  assert.equal(connection.pollGamepadsOnce(), null);
  await connection.end();
});

// --- Reconexão com backoff ---------------------------------------------------

test("reconnection: queda de transporte → reconnecting com backoff 1s → streaming", async () => {
  const { connection, timers } = makeConnection();
  await connection.connect();
  lastMockPc.dataChannel.open();
  assert.equal(connection.state, "streaming");
  lastMockPc.dataChannel.close();
  assert.equal(connection.state, "reconnecting");
  assert.deepEqual(timers.delays(), [1000]);
  assert.equal(connection.reconnectAttempts, 1);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(connection.state, "handshake");
  lastMockPc.dataChannel.open();
  assert.equal(connection.state, "streaming");
  await connection.end();
});

test("reconnection: falhas repetidas sobem o backoff (1s/2s/4s/8s/16s) e encerram após 5 tentativas", async () => {
  const failingFetch = makeFetchStub({
    "GET /api/gameverse/status": { status: 200, body: { game: GAMEVERSE_GAME_ID, configured: true, hostConfigured: true, sessionActive: false } },
    "POST /api/gameverse/signal": { status: 502, body: { error: "Não foi possível alcançar o host do Gameverse." } },
    "POST /api/gameverse/session/end": { status: 200, body: { ended: true, game: GAMEVERSE_GAME_ID } },
  });
  const { connection, timers } = makeConnection({ fetchFn: failingFetch });
  await connection.connect();
  assert.equal(connection.state, "reconnecting");
  assert.deepEqual(timers.delays(), [1000]);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(timers.delays(), [2000]);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(timers.delays(), [4000]);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(timers.delays(), [8000]);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(timers.delays(), [16000]);
  timers.runFirstTimeout();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(connection.state, "ended");
  assert.equal(connection.reconnectAttempts, GAMEVERSE_MAX_RECONNECT_ATTEMPTS);
  assert.match(connection.lastError, /5 tentativas/);
});

// --- Loopback/echo (transporte MOCKADO, código real) --------------------------
// Dois canais mockados ligados entre si. O canal de eco devolve "pong" para
// "ping" e registra as entradas recebidas. Mede o RTT real do caminho de
// código (codificar → enviar → receber → decodificar). NÃO é gameplay.

test("loopback/echo (mocked transport): ping/pong mede RTT e entradas atravessam o canal", async () => {
  const { connection, setNow } = makeConnection();
  await connection.connect();
  const echoChannel = new MockDataChannel();
  const received = [];
  echoChannel.onmessage = (event) => {
    received.push(decodeGameverseInput(event.data));
  };
  const channel = lastMockPc.dataChannel;
  channel.peer = echoChannel;
  echoChannel.peer = channel;
  channel.open();
  assert.equal(connection.state, "streaming");

  setNow(1000);
  assert.equal(connection.sendPing(), true);
  assert.equal(received[0].type, "ping");
  assert.equal(received[0].t, 1000);
  setNow(1042);
  echoChannel.send(JSON.stringify({ type: "pong", t: 1000 }));
  assert.equal(connection.rttMs, 42, "RTT medido pelo caminho real de código");

  assert.equal(connection.sendQualityHint(), true, "RTT 42ms → quality high");
  const quality = received.find((m) => m.type === "quality");
  assert.deepEqual(quality, { type: "quality", level: "high", t: 1042 });
  assert.equal(connection.sendQualityHint(), false, "mesmo nível não reenvia");

  const sent = connection.sendInput(encodeKeyboardInput({ code: "KeyA", down: true }, 1100));
  assert.equal(sent, true);
  assert.deepEqual(received[received.length - 1], { type: "key", code: "KeyA", down: true, t: 1100 });
  await connection.end();
});

// --- Módulo de sinalização (puro) --------------------------------------------

test("signal module: status sem host é honesto e nunca vaza token/URL", () => {
  const empty = getGameverseStatus({});
  assert.deepEqual(empty, {
    game: GAMEVERSE_GAME_ID,
    gameName: "Black Myth: Wukong",
    configured: false,
    hostConfigured: false,
    sessionActive: false,
    reason: "Nenhum host WebRTC configurado para o Gameverse. Conecte um PC hospedeiro seguindo o guia em GAMEVERSE-SETUP.md — sem host, não há transmissão.",
  });
  const env = { GAMEVERSE_HOST_URL: "https://host-secreto.example", GAMEVERSE_HOST_TOKEN: "token-secreto-abc-123" };
  const configured = getGameverseStatus(env);
  assert.equal(configured.configured, true);
  assert.equal(configured.hostConfigured, true);
  assert.equal("reason" in configured, false);
  assert.equal(JSON.stringify(configured).includes("token-secreto-abc-123"), false);
  assert.equal(JSON.stringify(configured).includes("host-secreto.example"), false);
  const halfConfigured = getGameverseStatus({ GAMEVERSE_HOST_URL: "https://host.example" });
  assert.equal(halfConfigured.configured, false, "URL sem token não configura o host");
});

test("signal module: validateSignalBody aceita offer/answer/ice e recusa o resto", () => {
  assert.deepEqual(validateSignalBody({ type: "offer", sdp: "v=0" }), { ok: true, kind: "offer" });
  assert.deepEqual(validateSignalBody({ type: "answer", sdp: "v=0" }), { ok: true, kind: "answer" });
  assert.deepEqual(validateSignalBody({ type: "ice", candidate: "candidate:1" }), { ok: true, kind: "ice" });
  assert.deepEqual(validateSignalBody({ type: "ice", candidate: { candidate: "candidate:1" } }), { ok: true, kind: "ice" });
  assert.equal(validateSignalBody(null).ok, false);
  assert.equal(validateSignalBody({ type: "offer" }).ok, false);
  assert.equal(validateSignalBody({ type: "offer", sdp: "x".repeat(40000) }).ok, false);
  assert.equal(validateSignalBody({ type: "ice", candidate: "" }).ok, false);
  assert.equal(validateSignalBody({ type: "mystery" }).ok, false);
});

test("signal module: proxy recusa sem host (503), corpo inválido (400) e destino não autorizado (403)", async () => {
  const noHost = await proxyGameverseSignal({}, { type: "offer", sdp: "v=0" }, { validateTarget: () => ({ valid: true, scope: "public" }) });
  assert.equal(noHost.status, 503);
  assert.match(noHost.error, /Nenhum host WebRTC configurado/);
  const env = { GAMEVERSE_HOST_URL: "https://host.example", GAMEVERSE_HOST_TOKEN: "tok" };
  const badBody = await proxyGameverseSignal(env, { type: "offer" }, { validateTarget: () => ({ valid: true, scope: "public" }) });
  assert.equal(badBody.status, 400);
  const noValidator = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0" }, {});
  assert.equal(noValidator.status, 503);
  const denied = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0" }, { validateTarget: () => ({ valid: false, error: "Destino fora da lista de hosts permitidos." }) });
  assert.equal(denied.status, 403);
  assert.match(denied.error, /lista de hosts permitidos/);
});

test("signal module: proxy encaminha com Bearer no servidor e devolve a resposta do host", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify({ type: "answer", sdp: "v=0\r\nanswer-do-host" }) };
  };
  const env = { GAMEVERSE_HOST_URL: "https://host.example", GAMEVERSE_HOST_TOKEN: "tok-secreto" };
  const result = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0\r\noffer" }, {
    validateTarget: () => ({ valid: true, scope: "public", url: new URL("https://host.example") }),
    fetchImpl,
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { type: "answer", sdp: "v=0\r\nanswer-do-host" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://host.example/signal");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer tok-secreto");
  assert.deepEqual(JSON.parse(calls[0].init.body), { type: "offer", sdp: "v=0\r\noffer" });
});

test("signal module: proxy propaga erro do host, timeout vira 502 e token nunca volta na resposta", async () => {
  const env = { GAMEVERSE_HOST_URL: "https://host.example", GAMEVERSE_HOST_TOKEN: "tok" };
  const validator = () => ({ valid: true, scope: "public", url: new URL("https://host.example") });
  const refused = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0" }, {
    validateTarget: validator,
    fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: "SDP rejeitado pelo host." }) }),
  });
  assert.deepEqual(refused, { status: 400, error: "SDP rejeitado pelo host." });
  const timeoutError = new Error("timeout");
  timeoutError.name = "TimeoutError";
  const timedOut = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0" }, {
    validateTarget: validator,
    fetchImpl: async () => { throw timeoutError; },
  });
  assert.equal(timedOut.status, 502);
  assert.match(timedOut.error, /não respondeu a tempo/);
  const leaky = await proxyGameverseSignal(env, { type: "offer", sdp: "v=0" }, {
    validateTarget: validator,
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ type: "answer", sdp: "v=0", token: "vazaria" }) }),
  });
  assert.equal(leaky.status, 200);
  assert.equal("token" in leaky.data, false);
});

test("signal module: endGameverseSession confirma o encerramento sem estado falso", () => {
  assert.deepEqual(endGameverseSession({}), { ended: true, game: GAMEVERSE_GAME_ID });
});

// --- Rotas do Worker (import dinâmico: só estes testes carregam src/index.js) --

const workerPassword = "test-password-for-nash";
const workerSessionSecret = "test-session-secret-with-at-least-32-characters";
const workerEnv = {
  NASH_LOGIN_PASSWORD: workerPassword,
  NASH_SESSION_SECRET: workerSessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
};
const workerReq = (path, options = {}) => new Request("https://nash.example" + path, options);

async function loadWorker() {
  const module = await import("../src/index.js");
  return module.default;
}

async function workerLogin(worker, env = workerEnv) {
  const response = await worker.fetch(workerReq("/api/login", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password: workerPassword }),
  }), env);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

function workerAuthHeaders(cookie) {
  return { origin: "https://nash.example", cookie, "content-type": "application/json", "cf-connecting-ip": "203.0.113.20" };
}

test("Worker route: GET /api/gameverse/status sem sessão → 401", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(workerReq("/api/gameverse/status"), workerEnv);
  assert.equal(response.status, 401);
});

test("Worker route: POST /api/gameverse/signal sem sessão → 401", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(workerReq("/api/gameverse/signal", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ type: "offer", sdp: "v=0" }),
  }), workerEnv);
  assert.equal(response.status, 401);
});

test("Worker route: POST /api/gameverse/session/end sem sessão → 401", async () => {
  const worker = await loadWorker();
  const response = await worker.fetch(workerReq("/api/gameverse/session/end", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ game: GAMEVERSE_GAME_ID }),
  }), workerEnv);
  assert.equal(response.status, 401);
});

test("Worker route: status autenticado sem host → 200 configured:false com motivo", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const response = await worker.fetch(workerReq("/api/gameverse/status", { headers: workerAuthHeaders(cookie) }), workerEnv);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.configured, false);
  assert.equal(data.hostConfigured, false);
  assert.equal(data.sessionActive, false);
  assert.match(data.reason, /Nenhum host WebRTC configurado/);
});

test("Worker route: signal autenticado sem host → 503 com o motivo verdadeiro", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const response = await worker.fetch(workerReq("/api/gameverse/signal", {
    method: "POST",
    headers: workerAuthHeaders(cookie),
    body: JSON.stringify({ type: "offer", sdp: "v=0\r\noffer" }),
  }), workerEnv);
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.match(data.error, /Nenhum host WebRTC configurado/);
});

test("Worker route: session/end autenticado → 200 {ended:true}", async () => {
  const worker = await loadWorker();
  const cookie = await workerLogin(worker);
  const response = await worker.fetch(workerReq("/api/gameverse/session/end", {
    method: "POST",
    headers: workerAuthHeaders(cookie),
    body: JSON.stringify({ game: GAMEVERSE_GAME_ID }),
  }), workerEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ended: true, game: GAMEVERSE_GAME_ID });
});

test("Worker route: status com host configurado → configured:true sem vazar token/URL", async () => {
  const worker = await loadWorker();
  const hostEnv = {
    ...workerEnv,
    GAMEVERSE_HOST_URL: "https://host-interno.example",
    GAMEVERSE_HOST_TOKEN: "token-que-nunca-vaza-123",
  };
  const cookie = await workerLogin(worker, hostEnv);
  const response = await worker.fetch(workerReq("/api/gameverse/status", { headers: workerAuthHeaders(cookie) }), hostEnv);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.configured, true);
  assert.equal(data.hostConfigured, true);
  const text = JSON.stringify(data);
  assert.equal(text.includes("token-que-nunca-vaza-123"), false);
  assert.equal(text.includes("host-interno.example"), false);
});
