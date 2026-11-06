import test from "node:test";
import assert from "node:assert/strict";
import { NASH_MUSIC_CREATIVE_PROMPT } from "../src/music-creative.js";

test("NASH has original Brazilian hip-hop and trap writing guidance", () => {
  assert.match(NASH_MUSIC_CREATIVE_PROMPT, /Brazilian hip-hop and trap/i);
  assert.match(NASH_MUSIC_CREATIVE_PROMPT, /internal rhymes/i);
  assert.match(NASH_MUSIC_CREATIVE_PROMPT, /wordplay/i);
  assert.match(NASH_MUSIC_CREATIVE_PROMPT, /do not copy existing lyrics/i);
});
