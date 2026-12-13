import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runHeartbeat } from '../src/heartbeat-runner.js';
import { createSupabaseBackendClient } from '../src/backend-client.js';

const URL_OK = 'https://projeto-exemplo.supabase.co';
const SECRET = 'sb_secret_TESTE_NAO_REAL_1234567890';

function memorySink() {
  const records = [];
  return {
    records,
    append(record) {
      records.push(record);
    },
  };
}

test('sem sink: erro antes de qualquer escrita (registro não vive só em memória)', async () => {
  let heartbeatCalls = 0;
  const backend = {
    async heartbeat() {
      heartbeatCalls += 1;
      return { id: 'hb-1', created_at: '2026-12-13T12:00:00Z' };
    },
  };
  await assert.rejects(() => runHeartbeat({ backend }), /sink persistente/);
  await assert.rejects(() => runHeartbeat({ backend, sink: {} }), /sink persistente/);
  assert.equal(heartbeatCalls, 0);
});

test('sem backend válido: erro', async () => {
  await assert.rejects(() => runHeartbeat({ sink: memorySink() }), /backend/);
});

test('sucesso: registra no sink e retorna { ok, at, id }', async () => {
  const sink = memorySink();
  const backend = {
    async heartbeat(source) {
      assert.equal(source, 'nash');
      return { id: 'hb-1', source, created_at: '2026-12-13T12:00:00Z' };
    },
  };
  const result = await runHeartbeat({ backend, sink });
  assert.deepEqual(result, { ok: true, at: '2026-12-13T12:00:00Z', id: 'hb-1' });
  assert.deepEqual(sink.records, [
    { ok: true, at: '2026-12-13T12:00:00Z', id: 'hb-1', source: 'nash' },
  ]);
});

test('falha de rede: não lança, registra a falha no sink e retorna ok:false', async () => {
  const sink = memorySink();
  const backend = {
    async heartbeat() {
      throw new Error('Supabase backend erro de rede: POST heartbeat');
    },
  };
  const result = await runHeartbeat({ backend, sink, source: 'actions' });
  assert.equal(result.ok, false);
  assert.match(result.error, /erro de rede/);
  assert.equal(sink.records.length, 1);
  assert.equal(sink.records[0].ok, false);
  assert.equal(sink.records[0].source, 'actions');
  assert.match(sink.records[0].error, /erro de rede/);
  assert.equal(typeof sink.records[0].at, 'string');
});

test('integração com backend real (fetch simulado): INSERT + registro no sink', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 201,
      text: async () =>
        JSON.stringify([
          { id: 'hb-9', source: 'worker-cron', created_at: '2026-12-13T18:00:00Z' },
        ]),
    };
  };
  const backend = createSupabaseBackendClient(
    { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: SECRET },
    { fetchImpl },
  );
  const sink = memorySink();
  const result = await runHeartbeat({ backend, sink, source: 'worker-cron' });
  assert.deepEqual(result, { ok: true, at: '2026-12-13T18:00:00Z', id: 'hb-9' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(sink.records.length, 1);
  assert.equal(sink.records[0].ok, true);
});

test('falha do sink propaga (não finge que registrou)', async () => {
  const backend = {
    async heartbeat() {
      return { id: 'hb-1', created_at: '2026-12-13T12:00:00Z' };
    },
  };
  const sink = {
    append() {
      throw new Error('disco cheio');
    },
  };
  await assert.rejects(() => runHeartbeat({ backend, sink }), /disco cheio/);
});
