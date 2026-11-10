export const STREET_SESSION_SAVE_KEY = "nash:street-session:save:v1";
export const STREET_SESSION_BEST_KEY = "nash:street-session:best:v1";

const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function createGameState({ best = 0, floor = 292 } = {}) {
  return {
    score: 0,
    speed: 5,
    frame: 0,
    obstacles: [],
    player: { x: 115, y: floor - 58, vy: 0, jumping: false },
    running: false,
    paused: false,
    gameOver: false,
    best: Number.isFinite(Number(best)) ? Math.max(0, Math.floor(Number(best))) : 0,
  };
}

export function jumpPlayer(state) {
  if (!state?.running || state.paused || state.gameOver || state.player.jumping) return state;
  return { ...state, player: { ...state.player, vy: -13.5, jumping: true } };
}

export function hasCollision(state) {
  const p = state.player;
  return state.obstacles.some(o => p.x + 29 > o.x && p.x + 7 < o.x + o.w && p.y + 53 > o.y);
}

export function stepGame(state, delta = 1, random = Math.random, { floor = 292, width = 900 } = {}) {
  if (!state?.running || state.paused || state.gameOver) return state;
  const dt = Number.isFinite(delta) ? Math.min(2, Math.max(0, delta)) : 1;
  if (dt === 0) return state;

  const score = state.score + dt;
  const speed = Math.min(10, 5 + score / 500);
  const obstacles = state.obstacles.map(o => ({ ...o, x: o.x - speed * dt })).filter(o => o.x + o.w > 0);
  if (random() < 0.018 * dt) obstacles.push({ x: width, y: floor - 34, w: 30, h: 34 });
  const vy = state.player.vy + 0.72 * dt;
  let player = { ...state.player, vy, y: state.player.y + vy * dt };
  if (player.y >= floor - 58) player = { ...player, y: floor - 58, vy: 0, jumping: false };

  const next = { ...state, score, speed, frame: state.frame + dt, obstacles, player };
  if (!hasCollision(next)) return next;
  return { ...next, running: false, paused: false, gameOver: true, best: Math.max(state.best || 0, Math.floor(score)) };
}

export function serializeGameSave(state) {
  if (!state?.running || state.gameOver) throw new TypeError("Só é possível salvar uma sessão em andamento.");
  return JSON.stringify({ version: 1, score: state.score, speed: state.speed, frame: state.frame, player: state.player, obstacles: state.obstacles, best: state.best });
}

export function parseGameSave(raw, { best = 0 } = {}) {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 20000) return null;
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!data || data.version !== 1 || !finite(data.score, 0, 10000000) || !finite(data.speed, 5, 10) ||
      !finite(data.frame, 0, 100000000) || !data.player || typeof data.player.jumping !== "boolean" ||
      !finite(data.player.x, 0, 900) || !finite(data.player.y, 0, 600) || !finite(data.player.vy, -60, 60) ||
      !Array.isArray(data.obstacles) || data.obstacles.length > 100) return null;
  const obstacles = data.obstacles.map(o => {
    if (!o || !finite(o.x, -2000, 2000) || !finite(o.y, 0, 600) || !finite(o.w, 1, 200) || !finite(o.h, 1, 200)) return null;
    return { x: o.x, y: o.y, w: o.w, h: o.h };
  });
  if (obstacles.some(o => o === null)) return null;
  const storedBest = finite(data.best, 0, 10000000) ? Math.floor(data.best) : 0;
  return {
    score: data.score, speed: data.speed, frame: data.frame, obstacles,
    player: { x: data.player.x, y: data.player.y, vy: data.player.vy, jumping: data.player.jumping },
    running: false, paused: false, gameOver: false,
    best: Math.max(0, Math.floor(Number(best) || 0), storedBest),
  };
}


export function isGamepadJumpPressed(gamepad) {
  if (!gamepad || gamepad.connected === false || gamepad.mapping !== "standard") return false;
  const buttons = gamepad.buttons || [];
  const jumpButton = buttons[0];
  const dpadUp = buttons[12];
  const axisY = Number(gamepad.axes?.[1]);
  const buttonPressed = button => Boolean(button && (button.pressed === true || Number(button.value) >= 0.5));
  return buttonPressed(jumpButton) || buttonPressed(dpadUp) || (Number.isFinite(axisY) && axisY <= -0.65);
}
