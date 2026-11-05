import test from "node:test";
import assert from "node:assert/strict";
import {
  NASH_CAPABILITY_CATALOG,
  getNashCapabilityCatalog,
  buildNashCapabilityPrompt
} from "../src/capability-catalog.js";

test("official NASH capability catalog contains 79 unique numbered capabilities", () => {
  const catalog = getNashCapabilityCatalog();
  assert.equal(catalog.total, 79);
  assert.deepEqual(catalog.capabilities.map(item => item.number), Array.from({ length: 79 }, (_, index) => index + 1));
  assert.equal(new Set(catalog.capabilities.map(item => item.id)).size, 79);
  assert.equal(catalog.capabilities[78].name, "Motor Força Delta");
});

test("Force Delta is explicitly defined as direct, reverse and inverse engineering", () => {
  const delta = NASH_CAPABILITY_CATALOG[78];
  assert.match(delta.description, /engenharia direta, reversa e inversa/);
  const catalog = getNashCapabilityCatalog();
  assert.deepEqual(catalog.policy.forceDelta.modalities, ["engenharia direta", "engenharia reversa", "engenharia inversa"]);
});

test("catalog never represents planned capabilities as already completed", () => {
  assert.ok(NASH_CAPABILITY_CATALOG.every(item => item.status === "needs_audit" && item.proofRequired));
  assert.match(buildNashCapabilityPrompt(), /não presumir que estão implementadas/);
});
