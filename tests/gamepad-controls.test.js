import test from "node:test";
import assert from "node:assert/strict";
import { isGamepadJumpPressed, isNewGamepadJumpPress } from "../public/gamepad-controls.js";

const pad = (pressedButtons = [], connected = true) => ({
  connected,
  buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: pressedButtons.includes(index) })),
});

test("maps the primary face button and D-pad up to jump", () => {
  assert.equal(isGamepadJumpPressed([pad([0])]), true);
  assert.equal(isGamepadJumpPressed([pad([12])]), true);
});

test("ignores disconnected controllers and unrelated buttons", () => {
  assert.equal(isGamepadJumpPressed([pad([0], false)]), false);
  assert.equal(isGamepadJumpPressed([pad([1, 2, 3])]), false);
  assert.equal(isGamepadJumpPressed([null, pad([])]), false);
});

test("triggers once per press and rearms after release", () => {
  assert.equal(isNewGamepadJumpPress(true, false), true);
  assert.equal(isNewGamepadJumpPress(true, true), false);
  assert.equal(isNewGamepadJumpPress(false, true), false);
  assert.equal(isNewGamepadJumpPress(true, false), true);
});

test("handles unavailable or malformed gamepad collections safely", () => {
  assert.equal(isGamepadJumpPressed(undefined), false);
  assert.equal(isGamepadJumpPressed(null), false);
  assert.equal(isGamepadJumpPressed({ length: 0 }), false);
});
