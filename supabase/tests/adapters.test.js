import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ADAPTER_STATUS,
  createAuthAdapter,
  createMemoryMirror,
  createRealtimeAdapter,
  createStorageAdapter,
} from '../src/adapters.js';
import { createSupabaseBackendClient } from '../src/backend-client.js';

const URL_OK = 'https://projeto-exemplo.supabase.co';
const SECRET = 'sb_secret_TESTE_NAO_REAL_1234567890';
const PUBLISHABLE = 'sb_publishable_TESTE_NAO_REAL_1234567890';
const OWNER = 'dono-123';
const TOKEN = 'jwt-do-usuario-teste';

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

function clientEnv() {
  return { SUPABASE_URL: URL_OK, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE };
}

// ------------------------------------------------------------------ Auth

test('auth recusa secret key como publishable', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, {}));
  assert.throws(
    () =>
      createAuthAdapter(
        { SUPABASE_URL: URL_OK, SUPABASE_PUBLISHABLE_KEY: SECRET },
        { fetchImpl },
      ),
    /secret key/,
  );
  assert.equal(calls.length, 0);
});

test('auth recusa presença de SUPABASE_SECRET_KEY no env do cliente', () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, {}));
  assert.throws(
    () =>
      createAuthAdapter(
        { ...clientEnv(), SUPABASE_SECRET_KEY: SECRET },
        { fetchImpl },
      ),
    /SUPABASE_SECRET_KEY presente/,
  );
  assert.equal(calls.length, 0);
});

test('signInWithPassword monta POST /auth/v1/token?grant_type=password', async () => {
  const { fetchImpl, calls } = mockFetch(() =>
    jsonResponse(200, { access_token: TOKEN, refresh_token: 'refresh-teste' }),
  );
  const auth = createAuthAdapter(clientEnv(), { fetchImpl });
  const session = await auth.signInWithPassword('dono@exemplo.com', 'senha-teste');
  assert.equal(session.access_token, TOKEN);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${URL_OK}/auth/v1/token?grant_type=password`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.apikey, PUBLISHABLE);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    email: 'dono@exemplo.com',
    password: 'senha-teste',
  });
});

test('erro de auth não vaza senha nem token', async () => {
  const { fetchImpl } = mockFetch(() =>
    jsonResponse(400, { error_description: 'senha-teste inválida para dono@exemplo.com' }),
  );
  const auth = createAuthAdapter(clientEnv(), { fetchImpl });
  await assert.rejects(
    () => auth.signInWithPassword('dono@exemplo.com', 'senha-teste'),
    (err) => {
      assert.match(err.message, /signInWithPassword status 400/);
      assert.equal(err.message.includes('senha-teste'), false);
      return true;
    },
  );
});

test('getUser, refreshSession e signOut montam requisições corretas', async () => {
  const { fetchImpl, calls } = mockFetch((url) => {
    if (url.endsWith('/auth/v1/logout')) return jsonResponse(204);
    return jsonResponse(200, { id: OWNER });
  });
  const auth = createAuthAdapter(clientEnv(), { fetchImpl });

  await auth.getUser(TOKEN);
  assert.equal(calls[0].url, `${URL_OK}/auth/v1/user`);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].options.headers.apikey, PUBLISHABLE);

  await auth.refreshSession('refresh-teste');
  assert.equal(calls[1].url, `${URL_OK}/auth/v1/token?grant_type=refresh_token`);
  assert.deepEqual(JSON.parse(calls[1].options.body), { refresh_token: 'refresh-teste' });

  assert.equal(await auth.signOut(TOKEN), true);
  assert.equal(calls[2].url, `${URL_OK}/auth/v1/logout`);
  assert.equal(calls[2].options.headers.Authorization, `Bearer ${TOKEN}`);
});

// --------------------------------------------------------------- Storage

function storageAdapter(fetchImpl) {
  return createStorageAdapter(clientEnv(), {
    fetchImpl,
    accessToken: TOKEN,
    ownerId: OWNER,
  });
}

test('storage recusa secret no env do cliente e exige JWT + ownerId', () => {
  const { fetchImpl } = mockFetch(() => jsonResponse(200, {}));
  assert.throws(
    () =>
      createStorageAdapter(
        { ...clientEnv(), SUPABASE_SECRET_KEY: SECRET },
        { fetchImpl, accessToken: TOKEN, ownerId: OWNER },
      ),
    /SUPABASE_SECRET_KEY presente/,
  );
  assert.throws(
    () => createStorageAdapter(clientEnv(), { fetchImpl, ownerId: OWNER }),
    /accessToken/,
  );
  assert.throws(
    () => createStorageAdapter(clientEnv(), { fetchImpl, accessToken: TOKEN }),
    /ownerId/,
  );
});

test('upload usa publishable + JWT do usuário no bucket permitido', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { Key: 'beats/x' }));
  const storage = storageAdapter(fetchImpl);
  await storage.upload('beats', `${OWNER}/beat-1.wav`, new Uint8Array([1, 2]), 'audio/wav');
  assert.equal(calls[0].url, `${URL_OK}/storage/v1/object/beats/${OWNER}/beat-1.wav`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.apikey, PUBLISHABLE);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].options.headers['Content-Type'], 'audio/wav');
});

test('bucket fora da allowlist: erro antes da rede', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, {}));
  const storage = storageAdapter(fetchImpl);
  await assert.rejects(
    () => storage.upload('publico', `${OWNER}/x.wav`, new Uint8Array([1])),
    /allowlist/,
  );
  await assert.rejects(() => storage.remove('segredos', `${OWNER}/x.wav`), /allowlist/);
  assert.equal(calls.length, 0);
});

test('path sem prefixo do dono ou com "..": erro antes da rede', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, {}));
  const storage = storageAdapter(fetchImpl);
  await assert.rejects(
    () => storage.upload('beats', 'outro-dono/beat.wav', new Uint8Array([1])),
    /pasta do dono/,
  );
  await assert.rejects(
    () => storage.upload('beats', `${OWNER}/../outro/beat.wav`, new Uint8Array([1])),
    /path inválido/,
  );
  await assert.rejects(
    () => storage.createSignedUrl('fotos', '/etc/passwd', 60),
    /path inválido/,
  );
  assert.equal(calls.length, 0);
});

test('createSignedUrl aplica teto de TTL de 3600s', async () => {
  const { fetchImpl, calls } = mockFetch(() =>
    jsonResponse(200, { signedURL: '/object/sign/beats/x?token=abc' }),
  );
  const storage = storageAdapter(fetchImpl);
  const result = await storage.createSignedUrl('beats', `${OWNER}/beat.wav`, 86400);
  assert.deepEqual(JSON.parse(calls[0].options.body), { expiresIn: 3600 });
  assert.equal(
    result.signedURL,
    `${URL_OK}/storage/v1/object/sign/beats/x?token=abc`,
  );

  await storage.createSignedUrl('beats', `${OWNER}/beat.wav`, 120);
  assert.deepEqual(JSON.parse(calls[1].options.body), { expiresIn: 120 });
});

test('remove envia prefixes só do path do dono', async () => {
  const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, []));
  const storage = storageAdapter(fetchImpl);
  await storage.remove('fotos', `${OWNER}/foto.jpg`);
  assert.equal(calls[0].url, `${URL_OK}/storage/v1/object/fotos`);
  assert.equal(calls[0].options.method, 'DELETE');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    prefixes: [`${OWNER}/foto.jpg`],
  });
});

// ---------------------------------------------------------- Memory mirror

test('memory mirror faz upsert em memories com onConflict correto', async () => {
  const { fetchImpl, calls } = mockFetch(() =>
    jsonResponse(201, [
      { owner_id: OWNER, namespace: 'nash', key: 'tema', value: { cor: 'roxo' } },
    ]),
  );
  const backend = createSupabaseBackendClient(
    { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: SECRET },
    { fetchImpl },
  );
  const mirror = createMemoryMirror(backend);
  const row = await mirror.mirrorMemory({
    ownerId: OWNER,
    namespace: 'nash',
    key: 'tema',
    value: { cor: 'roxo' },
  });
  assert.equal(row.key, 'tema');
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/rest/v1/memories');
  assert.equal(url.searchParams.get('on_conflict'), 'owner_id,namespace,key');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    owner_id: OWNER,
    namespace: 'nash',
    key: 'tema',
    value: { cor: 'roxo' },
  });
});

test('memory mirror lê de volta e retorna null quando não existe', async () => {
  const { fetchImpl, calls } = mockFetch((url, options, n) =>
    n === 1
      ? jsonResponse(200, [{ owner_id: OWNER, namespace: 'nash', key: 'tema', value: 1 }])
      : jsonResponse(200, []),
  );
  const backend = createSupabaseBackendClient(
    { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: SECRET },
    { fetchImpl },
  );
  const mirror = createMemoryMirror(backend);
  const found = await mirror.readMemory({ ownerId: OWNER, namespace: 'nash', key: 'tema' });
  assert.equal(found.value, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('owner_id'), `eq.${OWNER}`);
  assert.equal(url.searchParams.get('key'), 'eq.tema');

  const missing = await mirror.readMemory({
    ownerId: OWNER,
    namespace: 'nash',
    key: 'inexistente',
  });
  assert.equal(missing, null);
});

test('memory mirror exige backend válido', () => {
  assert.throws(() => createMemoryMirror(null), /backend/);
  assert.throws(() => createMemoryMirror({}), /backend/);
});

// --------------------------------------------------------------- Realtime

test('realtime pendente lança erro explícito (nunca finge funcionar)', () => {
  assert.throws(() => createRealtimeAdapter(), /não integrado\/pendente/);
});

test('ADAPTER_STATUS é honesto e congelado', () => {
  assert.deepEqual(ADAPTER_STATUS, {
    auth: 'implemented-untested-live',
    storage: 'implemented-untested-live',
    memory: 'implemented-untested-live',
    realtime: 'pending',
  });
  assert.equal(Object.isFrozen(ADAPTER_STATUS), true);
});
