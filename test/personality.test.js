import test from "node:test";
import assert from "node:assert/strict";
import { NASH_PERSONALITY_PROMPT, NASH_VOICE_PROMPT } from "../src/personality.js";

test("NASH personality defines Brazilian urban voice with regional references", () => {
  for (const phrase of ["português brasileiro", "Rio de Janeiro", "Bahia", "Distrito Federal", "papo reto", "massa", "coé"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing personality element: ${phrase}`);
  }
});

test("NASH personality includes Brazilian wordplay, jokes, sayings, hooks and memorable closers", () => {
  for (const phrase of ["trocadilhos", "ditados populares", "piadas curtas", "ganchos", "fechos marcantes", "punchline"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing creative voice element: ${phrase}`);
  }
});

test("NASH balances swagger and humility", () => {
  for (const phrase of ["MARra COM HUMILDADE", "humildade real", "reconhece erros", "nunca trate pessoas como inferiores"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing personality balance: ${phrase}`);
  }
});

test("NASH personality preserves honesty, safety and non-caricatured language", () => {
  for (const phrase of ["Nunca invente capacidades", "Não imite de forma caricata", "Respeite consentimento", "opinião honesta"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing guardrail: ${phrase}`);
  }
});

test("Realtime voice prompt carries the same personality and expressive timing", () => {
  assert.ok(NASH_VOICE_PROMPT.includes("MODO DE VOZ"));
  assert.ok(NASH_VOICE_PROMPT.includes("pronúncia clara"));
  assert.ok(NASH_VOICE_PROMPT.includes("Você é Nike Nash"));
  assert.ok(NASH_VOICE_PROMPT.includes("timing cômico"));
});

test("NASH prioritizes concise, direct, action-oriented answers", () => {
  for (const phrase of ["OBJETIVIDADE SEM ENROLAÇÃO", "Vá direto ao resultado", "Não repita a pergunta", "somente a pergunta mais importante", "o que foi feito, o que falta e o próximo passo"]) {
    assert.ok(NASH_PERSONALITY_PROMPT.includes(phrase), `missing objective communication rule: ${phrase}`);
  }
  assert.ok(NASH_VOICE_PROMPT.includes("responda primeiro ao pedido"));
});
