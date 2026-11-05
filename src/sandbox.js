const MAX_CODE_CHARS = 5000;
const MAX_OUTPUT_BYTES = 12000;
const MAX_LOG_LINES = 50;
const MAX_LOG_CHARS = 500;
const CPU_LIMIT_MS = 50;
const TIMEOUT_MS = 5000;
const COMPATIBILITY_DATE = "2026-11-04";

const formatLogValue = value => {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return "[valor não serializável]";
  }
};

export function validateSandboxCode(code) {
  if (typeof code !== "string" || !code.trim()) {
    return { valid: false, error: "Informe o código JavaScript que será executado." };
  }
  if (code.length > MAX_CODE_CHARS) {
    return { valid: false, error: `O código excede o limite de ${MAX_CODE_CHARS} caracteres.` };
  }
  return { valid: true, code };
}

export async function runIsolatedJavaScript(env, code) {
  const validation = validateSandboxCode(code);
  if (!validation.valid) throw new Error(validation.error);

  const loader = env?.LOADER;
  if (!loader || typeof loader.load !== "function") {
    throw new Error("Sandbox isolada indisponível. Configure o binding LOADER de Cloudflare Dynamic Workers em um plano compatível.");
  }

  const moduleSource = [
    'import { WorkerEntrypoint } from "cloudflare:workers";',
    'function format(value) {',
    '  if (typeof value === "string") return value;',
    '  try { return JSON.stringify(value) ?? String(value); }',
    '  catch { return "[valor não serializável]"; }',
    '}',
    'export class Code extends WorkerEntrypoint {',
    '  async run() {',
    '    const logs = [];',
    '    const safeConsole = Object.freeze({',
    '      log: (...values) => { if (logs.length < 50) logs.push(values.map(format).join(" ").slice(0, 500)); },',
    '      info: (...values) => { if (logs.length < 50) logs.push(values.map(format).join(" ").slice(0, 500)); },',
    '      warn: (...values) => { if (logs.length < 50) logs.push(values.map(format).join(" ").slice(0, 500)); },',
    '      error: (...values) => { if (logs.length < 50) logs.push(values.map(format).join(" ").slice(0, 500)); }',
    '    });',
    '    const result = await (async () => {',
    code,
    '    })();',
    '    const serialized = JSON.stringify(result === undefined ? null : result);',
    '    if (typeof serialized !== "string") throw new Error("O resultado não pôde ser serializado em JSON.");',
    '    if (new TextEncoder().encode(serialized).byteLength > 12000) throw new Error("A saída excedeu o limite de 12 KB.");',
    '    return { result: JSON.parse(serialized), logs };',
    '  }',
    '}',
  ].join("\n").replace(
    '    const safeConsole = Object.freeze({',
    '    const console = Object.freeze({',
  );

  const sandbox = loader.load({
    compatibilityDate: COMPATIBILITY_DATE,
    mainModule: "code.js",
    modules: { "code.js": moduleSource },
    globalOutbound: null,
    limits: { cpuMs: CPU_LIMIT_MS },
  });

  if (!sandbox || typeof sandbox.getEntrypoint !== "function") {
    throw new Error("O binding LOADER não retornou um Worker isolado válido.");
  }

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("A execução excedeu o limite de 5 segundos.")), TIMEOUT_MS);
  });

  try {
    const entrypoint = sandbox.getEntrypoint("Code");
    if (!entrypoint || typeof entrypoint.run !== "function") {
      throw new Error("O Worker isolado não disponibilizou o ponto de entrada esperado.");
    }
    const output = await Promise.race([entrypoint.run(), timeout]);
    const encoded = JSON.stringify(output);
    if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > MAX_OUTPUT_BYTES) {
      throw new Error("A saída da sandbox excedeu o limite permitido.");
    }
    return {
      executor: "cloudflare-dynamic-worker",
      isolation: "separate-worker",
      network: "disabled",
      limits: { cpuMs: CPU_LIMIT_MS, wallTimeMs: TIMEOUT_MS, outputBytes: MAX_OUTPUT_BYTES },
      ...output,
    };
  } finally {
    clearTimeout(timer);
  }
}
