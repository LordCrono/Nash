// Cliente backend server-side do Supabase (REST/PostgREST).
//
// Regras de segurança (fail-closed):
// - Exige SUPABASE_URL (https) e SUPABASE_SECRET_KEY; sem qualquer um,
//   lança erro antes de qualquer chamada de rede.
// - Recusa chave com prefixo sb_publishable_ no lugar da secret
//   (chave errada no lugar errado).
// - A secret key vive só nos headers apikey/Authorization das chamadas.
//   Nunca é retornada, nunca entra em mensagem de erro ou log: erros
//   carregam apenas método, tabela e status HTTP.
// - Allowlist fechada de tabelas e validação estrita de identificadores
//   de coluna/filtro antes de qualquer rede.
//
// Este módulo é SOMENTE para backend (Worker server-side / Actions).
// Nunca importar em código que roda no cliente (PWA/browser).

export const ALLOWED_TABLES = Object.freeze([
  'conversations',
  'messages',
  'memories',
  'preferences',
  'projects',
  'decisions',
  'missions',
  'checkpoints',
  'agent_runs',
  'library_items',
  'media_assets',
  'heartbeat',
  'usage_snapshots',
]);

const TABLE_SET = new Set(ALLOWED_TABLES);
const IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;
const SOURCE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FILTER_OPERATORS = new Set([
  'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is', 'in', 'like', 'ilike',
]);

function assertTable(table) {
  if (typeof table !== 'string' || !TABLE_SET.has(table)) {
    throw new Error(`Tabela fora da allowlist: ${String(table)}`);
  }
  return table;
}

function assertIdentifier(name, kind = 'coluna') {
  if (typeof name !== 'string' || !IDENTIFIER_RE.test(name)) {
    throw new Error(`Identificador de ${kind} inválido: ${String(name)}`);
  }
  return name;
}

function validateRow(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw new Error('Linha deve ser um objeto simples.');
  }
  const keys = Object.keys(row);
  if (keys.length === 0) {
    throw new Error('Linha vazia não é permitida.');
  }
  for (const key of keys) assertIdentifier(key);
  return row;
}

function validateColumns(columns) {
  if (columns === undefined || columns === '*') return '*';
  const list = Array.isArray(columns)
    ? columns
    : String(columns).split(',').map((c) => c.trim()).filter(Boolean);
  if (list.length === 0) throw new Error('Lista de colunas vazia.');
  for (const col of list) {
    if (col !== '*') assertIdentifier(col);
  }
  return list.join(',');
}

function buildFilterParams(filters) {
  const params = new URLSearchParams();
  if (filters === undefined || filters === null) return params;
  if (typeof filters !== 'object' || Array.isArray(filters)) {
    throw new Error('Filtros devem ser um objeto simples.');
  }
  for (const [column, raw] of Object.entries(filters)) {
    assertIdentifier(column, 'filtro');
    let operator = 'eq';
    let value = raw;
    if (
      raw !== null &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      ('op' in raw || 'operator' in raw)
    ) {
      operator = raw.op ?? raw.operator;
      value = raw.value;
      if (!FILTER_OPERATORS.has(operator)) {
        throw new Error(`Operador de filtro não permitido: ${String(operator)}`);
      }
    }
    if (operator === 'in') {
      if (!Array.isArray(value) || value.length === 0) {
        throw new Error('Filtro "in" exige lista não vazia.');
      }
      params.set(column, `in.(${value.map((v) => String(v)).join(',')})`);
    } else if (value === null) {
      params.set(column, 'is.null');
    } else if (['string', 'number', 'boolean'].includes(typeof value)) {
      params.set(column, `${operator}.${String(value)}`);
    } else {
      throw new Error(`Valor de filtro inválido para a coluna ${column}.`);
    }
  }
  return params;
}

function requireFilters(filters, operation) {
  const params = buildFilterParams(filters);
  if ([...params.keys()].length === 0) {
    throw new Error(
      `${operation} exige ao menos um filtro (proteção contra operação em massa).`,
    );
  }
  return params;
}

export function createSupabaseBackendClient(env, { fetchImpl, timeoutMs = 8000 } = {}) {
  const source = env ?? {};
  const rawUrl = typeof source.SUPABASE_URL === 'string' ? source.SUPABASE_URL.trim() : '';
  const secretKey =
    typeof source.SUPABASE_SECRET_KEY === 'string' ? source.SUPABASE_SECRET_KEY.trim() : '';

  if (!rawUrl) {
    throw new Error('SUPABASE_URL ausente: cliente backend não inicializado (fail-closed).');
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('SUPABASE_URL inválida: cliente backend não inicializado (fail-closed).');
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new Error('SUPABASE_URL deve usar https: cliente backend não inicializado (fail-closed).');
  }
  if (!secretKey) {
    throw new Error(
      'SUPABASE_SECRET_KEY ausente: cliente backend não inicializado (fail-closed).',
    );
  }
  if (secretKey.startsWith('sb_publishable_')) {
    throw new Error(
      'SUPABASE_SECRET_KEY contém uma publishable key (sb_publishable_): ' +
        'chave errada no lugar errado, cliente não inicializado (fail-closed).',
    );
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('timeoutMs deve ser um número positivo.');
  }

  const baseUrl = rawUrl.replace(/\/+$/, '');
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    throw new Error('Nenhuma implementação de fetch disponível.');
  }

  async function request(method, table, { params, body, prefer } = {}) {
    const query = params && [...params.keys()].length > 0 ? `?${params.toString()}` : '';
    const url = `${baseUrl}/rest/v1/${table}${query}`;
    const headers = {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await doFetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      // Nunca propagar a mensagem original: pode carregar headers/corpo.
      const timedOut = controller.signal.aborted;
      throw new Error(
        timedOut
          ? `Supabase backend timeout: ${method} ${table} após ${timeoutMs}ms`
          : `Supabase backend erro de rede: ${method} ${table}`,
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response || typeof response.status !== 'number') {
      throw new Error(`Supabase backend resposta inválida: ${method} ${table}`);
    }
    if (!response.ok) {
      // Só método, tabela e status — nunca corpo, headers ou chave.
      throw new Error(
        `Supabase backend request failed: ${method} ${table} status ${response.status}`,
      );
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

  const client = {
    async insert(table, row) {
      assertTable(table);
      const rows = Array.isArray(row) ? row : [row];
      if (rows.length === 0) throw new Error('insert exige ao menos uma linha.');
      rows.forEach(validateRow);
      return request('POST', table, {
        body: Array.isArray(row) ? rows : rows[0],
        prefer: 'return=representation',
      });
    },

    async select(table, { columns, filters, limit, order } = {}) {
      assertTable(table);
      const params = buildFilterParams(filters);
      params.set('select', validateColumns(columns));
      if (limit !== undefined) {
        if (!Number.isInteger(limit) || limit <= 0 || limit > 1000) {
          throw new Error('limit deve ser inteiro entre 1 e 1000.');
        }
        params.set('limit', String(limit));
      }
      if (order !== undefined) {
        const [column, direction = 'asc'] = String(order).split('.');
        assertIdentifier(column, 'ordenação');
        if (direction !== 'asc' && direction !== 'desc') {
          throw new Error(`Direção de ordenação inválida: ${direction}`);
        }
        params.set('order', `${column}.${direction}`);
      }
      return request('GET', table, { params });
    },

    async update(table, patch, filters) {
      assertTable(table);
      validateRow(patch);
      const params = requireFilters(filters, 'update');
      return request('PATCH', table, {
        params,
        body: patch,
        prefer: 'return=representation',
      });
    },

    async remove(table, filters) {
      assertTable(table);
      const params = requireFilters(filters, 'remove');
      return request('DELETE', table, {
        params,
        prefer: 'return=representation',
      });
    },

    async upsert(table, row, { onConflict } = {}) {
      assertTable(table);
      const rows = Array.isArray(row) ? row : [row];
      if (rows.length === 0) throw new Error('upsert exige ao menos uma linha.');
      rows.forEach(validateRow);
      if (onConflict === undefined || onConflict === null || onConflict === '') {
        throw new Error('upsert exige onConflict (colunas do índice único).');
      }
      const conflictColumns = (
        Array.isArray(onConflict) ? onConflict : String(onConflict).split(',')
      )
        .map((c) => String(c).trim())
        .filter(Boolean);
      if (conflictColumns.length === 0) {
        throw new Error('upsert exige onConflict (colunas do índice único).');
      }
      for (const col of conflictColumns) assertIdentifier(col, 'onConflict');
      const params = new URLSearchParams();
      params.set('on_conflict', conflictColumns.join(','));
      return request('POST', table, {
        params,
        body: Array.isArray(row) ? rows : rows[0],
        prefer: 'resolution=merge-duplicates,return=representation',
      });
    },

    // Escrita real e verificável: INSERT na tabela heartbeat e retorno da
    // linha inserida (id, created_at). Não é SELECT disfarçado.
    async heartbeat(sourceName = 'nash') {
      if (typeof sourceName !== 'string' || !SOURCE_RE.test(sourceName)) {
        throw new Error('source do heartbeat inválido.');
      }
      const inserted = await client.insert('heartbeat', { source: sourceName });
      const row = Array.isArray(inserted) ? inserted[0] : inserted;
      if (!row || typeof row !== 'object') {
        throw new Error('Heartbeat: INSERT não retornou a linha inserida.');
      }
      return row;
    },

    async lastHeartbeat() {
      const rows = await client.select('heartbeat', {
        columns: ['id', 'source', 'created_at'],
        order: 'created_at.desc',
        limit: 1,
      });
      if (Array.isArray(rows)) return rows[0] ?? null;
      return rows ?? null;
    },
  };

  // Objeto congelado só com métodos: a secret key não é propriedade,
  // não aparece em JSON.stringify nem em inspeção do objeto.
  return Object.freeze(client);
}
