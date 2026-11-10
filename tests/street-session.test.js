import test from "node:test";
import assert from "node:assert/strict";
import { createGameState, hasCollision, isGamepadJumpPressed, jumpPlayer, parseGameSave, serializeGameSave, stepGame } from "../public/street-session-engine.js";

const runningState = () => ({ ...createGameState(), running: true });

test("starts with a clean playable session", () => {
  const state = createGameState({ best: 12 });
  assert.equal(state.player.y, 234);
  assert.equal(state.best, 12);
  assert.equal(state.running, false);
  assert.equal(state.obstacles.length, 0);
});

test("jump only changes a running grounded player", () => {
  const state = runningState();
  const jumped = jumpPlayer(state);
  assert.equal(jumped.player.jumping, true);
  assert.equal(jumped.player.vy, -13.5);
  assert.equal(jumpPlayer(jumped), jumped, "a second jump in the air is ignored");
  const paused = { ...state, paused: true };
  assert.equal(jumpPlayer(paused), paused, "paused sessions ignore jump input");
  const stopped = createGameState();
  assert.equal(jumpPlayer(stopped), stopped, "stopped sessions ignore jump input");
});

test("simulation advances score, speed and obstacle positions deterministically", () => {
  const state = { ...runningState(), obstacles: [{ x: 500, y: 258, w: 30, h: 34 }] };
  const next = stepGame(state, 1, () => 1);
  assert.equal(next.score, 1);
  assert.equal(next.speed, 5.002);
  assert.equal(next.obstacles[0].x, 494.998);
  assert.equal(next.frame, 1);
});

test("paused or stopped sessions do not advance", () => {
  const state = runningState();
  const paused = { ...state, paused: true };
  const stopped = createGameState();
  assert.equal(stepGame(paused, 1), paused);
  assert.equal(stepGame(stopped, 1), stopped);
});

test("collision ends the run and updates the record", () => {
  const state = { ...runningState(), score: 24, obstacles: [{ x: 120, y: 250, w: 30, h: 34 }] };
  const next = stepGame(state, 1, () => 1);
  assert.equal(hasCollision(next), true);
  assert.equal(next.running, false);
  assert.equal(next.gameOver, true);
  assert.equal(next.best, 25);
});

test("session saves round-trip and restore in a stopped state", () => {
  const state = { ...runningState(), score: 33, frame: 33, obstacles: [{ x: 500, y: 258, w: 30, h: 34 }] };
  const restored = parseGameSave(serializeGameSave(state), { best: 40 });
  assert.equal(restored.score, 33);
  assert.equal(restored.obstacles[0].x, 500);
  assert.equal(restored.running, false);
  assert.equal(restored.best, 40);
});

test("save parser rejects malformed, oversized and unsafe snapshots", () => {
  assert.equal(parseGameSave("not-json"), null);
  assert.equal(parseGameSave("x".repeat(20001)), null);
  assert.equal(parseGameSave(JSON.stringify({ version: 1, score: -1 })), null);
  const tooMany = { version: 1, score: 1, speed: 5, frame: 1, player: { x: 1, y: 1, vy: 0, jumping: false }, obstacles: Array(101).fill({ x: 1, y: 1, w: 1, h: 1 }) };
  assert.equal(parseGameSave(JSON.stringify(tooMany)), null);
  assert.throws(() => serializeGameSave(createGameState()), /Só é possível salvar/);
});

test("standard gamepad A/Cross, D-pad up and left-stick up trigger jump input", () => {
  const makePad = () => ({
    connected: true,
    mapping: "standard",
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0],
  });
  const aButton = makePad();
  aButton.buttons[0].pressed = true;
  assert.equal(isGamepadJumpPressed(aButton), true);

  const analogA = makePad();
  analogA.buttons[0].value = 0.6;
  assert.equal(isGamepadJumpPressed(analogA), true);

  const dpad = makePad();
  dpad.buttons[12].pressed = true;
  assert.equal(isGamepadJumpPressed(dpad), true);

  const stick = makePad();
  stick.axes[1] = -0.7;
  assert.equal(isGamepadJumpPressed(stick), true);
});

test("gamepad jump ignores neutral, disconnected and non-standard mappings", () => {
  const pad = { connected: true, mapping: "standard", buttons: [], axes: [0, 0] };
  assert.equal(isGamepadJumpPressed(pad), false);
  assert.equal(isGamepadJumpPressed({ ...pad, connected: false, buttons: [{ pressed: true }] }), false);
  assert.equal(isGamepadJumpPressed({ ...pad, mapping: "unknown", buttons: [{ pressed: true }] }), false);
  assert.equal(isGamepadJumpPressed(null), false);
});
