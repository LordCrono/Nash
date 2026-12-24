import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDataProvider,
  createMemoryDataProvider,
  createSupabaseDataProvider,
  assertDataProvider,
} from "../src/provider-abstraction.js";
import { SupabaseConfigError, isSupabaseConfigured } from "../src/config.js";

test("provedor em memória cumpre o contrato (insert/select/update/remove)", async () => {
  const provider = createMemoryDataProvider();
  assert.equal(assertDataProvider(provider), true);

  const row = await provider.insert("memories", { owner_id: "u1", key: "k", value: { a: 1 } });
  assert.ok(row.id);

  const found = await provider.select("memories", { eq: { owner_id: "u1" } });
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].value, { a: 1 });

  const updated = await provider.update("memories", row.id, { value: { a: 2 } });
  assert.deepEqual(updated.value, { a: 2 });

  assert.equal(await provider.remove("memories", row.id), true);
  assert.equal((await provider.select("memories")).length, 0);

  const beat = await provider.heartbeat();
  assert.equal(beat.ok, true);
});

test("Supabase sem configuração falha fechado, sem chamada de rede", () => {
  assert.equal(isSupabaseConfigured({}), false);
  assert.throws(() => createSupabaseDataProvider({}), SupabaseConfigError);
  assert.throws(
    () => createSupabaseDataProvider({ SUPABASE_URL: "https://x.supabase.co" }),
    SupabaseConfigError,
  );
});

test("secret key fora de backend controlado é recusada", () => {
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "publishable-test",
    SUPABASE_SECRET_KEY: "secret-test",
  };
  assert.throws(() => createSupabaseDataProvider(env), /nunca pode viver no frontend/);
  // Em backend controlado é aceita (fetch simulado, sem rede real).
  const provider = createSupabaseDataProvider(env, {
    serverSide: true,
    fetchImpl: async () => new Response("[]", { status: 200 }),
  });
  assert.equal(provider.kind, "supabase");
});

test("cliente Supabase monta REST com publishable key + JWT do usuário", async () => {
  const calls = [];
  const provider = createSupabaseDataProvider(
    {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "publishable-test",
    },
    {
      accessToken: "user-jwt-test",
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify([{ id: "1" }]), { status: 200 });
      },
    },
  );

  const rows = await provider.select("library_items", { eq: { kind: "beat" } });
  assert.equal(rows.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/library_items\?/);
  assert.match(calls[0].url, /kind=eq\.beat/);
  assert.equal(calls[0].init.headers.apikey, "publishable-test");
  assert.equal(calls[0].init.headers.authorization, "Bearer user-jwt-test");
});

test("erro HTTP vira exceção sem vazar corpo/headers", async () => {
  const provider = createSupabaseDataProvider(
    {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "publishable-test",
    },
    { fetchImpl: async () => new Response("detalhe interno", { status: 401 }) },
  );
  await assert.rejects(() => provider.select("memories"), /HTTP 401/);
});

test("fábrica: provedores existentes não são fingidos", () => {
  assert.equal(createDataProvider("memory").kind, "memory");
  assert.throws(() => createDataProvider("neon"), SupabaseConfigError);
  assert.throws(() => createDataProvider("desconhecido"), TypeError);
});
