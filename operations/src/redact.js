const SECRET_KEY = /(?:password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key|session(?:id)?|auth)/i;
const SECRET_TEXT = [
  [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, () => '[REDACTED]'],
  [/\b(?:sk|ghp|github_pat|sb_secret)[-_][A-Za-z0-9._~+/=-]+/g, () => '[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, () => '[REDACTED]'],
  [/([?&](?:access_token|token|api[_-]?key|secret|password)=)[^&\s]+/gi, (_match, prefix) => `${prefix}[REDACTED]`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+(@)/gi, (_match, prefix, suffix) => `${prefix}[REDACTED]${suffix}`],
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
