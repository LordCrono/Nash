// NASH Gameverse — Wukong Cloud Stream: player/viewport.
//
// Tela do jogador: viewport fullscreen responsivo, overlay discreto de status
// (latência, FPS, conexão, reconectar e sair), controles virtuais de toque
// (analógico + botões de ação) ativados automaticamente em dispositivos touch,
// tela de carregamento/handshake, tela de queda de conexão e tela honesta de
// "sem host configurado".
//
// Visual NASH90s: fundo escuro, gradientes violeta/roxo, marca do infinito,
// cartões arredondados — o mesmo idioma das referências do usuário.
//
// REGRAS DE HONESTIDADE (auditoria FORÇA DELTA Ω):
// - Latência e FPS aparecem SOMENTE medidos; antes disso, "—". Nunca há número
//   inventado, estimado ou fixo.
// - Sem host configurado, o player mostra o motivo verdadeiro e o botão JOGAR
//   fica desabilitado — nunca um botão ativo que leva a nada.
// - Sem stream simulado: sem vídeo pré-gravado, sem animação apresentada como
//   gameplay. Enquanto não há MediaStream remoto, o viewport mostra o estado
//   real (carregando / aguardando host / conexão perdida).
//
// Módulo ES. Importa o gerenciador de conexão do arquivo vizinho. No navegador,
// registra window.NashWukong = { mount }. Nenhum acesso a document/window no
// topo do módulo: tudo acontece dentro de mount().

import {
  GameverseConnection,
  GAMEVERSE_GAME_NAME,
  encodeTouchInput,
  isGamepadSupported,
  isTouchDevice,
} from "./nash-wukong-connection.js";

const NASH_WUKONG_STYLE = `
.nash-wukong { position: relative; width: 100%; height: 100%; min-height: 420px; background: #07030f; color: #f2ecff; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; overflow: hidden; border-radius: 20px; }
.nash-wukong--fullscreen { position: fixed; inset: 0; z-index: 9999; border-radius: 0; min-height: 100%; }
.nash-wukong__video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
.nash-wukong__stage { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; text-align: center; background: radial-gradient(120% 100% at 50% 0%, #2a1150 0%, #12081f 55%, #07030f 100%); }
.nash-wukong__infinity { width: 64px; height: 32px; }
.nash-wukong__title { font-size: 22px; font-weight: 800; letter-spacing: .02em; margin: 0; }
.nash-wukong__subtitle { font-size: 14px; color: #b9a8e8; margin: 0; max-width: 420px; line-height: 1.5; }
.nash-wukong__reason { font-size: 13px; color: #e8b4ff; background: rgba(168, 85, 247, .12); border: 1px solid rgba(168, 85, 247, .35); border-radius: 12px; padding: 10px 14px; max-width: 420px; line-height: 1.5; }
.nash-wukong__spinner { width: 44px; height: 44px; border-radius: 50%; border: 4px solid rgba(168, 85, 247, .25); border-top-color: #a855f7; animation: nash-wukong-spin 1s linear infinite; }
@keyframes nash-wukong-spin { to { transform: rotate(360deg); } }
.nash-wukong__steps { font-size: 13px; color: #b9a8e8; line-height: 1.7; margin: 0; }
.nash-wukong__button { appearance: none; border: 0; border-radius: 999px; padding: 12px 22px; font-size: 15px; font-weight: 700; cursor: pointer; background: linear-gradient(135deg, #7c3aed, #a855f7); color: #fff; box-shadow: 0 6px 24px rgba(168, 85, 247, .45); }
.nash-wukong__button:disabled { opacity: .45; cursor: not-allowed; box-shadow: none; }
.nash-wukong__button--ghost { background: rgba(255, 255, 255, .08); box-shadow: none; border: 1px solid rgba(255, 255, 255, .18); }
.nash-wukong__overlay { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: linear-gradient(180deg, rgba(7, 3, 15, .85), rgba(7, 3, 15, 0)); font-size: 12px; pointer-events: none; }
.nash-wukong__overlay > * { pointer-events: auto; }
.nash-wukong__dot { width: 9px; height: 9px; border-radius: 50%; background: #666; flex: none; }
.nash-wukong__dot--on { background: #34d399; box-shadow: 0 0 8px #34d399; }
.nash-wukong__dot--warn { background: #fbbf24; box-shadow: 0 0 8px #fbbf24; }
.nash-wukong__dot--off { background: #f87171; box-shadow: 0 0 8px #f87171; }
.nash-wukong__stat { background: rgba(7, 3, 15, .6); border: 1px solid rgba(255, 255, 255, .12); border-radius: 999px; padding: 5px 10px; white-space: nowrap; }
.nash-wukong__stat b { color: #fff; }
.nash-wukong__spacer { flex: 1; }
.nash-wukong__iconbtn { appearance: none; border: 1px solid rgba(255, 255, 255, .18); background: rgba(7, 3, 15, .6); color: #fff; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
.nash-wukong__touch { position: absolute; inset: auto 0 0 0; display: none; justify-content: space-between; align-items: flex-end; padding: 0 18px 22px; pointer-events: none; }
.nash-wukong__touch--on { display: flex; }
.nash-wukong__stick { position: relative; width: 128px; height: 128px; border-radius: 50%; background: rgba(255, 255, 255, .07); border: 1px solid rgba(255, 255, 255, .22); pointer-events: auto; touch-action: none; }
.nash-wukong__stick-knob { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; background: linear-gradient(135deg, #7c3aed, #a855f7); box-shadow: 0 4px 16px rgba(0, 0, 0, .5); }
.nash-wukong__pad { display: grid; grid-template-columns: repeat(3, 56px); grid-template-rows: repeat(3, 56px); gap: 6px; pointer-events: auto; }
.nash-wukong__padbtn { appearance: none; border-radius: 50%; border: 1px solid rgba(255, 255, 255, .25); background: rgba(124, 58, 237, .35); color: #fff; font-size: 15px; font-weight: 800; cursor: pointer; touch-action: none; }
.nash-wukong__padbtn--small { font-size: 10px; border-radius: 999px; }
.nash-wukong__hint { position: absolute; left: 0; right: 0; bottom: 8px; text-align: center; font-size: 11px; color: #b9a8e8; pointer-events: none; }
.nash-wukong__audio-note { font-size: 12px; color: #fbbf24; }
@media (max-width: 480px) {
  .nash-wukong__title { font-size: 19px; }
  .nash-wukong__overlay { flex-wrap: wrap; }
  .nash-wukong__stick { width: 112px; height: 112px; }
  .nash-wukong__pad { grid-template-columns: repeat(3, 48px); grid-template-rows: repeat(3, 48px); }
}
`;

const INFINITY_SVG = `<svg class="nash-wukong__infinity" viewBox="0 0 64 32" fill="none" aria-hidden="true"><path d="M16 16c0-6 5-10 9-10s8 4 8 10-4 10-8 10-9-4-9-10Zm32 0c0-6 5-10 9-10" stroke="#a855f7" stroke-width="4" stroke-linecap="round"/><path d="M48 16c0 6-5 10-9 10s-8-4-8-10 4-10 8-10 9 4 9 10Z" stroke="#7c3aed" stroke-width="4" stroke-linecap="round"/></svg>`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function formatMetric(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${Math.round(value)}${unit}`;
}

// Ponto de montagem: mount(container, options)
// options: { fetchFn, RTCPeerConnectionClass, statusUrl, signalUrl, endUrl,
//            onExit, onError, setupDocUrl }
// Retorna o controlador { connection, destroy() }.
// O App.js (ou uma página dedicada) monta com:
//   <div id="nash-wukong-root"></div>
//   <script type="module">
//     import { mount } from "./nash-wukong.js";
//     NashWukong.mount(document.getElementById("nash-wukong-root"));
//   </script>
export function mount(container, options = {}) {
  if (!container || typeof container.appendChild !== "function") {
    throw new TypeError("Container inválido para montar o player Wukong.");
  }
  const setupDocUrl = options.setupDocUrl || "./GAMEVERSE-SETUP.md";
  const connection = new GameverseConnection({
    fetchFn: options.fetchFn,
    RTCPeerConnectionClass: options.RTCPeerConnectionClass,
    statusUrl: options.statusUrl,
    signalUrl: options.signalUrl,
    endUrl: options.endUrl,
  });

  const root = el("div", "nash-wukong");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "NASH Gameverse — " + GAMEVERSE_GAME_NAME);
  const style = document.createElement("style");
  style.textContent = NASH_WUKONG_STYLE;
  root.appendChild(style);

  const video = el("video", "nash-wukong__video");
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  video.autoplay = true;
  video.hidden = true;
  root.appendChild(video);

  const stage = el("div", "nash-wukong__stage");
  root.appendChild(stage);

  const overlay = el("div", "nash-wukong__overlay");
  const dot = el("span", "nash-wukong__dot");
  const stateLabel = el("span", "nash-wukong__stat");
  const pingStat = el("span", "nash-wukong__stat");
  const fpsStat = el("span", "nash-wukong__stat");
  const spacer = el("span", "nash-wukong__spacer");
  const reconnectBtn = el("button", "nash-wukong__iconbtn", "Reconectar");
  reconnectBtn.type = "button";
  const fullscreenBtn = el("button", "nash-wukong__iconbtn", "Tela cheia");
  fullscreenBtn.type = "button";
  const exitBtn = el("button", "nash-wukong__iconbtn", "Sair");
  exitBtn.type = "button";
  overlay.append(dot, stateLabel, pingStat, fpsStat, spacer, reconnectBtn, fullscreenBtn, exitBtn);
  overlay.hidden = true;
  root.appendChild(overlay);

  const touchLayer = el("div", "nash-wukong__touch");
  const stick = el("div", "nash-wukong__stick");
  const knob = el("div", "nash-wukong__stick-knob");
  stick.appendChild(knob);
  const pad = el("div", "nash-wukong__pad");
  const padButtons = {};
  const padLayout = [
    ["", "", "btn:Y"],
    ["btn:X", "", "btn:B"],
    ["", "btn:A", ""],
  ];
  for (const row of padLayout) {
    for (const cell of row) {
      if (!cell) {
        pad.appendChild(el("span"));
        continue;
      }
      const label = cell.slice(4);
      const button = el("button", "nash-wukong__padbtn", label);
      button.type = "button";
      button.dataset.control = cell;
      pad.appendChild(button);
      padButtons[cell] = button;
    }
  }
  const startBtn = el("button", "nash-wukong__padbtn nash-wukong__padbtn--small", "Start");
  startBtn.type = "button";
  startBtn.dataset.control = "btn:Start";
  const selectBtn = el("button", "nash-wukong__padbtn nash-wukong__padbtn--small", "Select");
  selectBtn.type = "button";
  selectBtn.dataset.control = "btn:Select";
  padButtons["btn:Start"] = startBtn;
  padButtons["btn:Select"] = selectBtn;
  touchLayer.append(stick, pad);
  root.appendChild(touchLayer);

  const hint = el("div", "nash-wukong__hint");
  root.appendChild(hint);

  const audioNote = el("div", "nash-wukong__audio-note");
  audioNote.hidden = true;
  audioNote.textContent = "Toque para ativar o áudio do jogo.";
  root.appendChild(audioNote);

  let fpsFrames = 0;
  let fpsWindowStart = 0;
  let fpsValue = null;
  let fpsRafId = null;
  let destroyed = false;

  function renderStats() {
    const stats = connection.getStats();
    const labels = {
      idle: "Parado",
      host_check: "Verificando host…",
      waiting_host: "Sem host",
      connecting: "Conectando…",
      handshake: "Negociando…",
      streaming: "Transmitindo",
      paused: "Pausado",
      reconnecting: "Reconectando…",
      ended: "Encerrado",
    };
    stateLabel.innerHTML = "";
    stateLabel.appendChild(document.createTextNode(labels[stats.state] || stats.state));
    pingStat.innerHTML = "";
    pingStat.appendChild(document.createTextNode("Ping "));
    pingStat.appendChild(el("b", null, formatMetric(stats.rttMs, " ms")));
    fpsStat.innerHTML = "";
    fpsStat.appendChild(document.createTextNode("FPS "));
    fpsStat.appendChild(el("b", null, fpsValue === null ? "—" : String(Math.round(fpsValue))));
    dot.className = "nash-wukong__dot" +
      (stats.state === "streaming" ? " nash-wukong__dot--on" :
        stats.state === "reconnecting" || stats.state === "connecting" || stats.state === "handshake" ? " nash-wukong__dot--warn" :
          stats.state === "ended" || stats.state === "waiting_host" ? " nash-wukong__dot--off" : "");
    reconnectBtn.disabled = !(stats.state === "streaming" || stats.state === "reconnecting" || stats.state === "paused" || stats.state === "ended");
  }

  function showStage(kind, data = {}) {
    stage.innerHTML = "";
    video.hidden = true;
    overlay.hidden = kind === "idle" ? true : false;
    touchLayer.classList.remove("nash-wukong__touch--on");
    if (kind === "waiting_host") {
      stage.insertAdjacentHTML("beforeend", INFINITY_SVG);
      stage.appendChild(el("h2", "nash-wukong__title", "Nenhum host configurado"));
      stage.appendChild(el("p", "nash-wukong__subtitle", "O NASH Gameverse está pronto, mas não há um PC hospedeiro com Black Myth: Wukong conectado."));
      stage.appendChild(el("p", "nash-wukong__reason", data.reason || "Sem host, não há transmissão — e o botão JOGAR fica desabilitado até um host existir."));
      const guide = el("a", "nash-wukong__button", "Ver como conectar um host");
      guide.href = setupDocUrl;
      guide.target = "_blank";
      guide.rel = "noopener";
      stage.appendChild(guide);
      const retry = el("button", "nash-wukong__button nash-wukong__button--ghost", "Verificar novamente");
      retry.type = "button";
      retry.addEventListener("click", () => connection.connect().catch(() => {}));
      stage.appendChild(retry);
      return;
    }
    if (kind === "loading") {
      stage.appendChild(el("div", "nash-wukong__spinner"));
      stage.appendChild(el("h2", "nash-wukong__title", data.title || "Conectando ao host…"));
      const steps = el("p", "nash-wukong__steps");
      steps.textContent = data.steps || "Verificando o host · negociando WebRTC · aguardando o primeiro frame.";
      stage.appendChild(steps);
      return;
    }
    if (kind === "dropped") {
      stage.insertAdjacentHTML("beforeend", INFINITY_SVG);
      stage.appendChild(el("h2", "nash-wukong__title", "Conexão perdida"));
      stage.appendChild(el("p", "nash-wukong__reason", data.reason || "O host parou de responder. Tentando reconectar automaticamente…"));
      const retry = el("button", "nash-wukong__button", "Tentar agora");
      retry.type = "button";
      retry.addEventListener("click", () => connection.connect().catch(() => {}));
      stage.appendChild(retry);
      const exit = el("button", "nash-wukong__button nash-wukong__button--ghost", "Encerrar sessão");
      exit.type = "button";
      exit.addEventListener("click", () => endSession());
      stage.appendChild(exit);
      return;
    }
    if (kind === "ended") {
      stage.insertAdjacentHTML("beforeend", INFINITY_SVG);
      stage.appendChild(el("h2", "nash-wukong__title", "Sessão encerrada"));
      stage.appendChild(el("p", "nash-wukong__subtitle", data.reason || "A sessão de Black Myth: Wukong foi encerrada."));
      const again = el("button", "nash-wukong__button", "Jogar novamente");
      again.type = "button";
      again.disabled = !connection.hostConfigured;
      again.addEventListener("click", () => connection.connect().catch(() => {}));
      stage.appendChild(again);
    }
  }

  function showStream() {
    stage.innerHTML = "";
    video.hidden = false;
    overlay.hidden = false;
    if (connection.touchDevice) touchLayer.classList.add("nash-wukong__touch--on");
    if (!connection.gamepadSupported) {
      hint.textContent = "Controle físico não suportado neste navegador — use os controles de toque.";
    } else {
      hint.textContent = "";
    }
  }

  function measureFps() {
    if (destroyed) return;
    const now = performance.now();
    if (fpsWindowStart === 0) fpsWindowStart = now;
    fpsFrames += 1;
    const elapsed = now - fpsWindowStart;
    if (elapsed >= 1000) {
      fpsValue = (fpsFrames * 1000) / elapsed;
      fpsFrames = 0;
      fpsWindowStart = now;
      renderStats();
    }
    if (typeof video.requestVideoFrameCallback === "function") {
      video.requestVideoFrameCallback(() => measureFps());
    } else {
      fpsRafId = requestAnimationFrame(measureFps);
    }
  }

  function onState(state) {
    renderStats();
    if (state === "waiting_host") showStage("waiting_host", { reason: connection.lastError });
    else if (state === "host_check" || state === "connecting" || state === "handshake") {
      showStage("loading", {
        title: state === "host_check" ? "Verificando o host…" : state === "connecting" ? "Conectando ao host…" : "Negociando a transmissão…",
      });
    } else if (state === "streaming") {
      showStream();
      if (typeof video.requestVideoFrameCallback === "function") {
        video.requestVideoFrameCallback(() => measureFps());
      } else {
        fpsRafId = requestAnimationFrame(measureFps);
      }
    } else if (state === "reconnecting") {
      showStage("dropped", { reason: connection.lastError || "Tentando reconectar…" });
    } else if (state === "ended") {
      showStage("ended", { reason: connection.lastError });
    }
  }

  connection.onState = onState;
  connection.onStats = () => renderStats();
  connection.onRemoteStream = (stream) => {
    video.srcObject = stream;
    video.play().catch(() => {
      audioNote.hidden = false;
      const enable = () => {
        video.play().catch(() => {});
        audioNote.hidden = true;
        root.removeEventListener("pointerdown", enable);
      };
      root.addEventListener("pointerdown", enable);
    });
  };
  connection.onError = () => renderStats();

  async function endSession() {
    await connection.end().catch(() => {});
    if (typeof options.onExit === "function") options.onExit();
  }

  reconnectBtn.addEventListener("click", () => {
    if (connection.state === "ended" || connection.state === "waiting_host") {
      connection.connect().catch(() => {});
    } else {
      connection.startReconnect();
    }
  });
  exitBtn.addEventListener("click", () => endSession());
  fullscreenBtn.addEventListener("click", () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      root.requestFullscreen?.().catch(() => {
        root.classList.toggle("nash-wukong--fullscreen");
      });
    }
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) root.classList.remove("nash-wukong--fullscreen");
  });

  // --- Controles virtuais de toque -------------------------------------------
  let stickPointerId = null;
  function stickVector(event) {
    const rect = stick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2;
    let x = (event.clientX - cx) / radius;
    let y = (event.clientY - cy) / radius;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x, y };
  }
  function moveKnob(x, y) {
    knob.style.transform = `translate(${x * 32}px, ${y * 32}px)`;
  }
  stick.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    stickPointerId = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    const { x, y } = stickVector(event);
    moveKnob(x, y);
    if (connection.state === "streaming") {
      connection.sendInput(encodeTouchInput({ control: "stick", x, y, t: Date.now() }));
    }
  });
  stick.addEventListener("pointermove", (event) => {
    if (event.pointerId !== stickPointerId) return;
    const { x, y } = stickVector(event);
    moveKnob(x, y);
    if (connection.state === "streaming") {
      connection.sendInput(encodeTouchInput({ control: "stick", x, y, t: Date.now() }));
    }
  });
  function stickEnd(event) {
    if (event.pointerId !== stickPointerId) return;
    stickPointerId = null;
    moveKnob(0, 0);
    if (connection.state === "streaming") {
      connection.sendInput(encodeTouchInput({ control: "stick", x: 0, y: 0, t: Date.now() }));
    }
  }
  stick.addEventListener("pointerup", stickEnd);
  stick.addEventListener("pointercancel", stickEnd);

  for (const [control, button] of Object.entries(padButtons)) {
    const down = (event) => {
      event.preventDefault();
      if (connection.state === "streaming") {
        connection.sendInput(encodeTouchInput({ control, down: true, t: Date.now() }));
      }
    };
    const up = (event) => {
      event.preventDefault();
      if (connection.state === "streaming") {
        connection.sendInput(encodeTouchInput({ control, down: false, t: Date.now() }));
      }
    };
    button.addEventListener("pointerdown", down);
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
    button.addEventListener("pointerleave", up);
  }

  container.appendChild(root);
  connection.attachKeyboard(root);
  root.tabIndex = 0;
  connection.startGamepadPolling();
  showStage("loading", { title: "Preparando o Gameverse…", steps: "Verificando se há um host configurado." });
  renderStats();
  connection.connect().catch(() => {});

  return {
    connection,
    root,
    video,
    async destroy() {
      destroyed = true;
      if (fpsRafId !== null) cancelAnimationFrame(fpsRafId);
      await connection.end().catch(() => {});
      root.remove();
    },
  };
}

if (typeof window !== "undefined") {
  window.NashWukong = { mount };
  if (typeof document !== "undefined") {
    const auto = () => {
      const target = document.getElementById("nash-wukong-root");
      if (target && !target.hasChildNodes()) mount(target);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto);
    else auto();
  }
}
