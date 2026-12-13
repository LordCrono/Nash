/* Teste estático do painel/docs — node:test, sem dependências. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("arquivos essenciais existem", () => {
  for (const file of [
    "state/missions.json",
    "public/index.html",
    "public/styles.css",
    "public/app.js",
    "docs/PROTOCOL.md",
    "docs/CHECKPOINT.md",
  ]) {
    assert.ok(fs.existsSync(path.join(root, file)), `faltando: ${file}`);
  }
});

test("missions.json: 5 missões com schema, prioridades e estados do checkpoint", () => {
  const data = JSON.parse(read("state/missions.json"));
  assert.equal(Number.isNaN(Date.parse(data.updatedAt)), false);
  assert.ok(Array.isArray(data.missions));
  assert.equal(data.missions.length, 5);
  assert.deepEqual(data.missions.map((m) => m.priority), ["P0", "P4", "P2", "P4", "P2"]);
  assert.deepEqual(
    data.missions.map((m) => m.state),
    ["RUNNING", "RUNNING", "BLOCKED", "COMPLETED", "RUNNING"],
  );
  const ids = new Set();
  for (const mission of data.missions) {
    for (const field of [
      "id", "name", "objective", "priority", "owner", "responsible",
      "dependencies", "resources", "state", "checkpoint", "logs",
      "result", "nextAction", "idempotencyKey", "attempts",
      "createdAt", "updatedAt",
    ]) {
      assert.ok(field in mission, `${mission.id}: faltando ${field}`);
    }
    assert.ok(!ids.has(mission.id), `id duplicado: ${mission.id}`);
    ids.add(mission.id);
    assert.ok(Array.isArray(mission.dependencies));
    assert.ok(Array.isArray(mission.logs));
    for (const field of ["files", "branch", "environment", "database", "apis", "cpu", "memoryMb", "storageMb"]) {
      assert.ok(field in mission.resources, `${mission.id}.resources: faltando ${field}`);
    }
    for (const field of ["summary", "updatedAt", "completedSteps"]) {
      assert.ok(field in mission.checkpoint, `${mission.id}.checkpoint: faltando ${field}`);
    }
    assert.ok(mission.nextAction.length > 0);
    assert.ok(mission.idempotencyKey.length > 0);
  }
});

test("missions.json: fatos declarados sem invenção nem segredo", () => {
  const data = JSON.parse(read("state/missions.json"));
  const byId = Object.fromEntries(data.missions.map((m) => [m.id, m]));
  assert.equal(byId["resgate-total"].resources.branch, null);
  assert.match(byId["resgate-total"].resources.environment, /não nomeada/);
  assert.equal(byId["aquisicao-total"].resources.branch, "feat/arsenal-infinito");
  assert.match(byId["aquisicao-total"].resources.environment, /146c850/);
  assert.equal(byId["supabase"].resources.branch, "feat/supabase-free-first");
  assert.match(byId["supabase"].resources.environment, /a1931e3/);
  assert.equal(byId["continuous-operations"].resources.branch, "feat/continuous-operations");
  assert.doesNotMatch(read("state/missions.json"), /service_role|secret[_-]?key\s*[:=]\s*["'][^"']+|sk-[A-Za-z0-9]/i);
});

test("painel: título, viewport, fetch do estado e sem CDN", () => {
  const html = read("public/index.html");
  const js = read("public/app.js");
  assert.match(html, /NASH OPERATIONS CENTER Ω/);
  assert.match(html, /name="viewport"[^>]*width=device-width/);
  assert.match(html, /lang="pt-BR"/);
  assert.match(js, /fetch\(STATE_URL/);
  assert.match(js, /"\.\.\/state\/missions\.json"/);
  for (const source of [html, js, read("public/styles.css")]) {
    assert.doesNotMatch(source, /(?:src|href)\s*=\s*["']https?:\/\//i, "CDN/recurso externo proibido");
    assert.doesNotMatch(source, /@import\s+url\(https?:/i, "CDN via CSS proibido");
  }
});

test("painel: resumo completo e botões desabilitados honestos", () => {
  const js = read("public/app.js");
  for (const label of ["Total", "Em andamento", "Aguardando", "Bloqueadas", "Concluídas", "Falhas", "Recursos declarados", "Dependências", "Checkpoint", "Próxima ação"]) {
    assert.ok(js.includes(label), `rótulo faltando no painel: ${label}`);
  }
  for (const action of ["Iniciar", "Pausar", "Retomar", "Cancelar"]) {
    assert.ok(js.includes(`"${action}"`), `ação faltando: ${action}`);
  }
  assert.match(js, /\(pendente — sem backend conectado\)/);
  assert.match(js, /button\.disabled = true/);
  assert.match(read("public/index.html"), /sem backend conectado/);
});

test("docs: protocolo honesto, sem background contínuo declarado ativo", () => {
  const protocol = read("docs/PROTOCOL.md");
  const checkpoint = read("docs/CHECKPOINT.md");
  for (const topic of ["P0", "P5", "lock", "dependência", "retry", "idempotencyKey", "daemon", "Durable Object"]) {
    assert.match(protocol, new RegExp(topic, "i"), `PROTOCOL.md sem: ${topic}`);
  }
  assert.match(protocol, /Background contínuo NÃO está ativo/);
  assert.match(checkpoint, /Background contínuo NÃO está ativo/);
  assert.match(checkpoint, /2026-12-13T22:02:17-03:00/);
});
