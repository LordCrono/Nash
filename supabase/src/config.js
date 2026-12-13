/**
 * NASH — Configuração Supabase (fail-closed, sem valores reais no repo)
 *
 * Variáveis esperadas (definidas pelo dono nos secrets do Worker/Actions
 * ou no ambiente local — NUNCA commitadas):
 *   SUPABASE_URL               URL do projeto (pública por desenho)
 *   SUPABASE_PUBLISHABLE_KEY   chave publishable/anon (pode ir ao frontend;
 *                              só alcança o que a RLS permitir)
 *   SUPABASE_SECRET_KEY        chave secret/service_role — SOMENTE backend
 *                              controlado. Nunca no frontend, nunca no repo.
 *
 * Sem configuração completa, tudo falha fechado: nenhuma chamada é feita.
 */

export class SupabaseConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "SupabaseConfigError";
  }
}

function readVar(env, name) {
  const value = env?.[name];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * @param {object} env - process.env, env do Worker, ou objeto equivalente
 * @param {{ serverSide?: boolean }} options - serverSide=true apenas em
 *   backend controlado (Worker/Edge Function/cron); libera a secret key.
 */
export function loadSupabaseConfig(env = {}, { serverSide = false } = {}) {
  const url = readVar(env, "SUPABASE_URL");
  const publishableKey = readVar(env, "SUPABASE_PUBLISHABLE_KEY");
  const secretKey = readVar(env, "SUPABASE_SECRET_KEY");

  if (!url || !publishableKey) {
    throw new SupabaseConfigError(
      "Supabase não configurado (SUPABASE_URL/SUPABASE_PUBLISHABLE_KEY ausentes). " +
        "Fail-closed: nenhuma chamada será feita até o dono criar a conta e " +
        "fornecer as chaves pelo canal seguro.",
    );
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new SupabaseConfigError("SUPABASE_URL inválida.");
  }
  if (parsed.protocol !== "https:") {
    throw new SupabaseConfigError("SUPABASE_URL deve ser https.");
  }

  if (secretKey && !serverSide) {
    throw new SupabaseConfigError(
      "SUPABASE_SECRET_KEY presente fora de backend controlado. " +
        "A secret key bypassa RLS e nunca pode viver no frontend.",
    );
  }

  return Object.freeze({
    url: parsed.origin,
    publishableKey,
    secretKey: serverSide ? secretKey : null,
    serverSide,
  });
}

/** true somente se a configuração mínima existe (sem lançar). */
export function isSupabaseConfigured(env = {}) {
  try {
    loadSupabaseConfig(env);
    return true;
  } catch {
    return false;
  }
}
