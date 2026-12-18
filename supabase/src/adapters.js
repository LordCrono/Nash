// Adaptadores progressivos do Supabase — honestos sobre o estado.
//
// - Auth e Storage rodam no cliente: SOMENTE publishable key (+ JWT do
//   usuário no Storage). Secret key aqui é erro de configuração e é
//   recusada na construção (fail-closed).
// - Memory mirror usa o cliente backend (secret, server-side): os
//   Durable Objects seguem sendo a autoridade operacional; o Postgres
//   é apenas um espelho consultável.
// - Realtime NÃO está integrado: lança erro explícito. Nada depende dele.
//
// Estado real de cada adaptador em ADAPTER_STATUS. "implemented-untested-live"
// = implementado e coberto por teste local com fetch simulado, SEM
// validação ao vivo contra o projeto real.

export const ADAPTER_STATUS = Object.freeze({
  auth: 'implemented-untested-live',
  storage: 'implemented-untested-live',
  memory: 'implemented-untested-live',
  realtime: 'pending',
});

export const ALLOWED_BUCKETS = Object.freeze(['beats', 'fotos', 'studio']);
const BUCKET_SET = new Set(ALLOWED_BUCKETS);
export const MAX_SIGNED_URL_TTL_SECONDS = 3600;

function loadPublishableConfig(env, adapterName) {
  const source = env ?? {};
  if (
    typeof source.SUPABASE_SECRET_KEY === 'string' &&
    source.SUPABASE_SECRET_KEY.trim() !== ''
  ) {
    throw new Error(
      `${adapterName}: SUPABASE_SECRET_KEY presente no ambiente do cliente. ` +
        'Secret key nunca vai para o cliente (fail-closed).',
    );
  }
  const rawUrl = typeof source.SUPABASE_URL === 'string' ? source.SUPABASE_URL.trim() : '';
  const publishableKey =
    typeof source.SUPABASE_PUBLISHABLE_KEY === 'string'
      ? source.SUPABASE_PUBLISHABLE_KEY.trim()
      : '';
  if (!rawUrl) {
    throw new Error(`${adapterName}: SUPABASE_URL ausente (fail-closed).`);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(`${adapterName}: SUPABASE_URL inválida (fail-closed).`);
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new Error(`${adapterName}: SUPABASE_URL deve usar https (fail-closed).`);
  }
  if (!publishableKey) {
    throw new Error(`${adapterName}: SUPABASE_PUBLISHABLE_KEY ausente (fail-closed).`);
  }
  if (publishableKey.startsWith('sb_secret_')) {
    throw new Error(
      `${adapterName}: SUPABASE_PUBLISHABLE_KEY contém uma secret key (sb_secret_): ` +
        'chave errada no lugar errado (fail-closed).',
    );
  }
  return { baseUrl: rawUrl.replace(/\/+$/, ''), publishableKey };
}

function resolveFetch(fetchImpl, adapterName) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    throw new Error(`${adapterName}: nenhuma implementação de fetch disponível.`);
  }
  return doFetch;
}

// Requisição genérica com timeout. Erros carregam só operação e status:
// nunca senha, token, headers ou corpo da resposta.
async function adapterRequest({
  doFetch,
  timeoutMs,
  adapterName,
  operation,
  url,
  method,
  headers,
  body,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await doFetch(url, { method, headers, body, signal: controller.signal });
  } catch {
    throw new Error(
      controller.signal.aborted
        ? `${adapterName} timeout: ${operation} após ${timeoutMs}ms`
        : `${adapterName} erro de rede: ${operation}`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response || typeof response.status !== 'number') {
    throw new Error(`${adapterName} resposta inválida: ${operation}`);
  }
  if (!response.ok) {
    throw new Error(`${adapterName} request failed: ${operation} status ${response.status}`);
  }
  if (response.status === 204) return null;
  if (typeof response.text === 'function') {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (typeof response.json === 'function') {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  return null;
}

function requireNonEmptyString(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${name} é obrigatório.`);
  }
  return value;
}

// ---------------------------------------------------------------- Auth ---

export function createAuthAdapter(env, { fetchImpl, timeoutMs = 8000 } = {}) {
  const { baseUrl, publishableKey } = loadPublishableConfig(env, 'Auth adapter');
  const doFetch = resolveFetch(fetchImpl, 'Auth adapter');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Auth adapter: timeoutMs deve ser um número positivo.');
  }

  function call(operation, path, { method = 'POST', accessToken, body } = {}) {
    const headers = {
      apikey: publishableKey,
      Accept: 'application/json',
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return adapterRequest({
      doFetch,
      timeoutMs,
      adapterName: 'Auth adapter',
      operation,
      url: `${baseUrl}${path}`,
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  return Object.freeze({
    async signInWithPassword(email, password) {
      requireNonEmptyString(email, 'email');
      requireNonEmptyString(password, 'password');
      return call('signInWithPassword', '/auth/v1/token?grant_type=password', {
        body: { email, password },
      });
    },

    async getUser(accessToken) {
      requireNonEmptyString(accessToken, 'accessToken');
      return call('getUser', '/auth/v1/user', { method: 'GET', accessToken });
    },

    async refreshSession(refreshToken) {
      requireNonEmptyString(refreshToken, 'refreshToken');
      return call('refreshSession', '/auth/v1/token?grant_type=refresh_token', {
        body: { refresh_token: refreshToken },
      });
    },

    async signOut(accessToken) {
      requireNonEmptyString(accessToken, 'accessToken');
      await call('signOut', '/auth/v1/logout', { accessToken });
      return true;
    },
  });
}

// ------------------------------------------------------------- Storage ---

export function createStorageAdapter(
  env,
  { fetchImpl, accessToken, ownerId, timeoutMs = 8000 } = {},
) {
  const { baseUrl, publishableKey } = loadPublishableConfig(env, 'Storage adapter');
  const doFetch = resolveFetch(fetchImpl, 'Storage adapter');
  requireNonEmptyString(accessToken, 'accessToken');
  requireNonEmptyString(ownerId, 'ownerId');
  if (!/^[A-Za-z0-9_-]+$/.test(ownerId)) {
    throw new Error('Storage adapter: ownerId inválido.');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Storage adapter: timeoutMs deve ser um número positivo.');
  }

  function assertBucket(bucket) {
    if (typeof bucket !== 'string' || !BUCKET_SET.has(bucket)) {
      throw new Error(`Storage adapter: bucket fora da allowlist: ${String(bucket)}`);
    }
    return bucket;
  }

  // Path obrigatoriamente dentro da pasta do dono: `${ownerId}/...`,
  // sem "..", sem barra inicial, sem segmento vazio. Validado ANTES da rede.
  function assertPath(path) {
    requireNonEmptyString(path, 'path');
    if (
      path.startsWith('/') ||
      path.includes('\\') ||
      path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
    ) {
      throw new Error('Storage adapter: path inválido.');
    }
    if (!path.startsWith(`${ownerId}/`)) {
      throw new Error(
        'Storage adapter: path fora da pasta do dono (prefixo ownerId obrigatório).',
      );
    }
    return path;
  }

  function encodePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  function call(operation, path, { method, headers = {}, body } = {}) {
    return adapterRequest({
      doFetch,
      timeoutMs,
      adapterName: 'Storage adapter',
      operation,
      url: `${baseUrl}${path}`,
      method,
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...headers,
      },
      body,
    });
  }

  return Object.freeze({
    async upload(bucket, path, body, contentType = 'application/octet-stream') {
      assertBucket(bucket);
      assertPath(path);
      if (body === undefined || body === null) {
        throw new Error('Storage adapter: body do upload é obrigatório.');
      }
      return call('upload', `/storage/v1/object/${bucket}/${encodePath(path)}`, {
        method: 'POST',
        headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
        body,
      });
    },

    async createSignedUrl(bucket, path, ttlSeconds) {
      assertBucket(bucket);
      assertPath(path);
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
        throw new Error('Storage adapter: ttlSeconds deve ser positivo.');
      }
      // Teto rígido: URL assinada nunca vive mais que 3600s.
      const expiresIn = Math.min(Math.floor(ttlSeconds), MAX_SIGNED_URL_TTL_SECONDS);
      const result = await call(
        'createSignedUrl',
        `/storage/v1/object/sign/${bucket}/${encodePath(path)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiresIn }),
        },
      );
      const signed = result?.signedURL ?? result?.signedUrl ?? null;
      if (typeof signed === 'string' && signed.startsWith('/')) {
        return { ...result, signedURL: `${baseUrl}/storage/v1${signed}` };
      }
      return result;
    },

    async remove(bucket, path) {
      assertBucket(bucket);
      assertPath(path);
      return call('remove', `/storage/v1/object/${bucket}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] }),
      });
    },
  });
}

// -------------------------------------------------------- Memory mirror ---

// Espelho de memória: Durable Objects seguem a AUTORIDADE operacional;
// isto grava uma cópia consultável no Postgres (tabela memories) via
// cliente backend server-side. Leitura daqui é conveniência/consulta,
// nunca fonte de verdade em conflito com o DO.
export function createMemoryMirror(backendClient) {
  if (
    !backendClient ||
    typeof backendClient.upsert !== 'function' ||
    typeof backendClient.select !== 'function'
  ) {
    throw new Error('Memory mirror exige um cliente backend com upsert/select.');
  }

  function validateKeyParts({ ownerId, namespace, key } = {}) {
    requireNonEmptyString(ownerId, 'ownerId');
    requireNonEmptyString(namespace, 'namespace');
    requireNonEmptyString(key, 'key');
    return { ownerId, namespace, key };
  }

  return Object.freeze({
    async mirrorMemory({ ownerId, namespace, key, value } = {}) {
      const parts = validateKeyParts({ ownerId, namespace, key });
      if (value === undefined) {
        throw new Error('Memory mirror: value é obrigatório.');
      }
      const result = await backendClient.upsert(
        'memories',
        {
          owner_id: parts.ownerId,
          namespace: parts.namespace,
          key: parts.key,
          value,
        },
        { onConflict: 'owner_id,namespace,key' },
      );
      return Array.isArray(result) ? (result[0] ?? null) : result;
    },

    async readMemory({ ownerId, namespace, key } = {}) {
      const parts = validateKeyParts({ ownerId, namespace, key });
      const rows = await backendClient.select('memories', {
        filters: {
          owner_id: parts.ownerId,
          namespace: parts.namespace,
          key: parts.key,
        },
        limit: 1,
      });
      if (Array.isArray(rows)) return rows[0] ?? null;
      return rows ?? null;
    },
  });
}

// ------------------------------------------------------------- Realtime ---

// Não integrado de propósito: os limites de Realtime no plano Free
// (conexões/mensagens simultâneas) não foram verificados, e nada no
// Nash depende dele hoje. Lançar erro explícito é mais honesto do que
// fingir funcionar.
export function createRealtimeAdapter() {
  throw new Error(
    'Realtime adapter não integrado/pendente: limites Free de Realtime ' +
      'não verificados e nada no Nash depende dele. Não usar até validação real.',
  );
}
