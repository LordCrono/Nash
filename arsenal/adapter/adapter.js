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
      const result = await Promise.race([
        this._execute(operation, params),
        new Promise((_, reject) =>
          setTimeout(() => reject(new AdapterError(`timeout de ${this.timeoutMs}ms em ${this.name}`, { code: 'TIMEOUT', tool: this.name })), this.timeoutMs)),
      ]);
      record.ok = true;
      record.ms = Date.now() - started;
      this.history.push(record);
      return { ok: true, tool: this.name, operation, result, ms: record.ms };
    } catch (err) {
      record.ms = Date.now() - started;
      record.error = err.code ?? 'ERROR';
      this.history.push(record);
      // Erro nunca carrega corpo/headers/segredos: só código e mensagem segura.
      throw err instanceof AdapterError
        ? err
        : new AdapterError(`falha em ${this.name}: ${err.message}`, { code: 'EXECUTION_FAILED', tool: this.name });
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
      const url = new URL(path, baseUrl);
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
export function localProcessAdapter({ name, command, allowedCommands, capabilities, permissions, timeoutMs, execImpl = null }) {
  return new BaseAdapter({
    name, kind: 'local-process', capabilities, permissions, timeoutMs,
    execute: async (operation, params) => {
      if (!allowedCommands.includes(command)) {
        throw new AdapterError(`comando fora da allowlist: ${command}`, { code: 'NOT_ALLOWED', tool: name });
      }
      const args = params.args ?? [];
      if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
        throw new AdapterError('args deve ser array de strings', { code: 'INVALID_PARAMS', tool: name });
      }
      const run = execImpl ?? (await import('node:child_process')).execFile;
      return new Promise((resolve, reject) => {
        run(command, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
          if (err && !stdout && !stderr) {
            reject(new AdapterError(`processo ${command} falhou: ${err.message}`, { code: 'PROCESS_FAILED', tool: name }));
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
      if (!table || !/^[a-z_][a-z0-9_]*$/i.test(table)) {
        throw new AdapterError('tabela inválida', { code: 'INVALID_PARAMS', tool: name });
      }
      return client.query({ table, action, filters, limit: Math.min(limit, 1000) });
    },
  });
}
