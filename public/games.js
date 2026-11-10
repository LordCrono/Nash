import {
  STREET_SESSION_BEST_KEY, STREET_SESSION_SAVE_KEY, createGameState, jumpPlayer,
  parseGameSave, serializeGameSave, stepGame,
} from "./street-session-engine.js?v=nash-games-2";
import { isGamepadJumpPressed, isNewGamepadJumpPress } from "./gamepad-controls.js?v=nash-gamepad-1";

document.addEventListener("DOMContentLoaded", () => {
  const section = document.getElementById("games-section"), canvas = document.getElementById("skate-game");
  if (!section || !canvas) return;
  const context = canvas.getContext("2d");
  const startButton = document.getElementById("game-start"), pauseButton = document.getElementById("game-pause");
  const saveButton = document.getElementById("game-save"), resumeButton = document.getElementById("game-resume");
  const jumpButton = document.getElementById("game-jump"), scoreElement = document.getElementById("game-score");
  const fullscreenButton = document.getElementById("game-fullscreen");
  const bestElement = document.getElementById("game-best"), statusElement = document.getElementById("game-save-status");
  if (!context || !startButton || !pauseButton || !saveButton || !resumeButton || !jumpButton || !fullscreenButton || !scoreElement || !bestElement || !statusElement) return;
  const width = canvas.width, height = canvas.height, floor = 292;
  let best = readBest(), state = createGameState({ best, floor }), savedAvailable = false, raf = 0, last = 0;
  let gamepadJumpWasPressed = false;
  function readBest() { try { const value = Number(localStorage.getItem(STREET_SESSION_BEST_KEY)); return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0; } catch { return 0; } }
  function readSave() {
    try { const raw = localStorage.getItem(STREET_SESSION_SAVE_KEY); if (!raw) return null; const saved = parseGameSave(raw, { best }); if (!saved) localStorage.removeItem(STREET_SESSION_SAVE_KEY); return saved; }
    catch { return null; }
  }
  function setStatus(message) { statusElement.textContent = message; }
  function isFullscreenActive() {
    return document.fullscreenElement === section || Boolean(section.classList?.contains?.("is-expanded"));
  }
  function updateFullscreenButton() {
    const active = isFullscreenActive();
    fullscreenButton.textContent = active ? "Sair da tela cheia" : "Tela cheia";
    fullscreenButton.setAttribute?.("aria-pressed", String(active));
  }
  function enterExpandedMode() {
    section.classList?.add?.("is-expanded");
    document.body?.classList?.add?.("game-immersive-open");
    setStatus("Tela cheia nativa indisponível ou bloqueada; modo imersivo local ativado.");
    updateFullscreenButton();
  }
  function leaveExpandedMode() {
    section.classList?.remove?.("is-expanded");
    document.body?.classList?.remove?.("game-immersive-open");
    updateFullscreenButton();
  }
  async function toggleFullscreen() {
    if (document.fullscreenElement === section) {
      try { await document.exitFullscreen?.(); }
      catch { setStatus("O navegador não permitiu sair da tela cheia."); }
      updateFullscreenButton();
      return;
    }
    if (section.classList?.contains?.("is-expanded")) {
      leaveExpandedMode();
      return;
    }
    if (typeof section.requestFullscreen === "function") {
      try {
        await section.requestFullscreen({ navigationUI: "hide" });
        updateFullscreenButton();
        return;
      } catch { /* Safari and restricted contexts use the local immersive fallback. */ }
    }
    enterExpandedMode();
  }
  function pollGamepadInput() {
    let pressed = false;
    try { pressed = isGamepadJumpPressed(globalThis.navigator?.getGamepads?.()); }
    catch { pressed = false; }
    if (isNewGamepadJumpPress(pressed, gamepadJumpWasPressed)) jump();
    gamepadJumpWasPressed = pressed;
  }
  function updateControls() {
    scoreElement.textContent = String(Math.floor(state.score)); bestElement.textContent = String(best);
    pauseButton.disabled = !state.running; pauseButton.textContent = state.paused ? "Continuar" : "Pausar";
    saveButton.disabled = !state.running || state.gameOver; resumeButton.disabled = !savedAvailable || state.running;
    startButton.textContent = state.gameOver ? "Jogar de novo" : state.running ? "Reiniciar" : "Jogar";
  }
  function drawOverlay(title, subtitle) {
    context.fillStyle = "#07101dcc"; context.fillRect(0, 0, width, height); context.fillStyle = "white"; context.textAlign = "center";
    context.font = "bold 32px sans-serif"; context.fillText(title, width / 2, height / 2);
    context.font = "17px sans-serif"; context.fillText(subtitle, width / 2, height / 2 + 31);
  }
  function draw() {
    const gradient = context.createLinearGradient(0, 0, 0, height); gradient.addColorStop(0, "#172a49"); gradient.addColorStop(1, "#34415a");
    context.fillStyle = gradient; context.fillRect(0, 0, width, height); context.fillStyle = "#101827"; context.fillRect(0, floor, width, height - floor);
    context.fillStyle = "#7ca8ff"; context.fillRect(0, floor, width, 3); context.strokeStyle = "#596b8a";
    for (let x = -(state.frame * state.speed) % 90; x < width; x += 90) { context.beginPath(); context.moveTo(x, 330); context.lineTo(x + 42, 330); context.stroke(); }
    const player = state.player; context.fillStyle = "#d7e6ff"; context.fillRect(player.x + 8, player.y + 15, 20, 30);
    context.fillStyle = "#9ec8ff"; context.beginPath(); context.arc(player.x + 18, player.y + 8, 9, 0, Math.PI * 2); context.fill();
    context.fillStyle = "#8caeff"; context.fillRect(player.x - 4, floor - 4, 46, 5);
    for (const obstacle of state.obstacles) { context.fillStyle = "#ff9b71"; context.fillRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h); }
    if (!state.running && !state.gameOver) drawOverlay("STREET SESSION", "Toque em Jogar para começar");
    if (state.paused) drawOverlay("PAUSADO", "Toque em Continuar para voltar");
    if (state.gameOver) drawOverlay("FIM DE SESSÃO", `Pontuação ${Math.floor(state.score)} · Jogar de novo`);
    updateControls();
  }
  function persistBest() { if (state.score <= best) return; best = Math.floor(state.score); try { localStorage.setItem(STREET_SESSION_BEST_KEY, String(best)); } catch { /* storage may be disabled */ } }
  function endSession() {
    cancelAnimationFrame(raf);
    persistBest();
    savedAvailable = Boolean(readSave());
    state = { ...state, running: false, paused: false, gameOver: true, best };
    setStatus(savedAvailable
      ? "Sessão encerrada. O recorde fica salvo e seu último checkpoint continua disponível."
      : "Sessão encerrada. O recorde fica salvo neste aparelho.");
    draw();
  }
  function tick(now) {
    if (!state.running || state.paused) return;
    pollGamepadInput();
    const delta = Math.min(2, (now - last) / 16.67 || 1); last = now; state = stepGame(state, delta, Math.random, { floor, width });
    if (state.gameOver) { endSession(); return; } draw(); raf = requestAnimationFrame(tick);
  }
  function beginSession() {
    cancelAnimationFrame(raf); try { localStorage.removeItem(STREET_SESSION_SAVE_KEY); } catch { /* storage may be disabled */ }
    savedAvailable = false; gamepadJumpWasPressed = false;
    state = { ...createGameState({ best, floor }), running: true }; last = performance.now();
    setStatus("Sessão em andamento. Use Salvar sessão para continuar depois."); draw(); raf = requestAnimationFrame(tick);
  }
  function togglePause() {
    if (!state.running) return; state = { ...state, paused: !state.paused };
    if (state.paused) { cancelAnimationFrame(raf); setStatus("Jogo pausado. Você pode salvar a sessão neste aparelho."); draw(); }
    else { last = performance.now(); setStatus("Sessão retomada."); draw(); raf = requestAnimationFrame(tick); }
  }
  function saveSession() {
    if (!state.running || state.gameOver) return;
    try { localStorage.setItem(STREET_SESSION_SAVE_KEY, serializeGameSave(state)); savedAvailable = true; setStatus("Sessão salva neste aparelho. Toque em Continuar para restaurá-la depois."); updateControls(); }
    catch { setStatus("Não foi possível salvar. Verifique o espaço disponível no navegador."); }
  }
  function resumeSession() {
    const saved = readSave();
    if (!saved) { setStatus("Nenhuma sessão válida foi encontrada neste aparelho."); savedAvailable = false; updateControls(); return; }
    best = Math.max(best, saved.best);
    try { localStorage.setItem(STREET_SESSION_BEST_KEY, String(best)); } catch { /* storage may be disabled */ }
    state = { ...saved, running: true, paused: false, best };
    savedAvailable = true;
    last = performance.now(); setStatus("Sessão restaurada. O checkpoint original continua protegido até você salvar outro ou iniciar uma nova sessão."); draw(); raf = requestAnimationFrame(tick);
  }
  function jump() { const next = jumpPlayer(state); if (next !== state) { state = next; draw(); } }
  startButton.addEventListener("click", beginSession); pauseButton.addEventListener("click", togglePause);
  saveButton.addEventListener("click", saveSession); resumeButton.addEventListener("click", resumeSession);
  jumpButton.addEventListener("pointerdown", event => { event.preventDefault(); jump(); });
  canvas.addEventListener("pointerdown", event => { event.preventDefault(); jump(); });
  fullscreenButton.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", updateFullscreenButton);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && section.classList?.contains?.("is-expanded")) {
      event.preventDefault();
      leaveExpandedMode();
    }
  });
  globalThis.addEventListener?.("gamepadconnected", () => setStatus("Controle conectado. Botão A ou direcional ↑ para pular."));
  globalThis.addEventListener?.("gamepaddisconnected", () => {
    gamepadJumpWasPressed = false;
    setStatus("Controle desconectado. Use teclado ou toque.");
  });
  document.addEventListener("keydown", event => {
    const target = document.activeElement;
    const interactive = target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName));
    if (!interactive && (event.code === "Space" || event.code === "ArrowUp")) {
      event.preventDefault();
      jump();
    }
  });
  const saved = readSave(); savedAvailable = Boolean(saved);
  if (saved && saved.best > best) {
    best = saved.best;
    try { localStorage.setItem(STREET_SESSION_BEST_KEY, String(best)); } catch { /* storage may be disabled */ }
  }
  setStatus(saved ? "Há uma sessão salva neste aparelho. Toque em Continuar." : "Recorde e sessão são salvos somente neste aparelho; não há sincronização na nuvem.");
  updateFullscreenButton();
  draw();
});
