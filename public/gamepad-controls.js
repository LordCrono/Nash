export const GAMEPAD_JUMP_BUTTONS = Object.freeze([0, 12]);

export function isGamepadJumpPressed(gamepads) {
  let pads;
  try {
    pads = Array.from(gamepads ?? []);
  } catch {
    return false;
  }
  return pads.some(pad => pad && pad.connected !== false &&
    GAMEPAD_JUMP_BUTTONS.some(index => Boolean(pad.buttons?.[index]?.pressed)));
}

export function isNewGamepadJumpPress(pressed, wasPressed) {
  return Boolean(pressed) && !Boolean(wasPressed);
}
