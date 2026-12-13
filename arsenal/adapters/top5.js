// Integração Top 5 ao Arsenal — adaptadores Python locais (job efêmero,
// R$ 0) atrás do contrato BaseAdapter e do gate de autorização.
// Regras duras:
//  - só ferramentas do manifesto authorized-tools.json executam;
//  - Demucs (licença dos pesos incerta) e qualquer DISCOVERED/BLOCKED são
//    recusados pelo gate, mesmo com adaptador registrado à mão;
//  - o Orchestrator ainda exige status VALIDATED/ACTIVE + rota gratuita
//    verificada + sem cartão + licença conhecida (candidates());
//  - nenhuma ferramenta roda em Workers Free ou iPhone: rota é job
//    efêmero local/Colab/Actions com venv próprio (requirements.txt).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { BaseAdapter, AdapterError } from '../adapter/adapter.js';
import { assertExecutable } from './gate.js';

export const TOP5_TOOLS = [
  { id: 'markitdown', name: 'MarkItDown', version: '0.1.10', operation: 'convert',
    capabilities: ['HTML', 'PDF/DOCX/PPTX/XLSX'], timeoutMs: 60000 },
  { id: 'duckdb', name: 'DuckDB', version: '2.0.1', operation: 'analyze',
    capabilities: ['SQL analítico', 'Parquet'], timeoutMs: 60000 },
  { id: 'librosa', name: 'librosa', version: '1.0.1', operation: 'analyze',
    capabilities: ['BPM/beat tracking', 'chroma'], timeoutMs: 180000 },
  { id: 'faster-whisper', name: 'faster-whisper', version: '1.2.1', operation: 'transcribe',
    capabilities: ['STT', 'VAD'], timeoutMs: 300000 },
];

function defaultPython(toolId) {
  const envKey = `NASH_TOP5_PYTHON_${toolId.toUpperCase().replaceAll('-', '_')}`;
  if (process.env[envKey]) return process.env[envKey];
  const venv = new URL(`./${toolId}/venv/bin/python`, import.meta.url).pathname;
  return existsSync(venv) ? venv : 'python3';
}

// Cria os 4 BaseAdapters. `registry` é consultado a cada execução: status
// e versão reais do catálogo passam pelo gate (nada de status inventado).
export function createTop5Adapters({ registry, pythonByTool = {}, execImpl = null } = {}) {
  if (!registry || typeof registry.get !== 'function') {
    throw new Error('createTop5Adapters exige o ToolRegistry real');
  }
  return TOP5_TOOLS.map((spec) => new BaseAdapter({
    name: spec.name,
    kind: 'local-process',
    capabilities: spec.capabilities,
    permissions: ['processo local efêmero', 'arquivos locais sintéticos/declarados'],
    timeoutMs: spec.timeoutMs,
    execute: async (operation, params = {}) => {
      if (operation !== spec.operation) {
        throw new AdapterError(`operação não permitida em ${spec.name}: ${operation}`,
          { code: 'NOT_ALLOWED', tool: spec.name });
      }
      const tool = registry.get(spec.name);
      if (!tool) {
        throw new AdapterError(`${spec.name} ausente do catálogo`, { code: 'NOT_ALLOWED', tool: spec.name });
      }
      // Gate: manifesto + status aprovado + versão fixada conferem.
      try {
        assertExecutable({ id: spec.id, status: tool.status, version: spec.version });
      } catch (err) {
        throw new AdapterError(err.message, { code: 'NOT_ALLOWED', tool: spec.name });
      }
      const python = pythonByTool[spec.id] ?? defaultPython(spec.id);
      const cli = new URL(`./${spec.id}/cli.py`, import.meta.url).pathname;
      const run = execImpl ?? execFile;
      return new Promise((resolve, reject) => {
        const child = run(python, [cli], {
          timeout: spec.timeoutMs,
          maxBuffer: 16 * 1024 * 1024,
          env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
        }, (err, stdout) => {
          let payload = null;
          try { payload = JSON.parse(String(stdout ?? '').trim().split('\n').at(-1)); } catch { /* abaixo */ }
          if (payload?.ok) return resolve(payload.result);
          reject(new AdapterError(
            `job ${spec.name} recusado/falhou: ${payload?.error ?? 'sem saída válida'}`,
            { code: 'EXECUTION_FAILED', tool: spec.name }));
        });
        child.stdin.end(JSON.stringify({ operation, ...params }));
      });
    },
  }));
}

// Registra os 4 adaptadores num Orchestrator existente.
export function registerTop5Adapters(orchestrator, options = {}) {
  const adapters = createTop5Adapters({ registry: orchestrator.registry, ...options });
  for (const adapter of adapters) orchestrator.registerAdapter(adapter);
  return adapters;
}
