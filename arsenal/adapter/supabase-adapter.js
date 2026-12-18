// Adaptador Supabase sobre o Universal Tool Adapter.
// Reaproveita o desenho do PR #252 (backend secret-only, fail-closed):
// - publishable key: cliente, protegida por RLS;
// - secret key: SOMENTE backend, via variável de ambiente;
// - sem configuração: falha fechado, sem rede;
// - nunca expõe chave em erro/log/resposta.
import { BaseAdapter, AdapterError } from './adapter.js';

export function supabaseAdapter({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const url = env.SUPABASE_URL ?? null;
  const publishable = env.SUPABASE_PUBLISHABLE_KEY ?? null;
  const secret = env.SUPABASE_SECRET_KEY ?? null;
  const configured = Boolean(url && /^https:\/\//.test(url) && (publishable || secret));

  return new BaseAdapter({
    name: 'Supabase',
    kind: 'database',
    capabilities: ['database', 'auth', 'storage', 'postgres', 'rls'],
    permissions: ['database:read-own', 'database:write-own', 'storage:own-prefix'],
    timeoutMs,
    execute: async (operation, params) => {
      if (!configured) {
        throw new AdapterError('Supabase não configurado (SUPABASE_URL/chave ausentes)', {
          code: 'NOT_CONFIGURED', tool: 'Supabase',
        });
      }
      // Operações de backend exigem secret; cliente usa publishable + RLS.
      // heartbeat é backend (secret); select é cliente (publishable + RLS).
      // Nunca usar secret em select: bypassaria RLS.
      const key = operation === 'heartbeat' ? secret : publishable;
      if (!key) {
        throw new AdapterError(
          operation === 'heartbeat'
            ? 'operação heartbeat exige secret key no backend'
            : 'operação select exige publishable key (RLS); secret não é aceita aqui',
          { code: 'SECRET_REQUIRED', tool: 'Supabase' });
      }
      if (operation === 'heartbeat') {
        // Operação real e verificável: INSERT retornando a linha criada.
        const res = await fetchImpl(`${url}/rest/v1/heartbeat`, {
          method: 'POST',
          headers: {
            apikey: key,
            authorization: `Bearer ${key}`,
            'content-type': 'application/json',
            prefer: 'return=representation',
          },
          body: JSON.stringify({ source: params.source ?? 'nash-arsenal' }),
        });
        if (!res.ok) throw new AdapterError(`heartbeat HTTP ${res.status}`, { code: `HTTP_${res.status}`, tool: 'Supabase' });
        return res.json();
      }
      if (operation === 'select') {
        const { table, limit = 100 } = params;
        const ALLOWED_TABLES = ['conversations', 'messages', 'memories', 'preferences',
          'projects', 'decisions', 'missions', 'checkpoints', 'agent_runs',
          'library_items', 'media_assets', 'heartbeat', 'usage_snapshots'];
        if (!ALLOWED_TABLES.includes(table)) {
          throw new AdapterError('tabela inválida', { code: 'INVALID_PARAMS', tool: 'Supabase' });
        }
        const res = await fetchImpl(`${url}/rest/v1/${table}?select=*&limit=${Math.max(1, Math.min(Number(limit) || 100, 1000))}`, {
          headers: { apikey: key, authorization: `Bearer ${key}` },
        });
        if (!res.ok) throw new AdapterError(`select HTTP ${res.status}`, { code: `HTTP_${res.status}`, tool: 'Supabase' });
        return res.json();
      }
      throw new AdapterError(`operação não suportada: ${operation}`, { code: 'UNSUPPORTED', tool: 'Supabase' });
    },
  });
}
