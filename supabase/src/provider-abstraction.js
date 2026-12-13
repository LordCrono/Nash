/**
 * NASH — Camada de abstração de dados (sem dependência exclusiva)
 *
 * O Nash fala com esta interface; cada provedor cumpre um papel:
 *   - supabase      Postgres + Auth + Storage (bibliotecas, memória-espelho)
 *   - neon          Postgres/Auth já existente na linhagem do Worker
 *   - sqlite        Durable Object (storage sqlite) — fonte operacional atual
 *   - cloudflare    Worker/DO/R2 (R2 só com decisão financeira do dono)
 *   - memory        provedor em memória para testes, sem I/O
 *
 * Contrato mínimo (todas as operações são async):
 *   insert(table, row)            -> row inserida
 *   select(table, { eq })         -> array de linhas
 *   update(table, id, patch)      -> linha atualizada
 *   remove(table, id)             -> boolean
 *   heartbeat()                   -> { ok, at } atividade real de banco
 *
 * Fonte única de verdade por entidade: ver docs/ARQUITETURA.md.
 * Nenhum provedor substitui outro sem prova de compatibilidade.
 */

import { loadSupabaseConfig, SupabaseConfigError } from "./config.js";

export const DATA_PROVIDER_CONTRACT = "nash-data-provider";
export const DATA_PROVIDER_METHODS = Object.freeze([
  "insert",
  "select",
  "update",
  "remove",
  "heartbeat",
]);

export function assertDataProvider(provider) {
  for (const method of DATA_PROVIDER_METHODS) {
    if (!provider || typeof provider[method] !== "function") {
      throw new TypeError(
        `Data Provider inválido: método ${method} ausente (${DATA_PROVIDER_CONTRACT}).`,
      );
    }
  }
  return true;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/** Provedor em memória: testes e desenvolvimento sem conta/I/O. */
export function createMemoryDataProvider() {
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  let seq = 0;

  const provider = {
    contract: DATA_PROVIDER_CONTRACT,
    kind: "memory",
    async insert(name, row) {
      const stored = { id: row.id ?? `mem-${++seq}`, ...clone(row) };
      table(name).set(stored.id, stored);
      return clone(stored);
    },
    async select(name, { eq = {} } = {}) {
      return [...table(name).values()]
        .filter((row) => Object.entries(eq).every(([k, v]) => row[k] === v))
        .map(clone);
    },
    async update(name, id, patch) {
      const existing = table(name).get(id);
      if (!existing) return null;
      const updated = { ...existing, ...clone(patch), id };
      table(name).set(id, updated);
      return clone(updated);
    },
    async remove(name, id) {
      return table(name).delete(id);
    },
    async heartbeat() {
      return { ok: true, at: new Date().toISOString() };
    },
  };
  assertDataProvider(provider);
  return provider;
}

/**
 * Cliente Supabase encapsulado (PostgREST via fetch, sem SDK obrigatório).
 * Fail-closed: sem configuração válida, a criação lança SupabaseConfigError
 * e nenhuma chamada de rede é feita.
 *
 * @param {object} env - variáveis de ambiente (ver config.js)
 * @param {{ serverSide?: boolean, fetchImpl?: Function, accessToken?: string }} options
 *   accessToken: JWT do usuário logado (Supabase Auth). Sem ele, as chamadas
 *   vão como anon e a RLS nega tudo nas tabelas privadas — por desenho.
 */
export function createSupabaseDataProvider(env = {}, options = {}) {
  const config = loadSupabaseConfig(env, { serverSide: options.serverSide === true });
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new SupabaseConfigError("fetch indisponível neste runtime.");
  }

  const headers = (extra = {}) => ({
    apikey: config.publishableKey,
    authorization: `Bearer ${options.accessToken ?? config.publishableKey}`,
    "content-type": "application/json",
    ...extra,
  });

  async function request(path, init = {}) {
    const response = await fetchImpl(`${config.url}/rest/v1/${path}`, {
      ...init,
      headers: headers(init.headers),
    });
    if (!response.ok) {
      // Nunca logar corpo/headers: podem conter dados do usuário.
      throw new Error(`Supabase REST ${init.method ?? "GET"} ${path} -> HTTP ${response.status}`);
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  const provider = {
    contract: DATA_PROVIDER_CONTRACT,
    kind: "supabase",
    async insert(name, row) {
      const rows = await request(name, {
        method: "POST",
        headers: { prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      return Array.isArray(rows) ? rows[0] : rows;
    },
    async select(name, { eq = {} } = {}) {
      const params = new URLSearchParams({ select: "*" });
      for (const [key, value] of Object.entries(eq)) params.set(key, `eq.${value}`);
      return request(`${name}?${params.toString()}`);
    },
    async update(name, id, patch) {
      const rows = await request(`${name}?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { prefer: "return=representation" },
        body: JSON.stringify(patch),
      });
      return Array.isArray(rows) ? (rows[0] ?? null) : rows;
    },
    async remove(name, id) {
      await request(`${name}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
      return true;
    },
    async heartbeat() {
      // Atividade real e barata de banco (anti-pausa): leitura mínima.
      await request("heartbeat?select=id&limit=1");
      return { ok: true, at: new Date().toISOString() };
    },
  };
  assertDataProvider(provider);
  return provider;
}

/**
 * Fábrica por papel. Provedores ainda não implementados falham fechado com
 * o motivo registrado — nunca fingem funcionar.
 */
export function createDataProvider(kind, env = {}, options = {}) {
  switch (kind) {
    case "memory":
      return createMemoryDataProvider();
    case "supabase":
      return createSupabaseDataProvider(env, options);
    case "neon":
    case "sqlite":
    case "cloudflare":
      throw new SupabaseConfigError(
        `Provedor ${kind} já existe na arquitetura atual e continua operando ` +
          "pelo caminho dele; o adaptador nesta camada entra só com prova de " +
          "compatibilidade (ver docs/AUDITORIA.md).",
      );
    default:
      throw new TypeError(`Provedor de dados desconhecido: ${kind}`);
  }
}
