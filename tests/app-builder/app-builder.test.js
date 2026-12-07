import test from "node:test";
import assert from "node:assert/strict";
import { putTextAsset, readAssetText } from "../../src/assets.js";
import { dispatchTool } from "../../src/tool-runtime.js";
import { generateApp, detectAppKind, buildAppHtml, APP_BUILDER_MAX_HTML_BYTES } from "../../src/app-builder/generator.js";
import { validateHtmlDocument, buildSandboxValidationCode, validateAppInSandbox } from "../../src/app-builder/validate.js";
import { buildAndSaveApp } from "../../src/app-builder/pipeline.js";
import { serveBuiltApp, handleAppBuilderRequest, appBuilderAssetUrl } from "../../src/app-builder/serve.js";

const TODO_PROMPT = "a todo list with add/delete and localStorage";

function createBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) {
      objects.set(key, { bytes: new Uint8Array(bytes), httpMetadata: options.httpMetadata, customMetadata: options.customMetadata });
    },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return { body: new Response(item.bytes).body, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata };
    },
    async list({ prefix }) {
      return { objects: [...objects.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({
        key, size: item.bytes.byteLength, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata,
      })) };
    },
    async delete(key) { objects.delete(key); },
  };
}

// LOADER falso que EXECUTA de verdade o código enviado à sandbox: extrai o
// snippet da fonte do módulo gerado por src/sandbox.js (entre os marcadores
// "const result = await (async () => {" e "})();") e o roda. Isso prova que o
// código de validação do App Builder é correto — não apenas que a sandbox foi
// chamada. O isolamento em si (Dynamic Worker) é coberto por
// tests/sandbox.test.js; aqui o que se testa é o código enviado.
function createExecutingLoader() {
  return {
    load(options) {
      const source = options.modules["code.js"];
      const startMarker = "const result = await (async () => {\n";
      const start = source.indexOf(startMarker);
      assert.notEqual(start, -1, "a fonte do módulo deve conter a entrada da sandbox");
      const codeStart = start + startMarker.length;
      const endMarker = "\n    })();";
      const codeEnd = source.lastIndexOf(endMarker);
      assert.ok(codeEnd > codeStart, "a fonte do módulo deve conter a saída da sandbox");
      const code = source.slice(codeStart, codeEnd);
      return {
        getEntrypoint(name) {
          assert.equal(name, "Code");
          return {
            async run() {
              const logs = [];
              const stubConsole = {
                log: (...values) => logs.push(values.map(String).join(" ")),
                info: (...values) => logs.push(values.map(String).join(" ")),
                warn: (...values) => logs.push(values.map(String).join(" ")),
                error: (...values) => logs.push(values.map(String).join(" ")),
              };
              const result = await new Function("console", "return (async () => {\n" + code + "\n})();")(stubConsole);
              const serialized = JSON.stringify(result === undefined ? null : result);
              return { result: JSON.parse(serialized), logs };
            },
          };
        },
      };
    },
  };
}

test("generation produces a complete standalone HTML document from a todo prompt", () => {
  const app = generateApp(TODO_PROMPT);
  assert.equal(app.error, undefined);
  assert.equal(app.kind, "todo");
  assert.equal(app.name, "a-todo-list-with-add.html");
  assert.ok(app.bytes <= APP_BUILDER_MAX_HTML_BYTES, "app must fit the library.writetext 4 KB limit");
  assert.match(app.html, /^<!DOCTYPE html>/i);
  assert.match(app.html, /<html lang="pt-BR">/);
  assert.match(app.html, /<title>Lista de tarefas<\/title>/);
  assert.match(app.html, /<meta charset="utf-8">/);
  assert.match(app.html, /localStorage/);
  assert.match(app.html, /Adicionar/);
  assert.match(app.html, /Excluir/);
  assert.match(app.html, /<\/html>\s*$/);
  assert.doesNotMatch(app.html, /https?:\/\//, "no external resources");
});

test("generation detects counter, notes, calculator and falls back to a generic page", () => {
  assert.equal(detectAppKind("um contador de pontos"), "counter");
  assert.equal(detectAppKind("notas rápidas"), "notes");
  assert.equal(detectAppKind("uma calculadora simples"), "calculator");
  assert.equal(detectAppKind("um app de receitas"), "page");
  for (const kind of ["todo", "counter", "notes", "calculator", "page"]) {
    const html = buildAppHtml(kind, "Teste");
    assert.ok(html.length > 200, kind + " must produce a real document");
    assert.equal(validateHtmlDocument(html).valid, true, kind + " must pass local validation");
  }
  assert.equal(generateApp("").error, "Descreva o aplicativo que você quer criar.");
  assert.equal(generateApp("   ").error, "Descreva o aplicativo que você quer criar.");
  assert.match(generateApp("x".repeat(501)).error, /500 caracteres/);
});

test("local validator accepts every generated kind and rejects broken HTML", () => {
  for (const prompt of [TODO_PROMPT, "um contador", "notas", "calculadora", "receitas"]) {
    const app = generateApp(prompt);
    const result = validateHtmlDocument(app.html);
    assert.equal(result.valid, true, prompt + ": " + JSON.stringify(result.errors));
  }
  const broken = {
    "missing doctype": "<html><head><title>x</title></head><body></body></html>",
    "unclosed tag": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><div><script>1</script></body></html>",
    "external script": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><script src=\"https://evil.example/x.js\"></script></body></html>",
    "javascript href": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><a href=\"javascript:alert(1)\">x</a><script>1</script></body></html>",
    "eval call": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><script>eval('1')</script></body></html>",
    "document.write": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><script>document.write('x')</script></body></html>",
    "inline handler": "<!DOCTYPE html><html><head><title>x</title><meta charset=\"utf-8\"></head><body><button onclick=\"alert(1)\">x</button><script>1</script></body></html>",
  };
  for (const [label, html] of Object.entries(broken)) {
    assert.equal(validateHtmlDocument(html).valid, false, label + " must be rejected");
    assert.ok(validateHtmlDocument(html).errors.length > 0, label + " must report errors");
  }
  assert.equal(validateHtmlDocument("x".repeat(5000)).valid, false, "oversized document must be rejected");
});

test("sandbox validation code fits the 5,000-char sandbox limit and really runs", async () => {
  const app = generateApp(TODO_PROMPT);
  const code = buildSandboxValidationCode(app.html);
  assert.ok(code.length <= 5000, "validation code is " + code.length + " chars");
  const env = { LOADER: createExecutingLoader() };
  const good = await validateAppInSandbox(env, app.html);
  assert.equal(good.sandbox, "cloudflare-dynamic-worker");
  assert.equal(good.isolation, "separate-worker");
  assert.equal(good.valid, true);
  assert.deepEqual(good.errors, []);
  assert.equal(good.checks.bytes, app.bytes);

  const brokenHtml = "<!DOCTYPE html><html><head><title>x</title></head><body><script src=\"https://evil.example/x.js\"></script></body></html>";
  const bad = await validateAppInSandbox(env, brokenHtml);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.includes("external"), "sandbox must flag the external script: " + JSON.stringify(bad.errors));
});

test("sandbox validation refuses to run when the LOADER binding is missing", async () => {
  const app = generateApp(TODO_PROMPT);
  await assert.rejects(validateAppInSandbox({}, app.html), /Sandbox isolada indisponível/);
});

test("library.writetext saves the generated app and reads it back intact", async () => {
  const bucket = createBucket();
  const app = generateApp(TODO_PROMPT);
  const saved = await dispatchTool(
    { toolId: "library.writetext", input: { name: app.name, mimeType: "text/plain", content: app.html } },
    { env: { NASH_R2: bucket } },
  );
  assert.equal(saved.status, "completed", JSON.stringify(saved.error));
  assert.ok(saved.output.id);
  assert.equal(saved.output.name, app.name);
  assert.equal(saved.output.size, app.bytes);
  const read = await readAssetText(bucket, saved.output.id);
  assert.equal(read.content, app.html, "read-back must be byte-identical to the generated HTML");
  assert.equal(read.mimeType, "text/plain");
});

test("library.writetext still enforces its 4 KB limit on app content", async () => {
  const bucket = createBucket();
  const rejected = await dispatchTool(
    { toolId: "library.writetext", input: { name: "big.html", mimeType: "text/plain", content: "x".repeat(4100) } },
    { env: { NASH_R2: bucket } },
  );
  assert.equal(rejected.status, "invalid");
  assert.match(rejected.error.message, /4 KB/);
});

test("end-to-end: prompt → generate → sandbox validate → save → read-back → serve", async () => {
  const bucket = createBucket();
  const env = { NASH_R2: bucket, LOADER: createExecutingLoader() };
  const built = await buildAndSaveApp(env, TODO_PROMPT);
  assert.equal(built.ok, true, JSON.stringify(built));
  assert.equal(built.kind, "todo");
  assert.equal(built.readBackVerified, true);
  assert.equal(built.sandbox.valid, true);
  assert.equal(built.sandbox.sandbox, "cloudflare-dynamic-worker");
  assert.ok(built.assetId);
  assert.equal(built.url, appBuilderAssetUrl(built.assetId));

  const stored = await readAssetText(bucket, built.assetId);
  assert.equal(stored.content, built.html, "stored content must equal the generated app");

  const served = await serveBuiltApp(env, built.assetId);
  assert.equal(served.error, undefined);
  assert.equal(served.response.status, 200);
  assert.equal(served.response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.match(served.response.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(await served.response.text(), built.html, "served body must be the generated app intact");

  const routed = await handleAppBuilderRequest(
    new Request("https://nash.local" + built.url), env,
  );
  assert.equal(routed.status, 200);
  assert.equal(await routed.text(), built.html);
  assert.equal(await handleAppBuilderRequest(new Request("https://nash.local/api/assets"), env), null);
});

test("asset route refuses unknown ids, non-HTML assets and tampered content", async () => {
  const bucket = createBucket();
  const env = { NASH_R2: bucket, LOADER: createExecutingLoader() };
  const missing = await serveBuiltApp(env, "00000000-0000-4000-8000-000000000000");
  assert.equal(missing.status, 404);

  const plain = await putTextAsset(bucket, "hello", { name: "notes.txt", mimeType: "text/plain" });
  const notApp = await serveBuiltApp(env, plain.id);
  assert.equal(notApp.status, 404);

  const built = await buildAndSaveApp(env, TODO_PROMPT);
  assert.equal(built.ok, true);
  bucket.objects.get("nash-assets/" + built.assetId).bytes =
    new TextEncoder().encode("<html><head><title>tampered</title></head><body>no doctype</body></html>");
  const tampered = await serveBuiltApp(env, built.assetId);
  assert.equal(tampered.status, 502, "tampered content must never be served as a page");

  const badMethod = await handleAppBuilderRequest(
    new Request("https://nash.local" + built.url, { method: "POST" }), env,
  );
  assert.equal(badMethod.status, 405);
});

test("pipeline fails honestly when the sandbox or the storage is unavailable", async () => {
  const noLoader = await buildAndSaveApp({ NASH_R2: createBucket() }, TODO_PROMPT);
  assert.equal(noLoader.ok, false);
  assert.equal(noLoader.stage, "validate-sandbox");
  assert.match(noLoader.error, /Sandbox isolada indisponível/);

  const noStorage = await buildAndSaveApp({ LOADER: createExecutingLoader() }, TODO_PROMPT);
  assert.equal(noStorage.ok, false);
  assert.equal(noStorage.stage, "save");
});
