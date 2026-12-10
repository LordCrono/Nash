// NASH Gameverse — Wukong Cloud Stream: gerenciador de conexão e entrada.
//
// Cliente WebRTC real para jogar Black Myth: Wukong (cópia legítima do usuário)
// transmitido a partir de um host do usuário. O navegador recebe vídeo/áudio
// (MediaStream) e envia entradas (DataChannel). A sinalização passa SEMPRE pelo
// Worker do NASH (/api/gameverse/signal); o navegador nunca vê o token do host
// nem fala com o host diretamente.
//
// REGRAS DE HONESTIDADE (auditoria FORÇA DELTA Ω):
// - Sem host configurado, connect() recusa com o motivo verdadeiro e NUNCA finge
//   uma sessão. Latência/FPS só existem medidos; antes disso, "—" (null).
// - Sem stream simulado: nenhum frame pré-gravado, nenhuma animação apresentada
//   como gameplay. O teste de loopback/echo é teste e se chama teste.
// - Nenhuma credencial, URL ou host hardcoded. O endpoint vem do Worker.
//
// Módulo ES sem imports. No navegador, registra window.NashWukongConnection;
// no node, é importável para testes. Nenhum global de navegador é acessado no
// topo do módulo: tudo passa por dependências injetadas (fetch, RTCPeerConnection,
// navigator, requestAnimationFrame) com padrões seguros.

export const GAMEVERSE_GAME_ID = "black-myth-wukong";
export const GAMEVERSE_GAME_NAME = "Black Myth: Wukong";
export const GAMEVERSE_INPUT_CHANNEL = "nash-input";
export const GAMEVERSE_MAX_RECONNECT_ATTEMPTS = 5;
export const GAMEVERSE_PING_INTERVAL_MS = 2000;
export const GAMEVERSE_PING_TIMEOUT_MS = 5000;
export const GAMEVERSE_QUALITY_INTERVAL_MS = 5000;
export const GAMEVERSE_GAMEPAD_DEADZONE = 0.15;
export const GAMEVERSE_GAMEPAD_SEND_MIN_MS = 50;

export const CONNECTION_STATES = [
  "idle",
  "host_check",
  "waiting_host",
  "connecting",
  "handshake",
  "streaming",
  "paused",
  "reconnecting",
  "ended",
];

// Transições permitidas da máquina de estados (alinhada ao plano da auditoria:
// idle → host_check → waiting_host → connecting → handshake → streaming →
// paused → reconnecting → ended). Qualquer outra transição é rejeitada.
export const ALLOWED_TRANSITIONS = {
  idle: ["host_check", "ended"],
  host_check: ["waiting_host", "connecting", "ended"],
  waiting_host: ["host_check", "ended"],
  connecting: ["handshake", "reconnecting", "ended"],
  handshake: ["streaming", "reconnecting", "ended"],
  streaming: ["paused", "reconnecting", "ended"],
  paused: ["streaming", "ended"],
  reconnecting: ["connecting", "ended"],
  ended: [],
};

export const QUALITY_LEVELS = ["high", "medium", "low"];

// --- Codificação de entrada (formato de fio, JSON compacto) -----------------
// Toda mensagem carrega `t` (timestamp ms do cliente) para medir RTT e ordenar.
// Teclado:   { type:"key",   code:"KeyW", down:true,  t }
// Gamepad:   { type:"pad",   index:0, b:[0,1,...], a:[0.5,-0.25,...], t }
// Toque:     { type:"touch", control:"stick"|"btn:A", x, y, down, t }
// Controle:  { type:"ping",  t } / { type:"pong", t } / { type:"quality", level, t }
// Os codificadores lançam TypeError em entrada inválida (fail-closed).

function requireTimestamp(value) {
  const t = value === undefined ? Date.now() : value;
  if (!Number.isFinite(t) || t < 0) throw new TypeError("timestamp inválido.");
  return Math.floor(t);
}

export function encodeKeyboardInput(event, timestamp) {
  if (!event || typeof event.code !== "string" || !event.code) {
    throw new TypeError("Evento de teclado sem code.");
  }
  if (typeof event.down !== "boolean") throw new TypeError("Evento de teclado sem down.");
  return { type: "key", code: event.code, down: event.down, t: requireTimestamp(timestamp ?? event.t) };
}

function clampAxis(value) {
  if (!Number.isFinite(value)) throw new TypeError("Eixo do gamepad inválido.");
  return Math.round(Math.max(-1, Math.min(1, value)) * 1000) / 1000;
}

export function encodeGamepadInput(state, timestamp) {
  if (!state || typeof state.index !== "number" || !Number.isInteger(state.index) || state.index < 0) {
    throw new TypeError("Estado de gamepad sem index válido.");
  }
  if (!Array.isArray(state.buttons) || !Array.isArray(state.axes)) {
    throw new TypeError("Estado de gamepad sem buttons/axes.");
  }
  return {
    type: "pad",
    index: state.index,
    b: state.buttons.map((pressed) => (pressed ? 1 : 0)),
    a: state.axes.map(clampAxis),
    t: requireTimestamp(timestamp ?? state.t),
  };
}

export function encodeTouchInput(control, timestamp) {
  if (!control || typeof control !== "object") throw new TypeError("Controle de toque inválido.");
  const t = requireTimestamp(timestamp ?? control.t);
  if (control.control === "stick") {
    if (!Number.isFinite(control.x) || !Number.isFinite(control.y)) {
      throw new TypeError("Analógico sem x/y.");
    }
    return { type: "touch", control: "stick", x: clampAxis(control.x), y: clampAxis(control.y), t };
  }
  if (typeof control.control === "string" && control.control.startsWith("btn:") && typeof control.down === "boolean") {
    return { type: "touch", control: control.control, down: control.down, t };
  }
  throw new TypeError("Controle de toque desconhecido.");
}

export function decodeGameverseInput(value) {
  const message = typeof value === "string" ? JSON.parse(value) : value;
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    throw new TypeError("Mensagem de entrada inválida.");
  }
  if (typeof message.t !== "number" || !Number.isFinite(message.t)) {
    throw new TypeError("Mensagem de entrada sem timestamp.");
  }
  if (message.type === "key") {
    if (typeof message.code !== "string" || !message.code || typeof message.down !== "boolean") {
      throw new TypeError("Mensagem de teclado inválida.");
    }
    return { type: "key", code: message.code, down: message.down, t: message.t };
  }
  if (message.type === "pad") {
    if (!Number.isInteger(message.index) || message.index < 0 || !Array.isArray(message.b) || !Array.isArray(message.a)) {
      throw new TypeError("Mensagem de gamepad inválida.");
    }
    return { type: "pad", index: message.index, b: message.b.map((v) => (v ? 1 : 0)), a: message.a.map(clampAxis), t: message.t };
  }
  if (message.type === "touch") return encodeTouchInput({ control: message.control, x: message.x, y: message.y, down: message.down, t: message.t });
  if (message.type === "ping" || message.type === "pong") return { type: message.type, t: message.t };
  if (message.type === "quality") {
    if (!QUALITY_LEVELS.includes(message.level)) throw new TypeError("Nível de qualidade inválido.");
    return { type: "quality", level: message.level, t: message.t };
  }
  throw new TypeError("Tipo de mensagem de entrada desconhecido: " + String(message.type));
}

// --- Backoff de reconexão ----------------------------------------------------
export function backoffDelayMs(attempt) {
  if (!Number.isInteger(attempt) || attempt < 0) throw new TypeError("Tentativa inválida.");
  return Math.min(30000, 1000 * 2 ** attempt);
}

// --- Qualidade adaptativa ----------------------------------------------------
// RTT medido no DataChannel (ping/pong). Sem medição, não há palpite (null).
export function qualityForRtt(rttMs) {
  if (rttMs === null || rttMs === undefined) return null;
  if (!Number.isFinite(rttMs) || rttMs < 0) throw new TypeError("RTT inválido.");
  if (rttMs < 80) return "high";
  if (rttMs < 180) return "medium";
  return "low";
}

// --- Detecção de capacidades do navegador ------------------------------------
export function isTouchDevice(nav = typeof navigator !== "undefined" ? navigator : undefined, win = typeof window !== "undefined" ? window : undefined) {
  if (!nav && !win) return false;
  if (win && "ontouchstart" in win) return true;
  return typeof nav?.maxTouchPoints === "number" && nav.maxTouchPoints > 0;
}

// O Safari do iOS NÃO expõe a Gamepad API: no iPhone, o caminho é o toque
// (DOM) ou um app nativo. Esta função diz a verdade sobre o navegador atual.
export function isGamepadSupported(nav = typeof navigator !== "undefined" ? navigator : undefined) {
  return typeof nav?.getGamepads === "function";
}

export function defaultIceServers() {
  // STUN público do Google, apenas para descoberta de ICE. Nenhum TURN
  // configurado: sem relay próprio, P2P direto é o único transporte.
  return [{ urls: "stun:stun.l.google.com:19302" }];
}

// --- Gerenciador de conexão --------------------------------------------------
export class GameverseConnection {
  constructor(options = {}) {
    this.gameId = options.gameId || GAMEVERSE_GAME_ID;
    this.statusUrl = options.statusUrl || "/api/gameverse/status";
    this.signalUrl = options.signalUrl || "/api/gameverse/signal";
    this.endUrl = options.endUrl || "/api/gameverse/session/end";
    this.fetchFn = options.fetchFn || (typeof fetch !== "undefined" ? fetch.bind(typeof globalThis !== "undefined" ? globalThis : undefined) : null);
    this.RTCPeerConnectionClass = options.RTCPeerConnectionClass || (typeof RTCPeerConnection !== "undefined" ? RTCPeerConnection : null);
    this.iceServers = options.iceServers || defaultIceServers();
    this.navigatorRef = options.navigatorRef || (typeof navigator !== "undefined" ? navigator : null);
    this.requestAnimationFrameFn = options.requestAnimationFrameFn || (typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame : null);
    this.timers = options.timers || { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id), setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (id) => clearInterval(id) };
    this.now = options.now || (() => Date.now());
    this.onState = typeof options.onState === "function" ? options.onState : () => {};
    this.onStats = typeof options.onStats === "function" ? options.onStats : () => {};
    this.onRemoteStream = typeof options.onRemoteStream === "function" ? options.onRemoteStream : () => {};
    this.onError = typeof options.onError === "function" ? options.onError : () => {};

    this.state = "idle";
    this.lastError = null;
    this.hostConfigured = false;
    this.reconnectAttempts = 0;
    this.droppedInputs = 0;
    this.sentInputs = 0;
    this.rttMs = null;
    this.signalRttMs = null;
    this.qualityLevel = null;
    this.gamepadSupported = isGamepadSupported(this.navigatorRef);
    this.touchDevice = isTouchDevice(this.navigatorRef, typeof window !== "undefined" ? window : undefined);

    this.peerConnection = null;
    this.inputChannel = null;
    this.remoteStream = null;
    this.pendingPings = new Map();
    this.pingTimer = null;
    this.qualityTimer = null;
    this.reconnectTimer = null;
    this.gamepadRafId = null;
    this.gamepadLastSentAt = 0;
    this.gamepadLastState = null;
    this.keyboardTarget = null;
    this.boundKeyDown = null;
    this.boundKeyUp = null;
    this.destroyed = false;
  }

  transition(next) {
    const allowed = ALLOWED_TRANSITIONS[this.state] || [];
    if (!allowed.includes(next)) {
      throw new Error(`Transição de estado inválida: ${this.state} → ${next}.`);
    }
    this.state = next;
    this.onState(next, this.getStats());
    return next;
  }

  getStats() {
    return {
      game: this.gameId,
      state: this.state,
      hostConfigured: this.hostConfigured,
      gamepadSupported: this.gamepadSupported,
      touchDevice: this.touchDevice,
      rttMs: this.rttMs,
      signalRttMs: this.signalRttMs,
      qualityLevel: this.qualityLevel,
      reconnectAttempts: this.reconnectAttempts,
      sentInputs: this.sentInputs,
      droppedInputs: this.droppedInputs,
      lastError: this.lastError,
    };
  }

  async fetchStatus() {
    if (typeof this.fetchFn !== "function") throw new Error("fetch não disponível neste ambiente.");
    const started = this.now();
    const response = await this.fetchFn(this.statusUrl, { method: "GET", headers: { accept: "application/json" } });
    this.signalRttMs = this.now() - started;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Falha ao verificar o host do Gameverse.");
    return data;
  }

  async signal(payload) {
    if (typeof this.fetchFn !== "function") throw new Error("fetch não disponível neste ambiente.");
    const started = this.now();
    const response = await this.fetchFn(this.signalUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload),
    });
    this.signalRttMs = this.now() - started;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Falha na sinalização do Gameverse.");
    return data;
  }

  async connect() {
    if (this.destroyed) throw new Error("Conexão destruída.");
    if (this.state !== "idle" && this.state !== "waiting_host") {
      throw new Error(`Não é possível conectar no estado ${this.state}.`);
    }
    this.lastError = null;
    this.transition("host_check");
    let status;
    try {
      status = await this.fetchStatus();
    } catch (error) {
      this.lastError = error.message;
      this.onError(this.lastError);
      this.transition("waiting_host");
      return this.getStats();
    }
    this.hostConfigured = status?.hostConfigured === true && status?.configured === true;
    if (!this.hostConfigured) {
      this.lastError = typeof status?.reason === "string" && status.reason
        ? status.reason
        : "Nenhum host WebRTC configurado para o Gameverse.";
      this.onError(this.lastError);
      this.transition("waiting_host");
      return this.getStats();
    }
    return this.startPeerConnection();
  }

  async startPeerConnection() {
    if (typeof this.RTCPeerConnectionClass !== "function") {
      this.lastError = "WebRTC não está disponível neste navegador.";
      this.onError(this.lastError);
      this.transition("ended");
      return this.getStats();
    }
    this.transition("connecting");
    try {
      this.peerConnection = new this.RTCPeerConnectionClass({ iceServers: this.iceServers });
      this.inputChannel = this.peerConnection.createDataChannel(GAMEVERSE_INPUT_CHANNEL, { ordered: true });
      this.inputChannel.onmessage = (event) => this.handleChannelMessage(event);
      this.inputChannel.onopen = () => {
        if (this.state === "handshake") this.transition("streaming");
        this.startPingLoop();
        this.startQualityLoop();
      };
      this.inputChannel.onclose = () => this.handleTransportLost("O canal de entrada foi fechado.");
      this.peerConnection.onicecandidate = (event) => {
        if (event?.candidate) {
          this.signal({ type: "ice", candidate: event.candidate }).catch(() => {});
        }
      };
      this.peerConnection.ontrack = (event) => {
        this.remoteStream = event?.streams?.[0] || null;
        if (this.remoteStream) this.onRemoteStream(this.remoteStream);
      };
      this.peerConnection.onconnectionstatechange = () => {
        const connectionState = this.peerConnection?.connectionState;
        if ((connectionState === "disconnected" || connectionState === "failed") &&
            (this.state === "streaming" || this.state === "handshake" || this.state === "connecting")) {
          this.handleTransportLost("A conexão com o host foi perdida.");
        }
      };
      const offer = await this.peerConnection.createOffer({ offerToReceiveVideo: true, offerToReceiveAudio: true });
      await this.peerConnection.setLocalDescription(offer);
      this.transition("handshake");
      const answer = await this.signal({ type: "offer", sdp: offer.sdp });
      if (!answer || typeof answer.sdp !== "string" || !answer.sdp) {
        throw new Error("O host não devolveu uma resposta SDP válida.");
      }
      await this.peerConnection.setRemoteDescription({ type: "answer", sdp: answer.sdp });
      return this.getStats();
    } catch (error) {
      this.lastError = error.message;
      this.onError(this.lastError);
      this.cleanupPeerConnection();
      if (this.state !== "ended") this.startReconnect();
      return this.getStats();
    }
  }

  handleChannelMessage(event) {
    let message;
    try {
      message = decodeGameverseInput(typeof event?.data === "string" ? event.data : event?.data);
    } catch {
      return;
    }
    if (message.type === "pong") {
      const sentAt = this.pendingPings.get(message.t);
      if (sentAt !== undefined) {
        this.rttMs = this.now() - sentAt;
        this.pendingPings.delete(message.t);
        this.onStats(this.getStats());
      }
    }
  }

  sendRaw(message) {
    if (!this.inputChannel || this.inputChannel.readyState !== "open") {
      this.droppedInputs += 1;
      return false;
    }
    this.inputChannel.send(typeof message === "string" ? message : JSON.stringify(message));
    this.sentInputs += 1;
    return true;
  }

  sendInput(message) {
    const decoded = decodeGameverseInput(message);
    return this.sendRaw(decoded);
  }

  sendPing() {
    if (!this.inputChannel || this.inputChannel.readyState !== "open") return false;
    const t = this.now();
    this.pendingPings.set(t, t);
    this.timers.setTimeout(() => this.pendingPings.delete(t), GAMEVERSE_PING_TIMEOUT_MS);
    return this.sendRaw({ type: "ping", t });
  }

  startPingLoop() {
    this.stopPingLoop();
    this.pingTimer = this.timers.setInterval(() => this.sendPing(), GAMEVERSE_PING_INTERVAL_MS);
  }

  stopPingLoop() {
    if (this.pingTimer !== null) this.timers.clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  sendQualityHint() {
    const level = qualityForRtt(this.rttMs);
    if (level === null || level === this.qualityLevel) return false;
    this.qualityLevel = level;
    const sent = this.sendRaw({ type: "quality", level, t: this.now() });
    if (sent) this.onStats(this.getStats());
    return sent;
  }

  startQualityLoop() {
    this.stopQualityLoop();
    this.qualityTimer = this.timers.setInterval(() => this.sendQualityHint(), GAMEVERSE_QUALITY_INTERVAL_MS);
  }

  stopQualityLoop() {
    if (this.qualityTimer !== null) this.timers.clearInterval(this.qualityTimer);
    this.qualityTimer = null;
  }

  handleTransportLost(reason) {
    if (this.state === "ended") return;
    this.lastError = reason;
    this.onError(reason);
    this.cleanupPeerConnection();
    this.startReconnect();
  }

  startReconnect() {
    if (this.state === "ended" || this.destroyed) return;
    if (this.reconnectAttempts >= GAMEVERSE_MAX_RECONNECT_ATTEMPTS) {
      this.lastError = `Não foi possível restabelecer a conexão após ${GAMEVERSE_MAX_RECONNECT_ATTEMPTS} tentativas.`;
      this.onError(this.lastError);
      if (this.state !== "ended") this.transition("ended");
      return;
    }
    if (this.state !== "reconnecting") this.transition("reconnecting");
    const delay = backoffDelayMs(this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed || this.state === "ended") return;
      this.startPeerConnection().catch(() => {});
    }, delay);
  }

  pause() {
    if (this.state !== "streaming") throw new Error(`Não é possível pausar no estado ${this.state}.`);
    this.transition("paused");
    this.stopPingLoop();
    this.stopQualityLoop();
  }

  resume() {
    if (this.state !== "paused") throw new Error(`Não é possível retomar no estado ${this.state}.`);
    this.transition("streaming");
    this.startPingLoop();
    this.startQualityLoop();
  }

  attachKeyboard(target) {
    if (!target || typeof target.addEventListener !== "function") throw new TypeError("Alvo de teclado inválido.");
    this.detachKeyboard();
    this.keyboardTarget = target;
    this.boundKeyDown = (event) => {
      if (event.repeat) return;
      if (this.state !== "streaming") return;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault?.();
      this.sendInput(encodeKeyboardInput({ code: event.code, down: true, t: this.now() }));
    };
    this.boundKeyUp = (event) => {
      if (this.state !== "streaming") return;
      this.sendInput(encodeKeyboardInput({ code: event.code, down: false, t: this.now() }));
    };
    target.addEventListener("keydown", this.boundKeyDown);
    target.addEventListener("keyup", this.boundKeyUp);
  }

  detachKeyboard() {
    if (this.keyboardTarget && this.boundKeyDown) {
      this.keyboardTarget.removeEventListener("keydown", this.boundKeyDown);
      this.keyboardTarget.removeEventListener("keyup", this.boundKeyUp);
    }
    this.keyboardTarget = null;
    this.boundKeyDown = null;
    this.boundKeyUp = null;
  }

  pollGamepadsOnce() {
    if (!this.gamepadSupported || !this.navigatorRef || typeof this.navigatorRef.getGamepads !== "function") return null;
    const gamepads = this.navigatorRef.getGamepads();
    const pad = Array.from(gamepads || []).find((item) => item && item.connected);
    if (!pad) return null;
    const now = this.now();
    if (now - this.gamepadLastSentAt < GAMEVERSE_GAMEPAD_SEND_MIN_MS) return null;
    const buttons = Array.from(pad.buttons || []).map((button) => (button?.pressed ? 1 : 0));
    const axes = Array.from(pad.axes || []).map((value) => (Math.abs(value) < GAMEVERSE_GAMEPAD_DEADZONE ? 0 : value));
    const state = { index: pad.index, buttons, axes };
    const previous = this.gamepadLastState;
    const changed = !previous || previous.index !== state.index ||
      previous.buttons.length !== buttons.length || previous.buttons.some((v, i) => v !== buttons[i]) ||
      previous.axes.length !== axes.length || previous.axes.some((v, i) => Math.abs(v - axes[i]) > 0.01);
    if (!changed) return null;
    this.gamepadLastState = state;
    this.gamepadLastSentAt = now;
    const encoded = encodeGamepadInput(state, now);
    this.sendInput(encoded);
    return encoded;
  }

  startGamepadPolling() {
    if (typeof this.requestAnimationFrameFn !== "function") return;
    const loop = () => {
      if (this.destroyed || this.state === "ended") return;
      if (this.state === "streaming") this.pollGamepadsOnce();
      this.gamepadRafId = this.requestAnimationFrameFn(loop);
    };
    this.gamepadRafId = this.requestAnimationFrameFn(loop);
  }

  cleanupPeerConnection() {
    this.stopPingLoop();
    this.stopQualityLoop();
    // Desliga os handlers e limpa as referências ANTES de fechar: o close()
    // de um DataChannel pode disparar onclose de forma síncrona, e fechar
    // de novo dentro do handler causaria recursão (handleTransportLost →
    // cleanup → close → onclose → ...). Com os handlers nulos, o close é
    // idempotente e nunca reentra.
    const channel = this.inputChannel;
    const pc = this.peerConnection;
    this.inputChannel = null;
    this.peerConnection = null;
    this.remoteStream = null;
    if (channel) {
      channel.onopen = null;
      channel.onmessage = null;
      channel.onclose = null;
      try { channel.close?.(); } catch {}
    }
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try { pc.close?.(); } catch {}
    }
  }

  async end() {
    if (this.state === "ended") return this.getStats();
    this.destroyed = true;
    if (this.reconnectTimer !== null) this.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.detachKeyboard();
    this.cleanupPeerConnection();
    this.transition("ended");
    if (typeof this.fetchFn === "function") {
      try {
        await this.fetchFn(this.endUrl, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ game: this.gameId }),
        });
      } catch {}
    }
    return this.getStats();
  }
}

if (typeof window !== "undefined") {
  window.NashWukongConnection = {
    GameverseConnection,
    CONNECTION_STATES,
    ALLOWED_TRANSITIONS,
    QUALITY_LEVELS,
    GAMEVERSE_GAME_ID,
    GAMEVERSE_GAME_NAME,
    GAMEVERSE_INPUT_CHANNEL,
    GAMEVERSE_MAX_RECONNECT_ATTEMPTS,
    backoffDelayMs,
    qualityForRtt,
    encodeKeyboardInput,
    encodeGamepadInput,
    encodeTouchInput,
    decodeGameverseInput,
    isTouchDevice,
    isGamepadSupported,
  };
}
