import test from "node:test";
import assert from "node:assert/strict";
import { NASH_PERSONALITY_PROMPT, NASH_VOICE_PROMPT } from "../src/personality.js";

test("NASH personality defines Brazilian urban voice with regional references", () => {
  for (const phrase of ["português brasileiro", "Rio de Janeiro", "Bahia", "Distrito Federal", "papo reto", "massa", "coé"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing personality element: ${phrase}`);
  }
});

test("NASH personality preserves honesty, safety and non-caricatured language", () => {
  for (const phrase of ["Nunca invente capacidades", "Não imite de forma caricata", "Respeite consentimento", "opinião honesta"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing guardrail: ${phrase}`);
  }
});

test("Realtime voice prompt carries the same personality", () => {
  assert.ok(NASH_VOICE_PROMPT.includes("MODO DE VOZ"));
  assert.ok(NASH_VOICE_PROMPT.includes("pronúncia clara"));
  assert.ok(NASH_VOICE_PROMPT.includes("NASH_PERSONALITY"));
});
