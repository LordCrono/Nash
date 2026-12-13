// Adaptadores locais reais e não-destrutivos (Studio-safe):
// - ffprobe: sonda metadados de mídia (só leitura)
// - ffmpeg loudnorm (medição): analisa loudness SEM alterar o arquivo
//   (print_format=json, saída descartada) — original sempre preservado
// - SQLite via node:sqlite (embutido, zero dependência, zero custo)
// Todos com allowlist de comando/operação e permissões mínimas declaradas.

import { execFile } from 'node:child_process';
import { BaseAdapter, AdapterError } from './adapter.js';

function runFile(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: err?.code ?? 0, error: err?.message ?? null });
    });
  });
}

const SAFE_PATH = /^[^\0\n\r]+$/;
// Só arquivo local: sem URL (ffprobe/ffmpeg aceitariam http:// e virariam
// SSRF) e sem começar com '-' (seria interpretado como flag).
function assertLocalPath(path, tool) {
  if (!path || typeof path !== 'string' || !SAFE_PATH.test(path)
      || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('-')) {
    throw new AdapterError('path local inválido', { code: 'INVALID_PARAMS', tool });
  }
}

export function ffprobeAdapter({ timeoutMs = 15000 } = {}) {
  return new BaseAdapter({
    name: 'FFprobe', kind: 'local-process',
    capabilities: ['análise de mídia', 'metadados de áudio/vídeo'],
    permissions: ['read:media-file'], timeoutMs,
    execute: async (operation, params) => {
      if (operation !== 'probe') throw new AdapterError(`operação não permitida: ${operation}`, { code: 'NOT_ALLOWED', tool: 'FFprobe' });
      const { path } = params;
      assertLocalPath(path, 'FFprobe');
      const { stdout, exitCode, error } = await runFile('ffprobe',
        ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], timeoutMs);
      if (exitCode !== 0) throw new AdapterError('ffprobe falhou', { code: 'PROCESS_FAILED', tool: 'FFprobe' });
      return JSON.parse(stdout);
    },
  });
}

// Medição de loudness (EBU R128) sem tocar no arquivo: análise apenas.
export function loudnormMeasureAdapter({ timeoutMs = 60000 } = {}) {
  return new BaseAdapter({
    name: 'FFmpeg Loudnorm (medição)', kind: 'local-process',
    capabilities: ['análise de loudness', 'mixagem/masterização'],
    permissions: ['read:media-file'], timeoutMs,
    execute: async (operation, params) => {
      if (operation !== 'measure') throw new AdapterError(`operação não permitida: ${operation} (só medição; nunca altera o original)`, { code: 'NOT_ALLOWED', tool: 'FFmpeg Loudnorm (medição)' });
      const { path } = params;
      assertLocalPath(path, 'FFmpeg Loudnorm (medição)');
      const { stderr, exitCode } = await runFile('ffmpeg',
        ['-nostdin', '-i', path, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], timeoutMs);
      const match = stderr.match(/\{[\s\S]*"input_i"[\s\S]*?\}/);
      if (!match) throw new AdapterError(`loudnorm sem resultado (exit ${exitCode})`, { code: 'PROCESS_FAILED', tool: 'FFmpeg Loudnorm (medição)' });
      const parsed = JSON.parse(match[0]);
      return {
        integrated_lufs: Number.isFinite(Number(parsed.input_i)) ? Number(parsed.input_i) : null,
        true_peak_dbtp: Number(parsed.input_tp),
        loudness_range_lu: Number(parsed.input_lra),
        threshold_lufs: Number(parsed.input_thresh),
        original_preservado: true,
      };
    },
  });
}

// SQLite embutido (node:sqlite): banco local, parametrizado, sem rede.
export function sqliteAdapter({ path = ':memory:', timeoutMs = 15000 } = {}) {
  let db = null;
  return new BaseAdapter({
    name: 'SQLite', kind: 'database',
    capabilities: ['bancos SQL', 'memória', 'armazenamento local'],
    permissions: ['read:local-db', 'write:local-db'], timeoutMs,
    execute: async (operation, params) => {
      if (!db) {
        const { DatabaseSync } = await import('node:sqlite');
        db = new DatabaseSync(path);
      }
      const { sql, values = [] } = params;
      if (!sql || typeof sql !== 'string') throw new AdapterError('sql obrigatório', { code: 'INVALID_PARAMS', tool: 'SQLite' });
      // Uma instrução por vez; valores sempre parametrizados (?), nunca interpolados.
      if (sql.includes(';') && sql.trim().replace(/;$/, '').includes(';')) {
        throw new AdapterError('apenas uma instrução por execução', { code: 'NOT_ALLOWED', tool: 'SQLite' });
      }
      // Comentários não furam a checagem de verbo.
      const head = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').trim().toLowerCase();
      // Sem ATTACH/PRAGMA/VACUUM: adaptador não anexa arquivos nem muda
      // configuração do banco; query é somente leitura por contrato.
      if (/^(attach|detach|pragma|vacuum|reindex)\b/.test(head)) {
        throw new AdapterError('instrução não permitida neste adaptador', { code: 'NOT_ALLOWED', tool: 'SQLite' });
      }
      if (operation === 'query') {
        if (!/^select\b/.test(head)) {
          throw new AdapterError('query aceita apenas SELECT', { code: 'NOT_ALLOWED', tool: 'SQLite' });
        }
        return db.prepare(sql).all(...values);
      }
      if (operation === 'run') {
        if (!/^(insert|update|delete)\b/.test(head)) {
          throw new AdapterError('run aceita apenas INSERT/UPDATE/DELETE', { code: 'NOT_ALLOWED', tool: 'SQLite' });
        }
        const info = db.prepare(sql).run(...values);
        return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
      }
      if (operation === 'exec') {
        if (!/^create\s+(table|index|unique\s+index)\b/.test(head)) {
          throw new AdapterError('exec aceita apenas CREATE TABLE/INDEX', { code: 'NOT_ALLOWED', tool: 'SQLite' });
        }
        db.exec(sql); return { ok: true };
      }
      throw new AdapterError(`operação não permitida: ${operation}`, { code: 'NOT_ALLOWED', tool: 'SQLite' });
    },
  });
}
