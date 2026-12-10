import test from "node:test";
import assert from "node:assert/strict";
import { assertContract, satisfiesContract, CORE_CONTRACT_VERSION } from "../../src/core/contracts.js";

test("contracts: version is 1", () => {
  assert.equal(CORE_CONTRACT_VERSION, 1);
});

test("contracts: assertContract passes when all methods exist", () => {
  assert.equal(assertContract({ a() {}, b() {} }, ["a", "b"], "x"), true);
});

test("contracts: assertContract throws naming every missing method", () => {
  assert.throws(() => assertContract({ a() {} }, ["a", "b", "c"], "my-contract"), /my-contract: métodos ausentes: b, c/);
});

test("contracts: assertContract rejects non-objects", () => {
  assert.throws(() => assertContract(null, ["a"], "x"), /provider inválido/);
  assert.throws(() => assertContract("nope", ["a"], "x"), /provider inválido/);
});

test("contracts: satisfiesContract is the non-throwing check", () => {
  assert.equal(satisfiesContract({ a() {} }, ["a"]), true);
  assert.equal(satisfiesContract({ a() {} }, ["a", "b"]), false);
  assert.equal(satisfiesContract(null, ["a"]), false);
});
