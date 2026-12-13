// Universal Tool Adapter — contrato padronizado de conexão de ferramentas.
// Cada adaptador: contrato entrada/saída, validação, erros, timeout,
// registro de execução, permissões mínimas e desativação independente.

export class AdapterError extends Error {
  constructor(message, { code = 'ADAPTER_ERROR', tool = null, cause = null } = {}) {
    super(message);
    this.name = 'AdapterError';
    this.code = code;
    this.tool = tool;
    if (cause) this.cause = cause;
  }
}

// Validação mínima de parâmetros contra um schema simples:
// { campo: { type: 'string'|'number'|'boolean'|'object'|'array', required: bool } }
export function validateParams(params, schema = {}) {
  const errors = [];
  for (const [field, rule] of Object.entries(schema)) {
    const value = params?.[field];
    if (value === undefined || value === null) {
      if (rule.required) errors.push(`parâmetro obrigatório ausente: ${field}`);
      continue;
    }
    const actual = Array.isArray(value) ? 'array' : typeof value;
    if (rule.type && actual !== rule.type) {
      errors.push(`parâmetro ${field}: esperado ${rule.type}, recebido ${actual}`);
    }
  }
  return errors;
}

export class BaseAdapter {
  constructor({ name, kind, capabilities = [], permissions = [], timeoutMs = 15000, enabled = true, execute }) {
    if (!name || !kind) throw new Error('adaptador exige name e kind');
    if (typeof execute !== 'function') throw new Error(`adaptador ${name} exige execute()`);
    this.name = name;
    this.kind = kind; // 'rest' | 'mcp' | 'local-process' | 'database' | 'sdk' | 'webhook'
    this.capabilities = capabilities;
    this.permissions = permissions; // permissões mínimas declaradas
    this.timeoutMs = timeoutMs;
    this.enabled = enabled;
    this._execute = execute;
    this.history = [];
  }

  disable() { this.enabled = false; }
  enable() { this.enabled = true; }

  async run(operation, params = {}, schema = {}) {
    const started = Date.now();
    const record = { tool: this.name, kind: this.kind, operation, ok: false, ms: 0, error: null, at: new Date().toISOString() };
    try {
      if (!this.enabled) throw new AdapterError(`adaptador desativado: ${this.name}`, { code: 'DISABLED', tool: this.name });
      const errors = validateParams(params, schema);
      if (errors.length) throw new AdapterError(errors.join('; '), { code: 'INVALID_PARAMS', tool: this.name });
      let timer;
      const result = await Promise.race([
        this._execute(operation, params),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new AdapterError(
            `timeout de ${this.timeoutMs}ms em ${this.name}`,
            { code: 'TIMEOUT', tool: this.name })), this.timeoutMs);
        }),
      ]).finally(() => clearTimeout(timer));
      record.ok = true;
      record.ms = Date.now() - started;
      this.history.push(record);
      return { ok: true, tool: this.name, operation, result, ms: record.ms };
    } catch (err) {
      record.ms = Date.now() - started;
      record.error = err.code ?? 'ERROR';
      this.history.push(record);
      // Erro nunca carrega corpo/headers/segredos: só código e mensagem segura.
      // Mensagem genérica: err.message pode conter URL/chave/stderr.
      throw err instanceof AdapterError
        ? err
        : new AdapterError(`falha de execução em ${this.name}`, { code: 'EXECUTION_FAILED', tool: this.name });
    }
  }
}

// --- REST: fetch injetável (testável sem rede); credencial só via header
// montado a partir de variável de ambiente no chamador, nunca hardcoded.
export function restAdapter({ name, baseUrl, capabilities, permissions, timeoutMs, fetchImpl = globalThis.fetch, headers = {} }) {
  return new BaseAdapter({
    name, kind: 'rest', capabilities, permissions, timeoutMs,
    execute: async (operation, params) => {
      const { path = '/', method = 'GET', body = null, query = null } = params;
      // Anti-SSRF: path nunca pode trocar o host (URL absoluta ou
      // protocol-relative), método é allowlist — params podem vir de
      // prompt injection e headers carregam credencial.
      if (typeof path !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) {
        throw new AdapterError('path deve ser relativo ao baseUrl', { code: 'NOT_ALLOWED', tool: name });
      }
      if (!['GET', 'POST', 'PUT', 'PATCH'].includes(method)) {
        throw new AdapterError(`método não permitido: ${method}`, { code: 'NOT_ALLOWED', tool: name });
      }
      const base = new URL(baseUrl);
      const url = new URL(path, base);
      if (url.origin !== base.origin) {
        throw new AdapterError('origem fora do baseUrl', { code: 'NOT_ALLOWED', tool: name });
      }
      if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
      const res = await fetchImpl(url, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === null ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new AdapterError(`HTTP ${res.status} em ${name}`, { code: `HTTP_${res.status}`, tool: name });
      const text = await res.text();
      try { return JSON.parse(text); } catch { return text; }
    },
  });
}

// --- MCP: cliente JSON-RPC mínimo sobre transporte injetável
// (send(message) -> Promise<response>). Sem transporte real = erro claro.
export function mcpAdapter({ name, capabilities, permissions, timeoutMs, transport = null }) {
  let id = 0;
  return new BaseAdapter({
    name, kind: 'mcp', capabilities, permissions, timeoutMs,
    execute: async (operation, params) => {
      if (!['tools/list', 'tools/call', 'ping'].includes(operation)) {
        throw new AdapterError(`método MCP não permitido: ${operation}`, { code: 'NOT_ALLOWED', tool: name });
      }
      if (!transport || typeof transport.send !== 'function') {
        throw new AdapterError(`transporte MCP não configurado para ${name}`, { code: 'NOT_CONFIGURED', tool: name });
      }
      const res = await transport.send({ jsonrpc: '2.0', id: ++id, method: operation, params });
      if (res?.error) throw new AdapterError(`MCP error ${res.error.code}: ${res.error.message}`, { code: 'MCP_ERROR', tool: name });
      return res?.result ?? null;
    },
  });
}

// --- Processo local: executa binário permitido (allowlist) sem shell.
export function localProcessAdapter({ name, command, allowedCommands = [], operationTemplates = null, capabilities, permissions, timeoutMs, execImpl = null }) {
  return new BaseAdapter({
    name, kind: 'local-process', capabilities, permissions, timeoutMs,
    execute: async (operation, params) => {
      if (!allowedCommands.includes(command)) {
        throw new AdapterError(`comando fora da allowlist: ${command}`, { code: 'NOT_ALLOWED', tool: name });
      }
      // Args livres = sobrescrever arquivo/protocolo de rede. Só templates
      // fixos por operação, declarados na construção do adaptador.
      const template = operationTemplates?.[operation];
      if (!Array.isArray(template)) {
        throw new AdapterError(`operação sem template permitido: ${operation}`, { code: 'NOT_ALLOWED', tool: name });
      }
      const args = template.map((a) => {
        if (a === '{path}') {
          const v = params.path;
          if (!v || typeof v !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('-')) {
            throw new AdapterError('path local inválido', { code: 'INVALID_PARAMS', tool: name });
          }
          return v;
        }
        return a;
      });
      const run = execImpl ?? (await import('node:child_process')).execFile;
      return new Promise((resolve, reject) => {
        run(command, args, { timeout: timeoutMs, env: { PATH: process.env.PATH ?? '' }, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
          if (err && !stdout && !stderr) {
            reject(new AdapterError(`processo ${command} falhou`, { code: 'PROCESS_FAILED', tool: name }));
          } else {
            resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: err?.code ?? 0 });
          }
        });
      });
    },
  });
}

// --- Banco de dados: query parametrizada via cliente injetável;
// SQL cru sem parâmetros é recusado quando há valores.
export function databaseAdapter({ name, capabilities, permissions, timeoutMs, client = null }) {
  return new BaseAdapter({
    name, kind: 'database', capabilities, permissions, timeoutMs,
    execute: async (operation, params) => {
      if (!client || typeof client.query !== 'function') {
        throw new AdapterError(`cliente de banco não configurado para ${name}`, { code: 'NOT_CONFIGURED', tool: name });
      }
      const { table, action = 'select', filters = {}, limit = 100 } = params;
      if (!['select', 'insert', 'update', 'delete'].includes(action)) {
        throw new AdapterError(`ação não permitida: ${action}`, { code: 'NOT_ALLOWED', tool: name });
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        throw new AdapterError('limit deve ser inteiro entre 1 e 1000', { code: 'INVALID_PARAMS', tool: name });
      }
      if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
        throw new AdapterError('filters deve ser objeto', { code: 'INVALID_PARAMS', tool: name });
      }
      if (!table || !/^[a-z_][a-z0-9_]*$/i.test(table)) {
        throw new AdapterError('tabela inválida', { code: 'INVALID_PARAMS', tool: name });
      }
      return client.query({ table, action, filters, limit });
    },
  });
}
