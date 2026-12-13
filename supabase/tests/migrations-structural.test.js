import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFile(join(here, "..", "migrations", name), "utf8");

const PRIVATE_TABLES = [
  "conversations", "messages", "memories", "preferences",
  "projects", "decisions", "missions", "checkpoints",
  "agent_runs", "library_items", "media_assets",
];

test("schema cria todas as tabelas privadas com owner_id", async () => {
  const sql = await read("0001_schema.sql");
  for (const table of PRIVATE_TABLES) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\b`), table);
  }
  const ownerRefs = sql.match(/owner_id uuid not null references auth\.users/g) ?? [];
  assert.equal(ownerRefs.length, PRIVATE_TABLES.length);
  assert.match(sql, /create table if not exists public\.heartbeat\b/);
  assert.match(sql, /create table if not exists public\.usage_snapshots\b/);
});

test("RLS ligada em todas as tabelas, isolamento por auth.uid()", async () => {
  const sql = await read("0002_rls.sql");
  for (const table of PRIVATE_TABLES) {
    assert.ok(sql.includes(`'${table}'`), `tabela ${table} na lista de RLS`);
  }
  assert.match(sql, /enable row level security/);
  assert.match(sql, /owner_id = auth\.uid\(\)/);
  // anon sem policy nas tabelas privadas: nenhuma policy "to anon".
  assert.doesNotMatch(sql, /to anon/);
  assert.match(sql, /alter table public\.heartbeat enable row level security/);
  assert.match(sql, /alter table public\.usage_snapshots enable row level security/);
});

test("buckets privados com teto de tamanho e MIME restrito", async () => {
  const sql = await read("0003_storage_buckets.sql");
  for (const bucket of ["beats", "fotos", "studio"]) {
    assert.match(sql, new RegExp(`'${bucket}', '${bucket}', false`), bucket);
  }
  // Nenhum bucket público.
  assert.doesNotMatch(sql, /,\s*true\s*,/);
  // Policies de storage por prefixo do dono.
  assert.match(sql, /storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  for (const op of ["select", "insert", "update", "delete"]) {
    assert.match(sql, new RegExp(`for ${op} to authenticated`), op);
  }
});

test("nenhum segredo ou dado pessoal nas migrações", async () => {
  for (const name of ["0001_schema.sql", "0002_rls.sql", "0003_storage_buckets.sql"]) {
    const sql = await read(name);
    assert.doesNotMatch(sql, /service_role\s*[:=]/i, name);
    assert.doesNotMatch(sql, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, name);
    assert.doesNotMatch(sql, /eyJ[A-Za-z0-9_-]{20,}/, name); // JWT
  }
});
