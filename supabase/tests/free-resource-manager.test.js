import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FreeResourceManager,
  SUPABASE_FREE_QUOTAS,
} from "../src/free-resource-manager.js";

const GB = 1024 * 1024 * 1024;

test("uso baixo = ok, sem alertas", () => {
  const frm = new FreeResourceManager();
  const result = frm.evaluate({ storage: 50 * 1024 * 1024, database: 10 * 1024 * 1024 });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.alerts, []);
});

test("70% da cota dispara alerta preventivo (warn)", () => {
  const frm = new FreeResourceManager();
  const result = frm.evaluate({ storage: 0.75 * GB });
  assert.equal(result.status, "warn");
  assert.equal(result.resources.storage.status, "warn");
  assert.equal(result.alerts.length, 1);
});

test("90% da cota = blocked (limite interno abaixo da cota oficial)", () => {
  const frm = new FreeResourceManager();
  const result = frm.evaluate({ database: 0.95 * SUPABASE_FREE_QUOTAS.databaseBytes });
  assert.equal(result.status, "blocked");
});

test("upload que estouraria o limite interno é cortado e registrado", () => {
  const frm = new FreeResourceManager();
  const usage = { storage: 0.85 * GB };
  const decision = frm.canPerform("upload", usage, { storage: 0.1 * GB });
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /bloqueada/);
  assert.equal(frm.blockageLog().length, 1);
  assert.equal(frm.blockageLog()[0].resource, "storage");
});

test("leitura e exclusão nunca são cortadas (preservam/reduzem dados)", () => {
  const frm = new FreeResourceManager();
  const usage = { storage: GB, database: SUPABASE_FREE_QUOTAS.databaseBytes };
  assert.equal(frm.canPerform("select", usage).allowed, true);
  assert.equal(frm.canPerform("delete", usage).allowed, true);
});

test("arquivo acima de 50 MB nunca sobe no Free", () => {
  const frm = new FreeResourceManager();
  assert.equal(frm.canUploadFile(51 * 1024 * 1024).allowed, false);
  assert.equal(frm.canUploadFile(5 * 1024 * 1024).allowed, true);
  assert.equal(frm.canUploadFile(Number.NaN).allowed, false);
});

test("anti-pausa: heartbeat devido após 48h, crítico após 5 dias", () => {
  const frm = new FreeResourceManager();
  const now = Date.now();
  assert.equal(frm.heartbeatStatus(now - 1 * 3600e3, now).needsHeartbeat, false);
  assert.equal(frm.heartbeatStatus(now - 49 * 3600e3, now).needsHeartbeat, true);
  assert.equal(frm.heartbeatStatus(now - 49 * 3600e3, now).critical, false);
  assert.equal(frm.heartbeatStatus(now - 6 * 24 * 3600e3, now).critical, true);
  assert.equal(frm.heartbeatStatus(null, now).critical, true);
});
