const SECRET_KEY = /(?:password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key|session(?:id)?|auth)/i;

// Chave sensível seguida de separador e valor em texto livre:
// password=..., token: ..., "api_key": "...", client_secret = '...'.
// Exige separador + valor, então a palavra comum ("token de acesso",
// "secretaria") não é destruída.
const KEY_VALUE = /\b(password|passwd|pwd|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|client[_-]?secret|authorization|cookie|credential|credentials|private[_-]?key|session(?:id)?|auth)(["']?\s*[:=]\s*)(?!\[REDACTED\])("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi;

const SECRET_TEXT = [
  // Bloco PEM completo e bloco truncado (BEGIN sem END até o fim do texto).
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, () => '[REDACTED]'],
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g, () => '[REDACTED]'],
  [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, () => '[REDACTED]'],
  // GitHub: ghp_/gho_/ghu_/ghs_/ghr_ e fine-grained github_pat_.
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]+/g, () => '[REDACTED]'],
  [/\b(?:sk|sb_secret)[-_][A-Za-z0-9._~+/=-]+/g, () => '[REDACTED]'],
  // AWS access key id (AKIA/ASIA + 16) e Slack (xoxb-/xoxp-/xoxa-/xoxr-/xoxs-).
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, () => '[REDACTED]'],
  [/\bxox[baprs]-[A-Za-z0-9-]+/g, () => '[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, () => '[REDACTED]'],
  [/([?&](?:access_token|token|api[_-]?key|secret|password)=)[^&\s]+/gi, (_match, prefix) => `${prefix}[REDACTED]`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+(@)/gi, (_match, prefix, suffix) => `${prefix}[REDACTED]${suffix}`],
  [KEY_VALUE, (_match, key, separator) => `${key}${separator}[REDACTED]`],
];

export function redact(value, seen = new WeakSet()) {
  if (typeof value === 'string') {
    return SECRET_TEXT.reduce((text, [pattern, replacer]) => text.replace(pattern, replacer), value);
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    output[key] = SECRET_KEY.test(key) ? '[REDACTED]' : redact(item, seen);
  }
  return output;
}

export function safeError(error) {
  if (!error) return null;
  return redact({
    name: error.name ?? 'Error',
    message: error.message ?? String(error),
    code: error.code ?? null,
    retryable: error.retryable ?? null,
  });
}
