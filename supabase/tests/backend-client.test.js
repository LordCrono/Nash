import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSupabaseBackendClient } from '../src/backend-client.js';

const URL_OK = 'https://projeto-exemplo.supabase.co';
const SECRET = 'sb_secret_TESTE_NAO_REAL_1234567890';
const PUBLISHABLE = 'sb_publishable_TESTE_NAO_REAL_1234567890';

function mockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    return handler(url, options, calls.length);
  };
  return { fetchImpl, calls };
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (payload === undefined ? '' : JSON.stringify(payload)),
  };
}

function envOk() {
  return { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: SECRET };
}

test('fail-closed sem SUPABASE_SECRET_KEY: erro e zero chamadas de rede', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  assert.throws(
    () => createSupabaseBackendClient({ SUPABASE_URL: URL_OK }, { fetchImpl }),
    /SUPABASE_SECRET_KEY ausente/,
  );
  assert.equal(calls.length, 0);
});

test('fail-closed sem SUPABASE_URL: erro e zero chamadas de rede', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  assert.throws(
    () => createSupabaseBackendClient({ SUPABASE_SECRET_KEY: SECRET }, { fetchImpl }),
    /SUPABASE_URL ausente/,
  );
  assert.equal(calls.length, 0);
});

test('fail-closed com URL http (sem https)', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  assert.throws(
    () =>
      createSupabaseBackendClient(
        { SUPABASE_URL: 'http://projeto-exemplo.supabase.co', SUPABASE_SECRET_KEY: SECRET },
        { fetchImpl },
      ),
    /https/,
  );
  assert.equal(calls.length, 0);
});

test('recusa publishable key no lugar da secret', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  assert.throws(
    () =>
      createSupabaseBackendClient(
        { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: PUBLISHABLE },
        { fetchImpl },
      ),
    /publishable/,
  );
  assert.equal(calls.length, 0);
});

test('secret key não aparece no objeto retornado', () => {
  const { fetchImpl } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  assert.equal(JSON.stringify(client).includes(SECRET), false);
  assert.equal(Object.values(client).some((v) => v === SECRET), false);
  assert.equal(Object.isFrozen(client), true);
});

test('insert usa secret só nos headers e retorna representação', async () => {
  const { fetchImpl, calls } = mockFetch(() =>
    jsonResponse(201, [{ id: 'abc', source: 'nash' }]),
  );
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  const result = await client.insert('heartbeat', { source: 'nash' });
  assert.deepEqual(result, [{ id: 'abc', source: 'nash' }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${URL_OK}/rest/v1/heartbeat`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.apikey, SECRET);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${SECRET}`);
  assert.equal(calls[0].options.body.includes(SECRET), false);
});

test('tabela fora da allowlist: erro antes de qualquer rede', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(() => client.insert('usuarios_secretos', { a: 1 }), /allowlist/);
  await assert.rejects(() => client.select('auth.users'), /allowlist/);
  await assert.rejects(() => client.remove('pg_catalog', { id: 1 }), /allowlist/);
  assert.equal(calls.length, 0);
});

test('coluna/filtro inválido: erro antes de qualquer rede', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(
    () => client.insert('memories', { 'key;drop': 'x' }),
    /Identificador/,
  );
  await assert.rejects(
    () => client.select('memories', { filters: { 'owner_id=eq.x': 'y' } }),
    /Identificador/,
  );
  await assert.rejects(
    () => client.select('memories', { columns: ['id', 'value;drop'] }),
    /Identificador/,
  );
  await assert.rejects(
    () => client.upsert('memories', { key: 'a' }, { onConflict: 'key;drop' }),
    /Identificador/,
  );
  assert.equal(calls.length, 0);
});

test('update/remove sem filtro são recusados (sem operação em massa)', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(() => client.update('memories', { value: 1 }, {}), /filtro/);
  await assert.rejects(() => client.remove('memories'), /filtro/);
  assert.equal(calls.length, 0);
});

test('erro HTTP carrega só método/tabela/status, nunca a secret nem o corpo', async () => {
  const { fetchImpl } = mockFetch(() =>
    jsonResponse(401, { message: `chave ${SECRET} rejeitada`, hint: SECRET }),
  );
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(
    () => client.select('memories'),
    (err) => {
      assert.match(err.message, /GET memories status 401/);
      assert.equal(err.message.includes(SECRET), false);
      return true;
    },
  );
});

test('erro de rede não vaza mensagem original nem secret', async () => {
  const { fetchImpl } = mockFetch(() => {
    throw new Error(`falha com header Authorization: Bearer ${SECRET}`);
  });
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(
    () => client.select('memories'),
    (err) => {
      assert.match(err.message, /erro de rede: GET memories/);
      assert.equal(err.message.includes(SECRET), false);
      return true;
    },
  );
});

test('timeout real via AbortController vira erro tratável sem secret', async () => {
  const fetchImpl = (url, options) =>
    new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => {
        const err = new Error(`abort com ${SECRET}`);
        err.name = 'AbortError';
        reject(err);
      });
    });
  const client = createSupabaseBackendClient(envOk(), { fetchImpl, timeoutMs: 20 });
  await assert.rejects(
    () => client.select('memories'),
    (err) => {
      assert.match(err.message, /timeout: GET memories/);
      assert.equal(err.message.includes(SECRET), false);
      return true;
    },
  );
});

test('heartbeat faz INSERT (POST) e retorna a linha inserida', async () => {
  const row = { id: 'hb-1', source: 'nash', created_at: '2026-12-13T12:00:00Z' };
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(201, [row]));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  const result = await client.heartbeat();
  assert.deepEqual(result, row);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].url, `${URL_OK}/rest/v1/heartbeat`);
  assert.deepEqual(JSON.parse(calls[0].options.body), { source: 'nash' });
});

test('heartbeat com source inválido: erro antes da rede', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(201, [{}]));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await assert.rejects(() => client.heartbeat('nash; drop'), /source/);
  assert.equal(calls.length, 0);
});

test('lastHeartbeat lê a linha mais recente', async () => {
  const row = { id: 'hb-2', source: 'nash', created_at: '2026-12-13T13:00:00Z' };
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, [row]));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  assert.deepEqual(await client.lastHeartbeat(), row);
  assert.equal(calls[0].options.method, 'GET');
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/rest/v1/heartbeat');
  assert.equal(url.searchParams.get('order'), 'created_at.desc');
  assert.equal(url.searchParams.get('limit'), '1');
});

test('lastHeartbeat sem linhas retorna null', async () => {
  const { fetchImpl } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  assert.equal(await client.lastHeartbeat(), null);
});

test('upsert monta on_conflict e Prefer de merge', async () => {
  const { fetchImpl, calls } = mockFetch(() =>
    jsonResponse(201, [{ owner_id: 'dono-1', namespace: 'nash', key: 'k', value: 1 }]),
  );
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await client.upsert(
    'memories',
    { owner_id: 'dono-1', namespace: 'nash', key: 'k', value: 1 },
    { onConflict: 'owner_id,namespace,key' },
  );
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('on_conflict'), 'owner_id,namespace,key');
  assert.match(calls[0].options.headers.Prefer, /resolution=merge-duplicates/);
});

test('select monta filtros eq e colunas validadas', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  const client = createSupabaseBackendClient(envOk(), { fetchImpl });
  await client.select('memories', {
    columns: ['id', 'key'],
    filters: { owner_id: 'dono-1', namespace: 'nash' },
    limit: 5,
  });
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('select'), 'id,key');
  assert.equal(url.searchParams.get('owner_id'), 'eq.dono-1');
  assert.equal(url.searchParams.get('namespace'), 'eq.nash');
  assert.equal(url.searchParams.get('limit'), '5');
});
