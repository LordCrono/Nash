// Detecção de chave sensível por SEGMENTOS do nome da chave, não por
// substring solta: a chave é quebrada por separadores (_ - .) e camelCase e
// cada segmento é comparado inteiro. Assim chaves compostas reais são
// capturadas (senha, secret_key, db_password, my_token, authToken,
// session_id, aws_secret_access_key) sem destruir nomes legítimos que só
// contêm a substring (author != auth, secretaria != secret,
// idempotencyKey != api key, monkey/keyboard != key).
const SENSITIVE_SEGMENTS = new Set([
  'password', 'passwords', 'passwd', 'pwd', 'passphrase',
  'senha', 'senhas',
  'secret', 'secrets',
  'token', 'tokens',
  'auth', 'authorization', 'oauth',
  'cookie', 'cookies',
  'credential', 'credentials',
  'session', 'sessions',
  'apikey',
]);

// "key" sozinho é genérico demais (idempotencyKey, sort key); só é sensível
// com qualificador de credencial (api_key, private_key, access_key...).
const KEY_QUALIFIERS = new Set([
  'api', 'private', 'secret', 'access', 'encryption', 'signing', 'master',
  'ssh', 'pgp', 'gpg', 'client', 'server', 'session', 'auth', 'token',
  'password', 'senha', 'credential', 'credentials',
]);

// Sem separador nem camelCase (authtoken, dbpassword): sufixo sensível no
// nome colado também é sinal forte, sem atingir secretaria/tokenizer/author.
const SENSITIVE_SUFFIXES = [
  'password', 'passwd', 'passphrase', 'senha', 'secret', 'token',
  'session', 'credential', 'credentials',
];

function keySegments(key) {
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
}

export function isSensitiveKey(key) {
  const segments = keySegments(key);
  if (segments.length === 0) return false;
  if (segments.some((segment) => SENSITIVE_SEGMENTS.has(segment))) return true;
  if (
    segments.includes('key') &&
    segments.some((segment) => KEY_QUALIFIERS.has(segment))
  ) {
    return true;
  }
  const joined = segments.join('');
  return SENSITIVE_SUFFIXES.some(
    (suffix) => joined.length > suffix.length && joined.endsWith(suffix),
  );
}

// Mesmo critério em forma de regex para texto livre. A chave precisa conter
// um núcleo sensível como segmento (prefixo separado por _/-/. ou camelCase,
// sufixo separado por _/- ou camelCase), nunca substring solta: secretaria,
// tokenizer, passwordless, author e secret.txt não casam; senha, secret_key,
// db_password, authToken, session_id, aws_secret_access_key casam. Casar só
// a chave sensível (em vez de qualquer chave=valor) evita que um par legítimo
// anterior ("erro: senha=...") consuma o par sensível seguinte.
// Caixa-insensível por palavra, sem flag `i` global: a flag `i` faria o
// sufixo camelCase [A-Z] casar minúsculas e destruiria author/secretaria.
const ci = (word) =>
  word.split('').map((letter) => `[${letter.toLowerCase()}${letter.toUpperCase()}]`).join('');
const ciAny = (words) => `(?:${words.map(ci).join('|')})`;
const CORE = ciAny([
  'authorization', 'oauth', 'password', 'passwd', 'passphrase', 'senha',
  'secret', 'token', 'credential', 'session', 'cookie', 'apikey', 'pwd',
  'auth',
]);
const KEY_PATTERN = String.raw`(?:` +
  // prefixos separados + núcleo + sufixo separado/camelCase/dígitos
  String.raw`(?:[A-Za-z][A-Za-z0-9]*[_.\-])*${CORE}(?:[sS]|[eE][sS])?\d*(?:[_-][A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*|[A-Z][A-Za-z0-9]*)?` +
  // camelCase colado: dbPassword, myToken, clientSecret, authToken
  String.raw`|[A-Za-z][a-z0-9]*(?:Password|Passwd|Passphrase|Senha|Secret|Token|Session|Credential|Authorization|Cookie|Oauth|Auth)(?:[A-Z][A-Za-z0-9]*|\d*)?` +
  // qualificador + key: api_key, private-key, accessKey, encryption_key
  String.raw`|(?:[A-Za-z][A-Za-z0-9]*[_.\-])*${ciAny(['api', 'private', 'access', 'encryption', 'signing', 'master', 'ssh', 'pgp', 'gpg', 'client', 'server'])}[_-]?${ci('key')}(?:[_-][A-Za-z0-9]+|[A-Z][A-Za-z0-9]*)?` +
  // sufixo colado sem separador: authtoken, dbpassword, usersession
  String.raw`|[A-Za-z]+${ciAny(['password', 'passwd', 'passphrase', 'senha', 'secret', 'token', 'session', 'credential', 'credentials'])}` +
  String.raw`)`;

// Valor em texto livre: entre aspas (inclusive escapadas, JSON escapado) ou
// token solto sem espaços/separadores estruturais.
const VALUE = String.raw`(?:\\?"[^"\n]*\\?"|\\?'[^'\n]*\\?'|"[^\"]*"|'[^']*'|[^\s,;}\]<]+)`;

// Chave sensível seguida de separador e valor em texto livre:
// password=..., senha: ..., "api_key": "...", \"authToken\": \"...\",
// client_secret = '...'. Exige separador + valor, então a palavra comum
// ("token de acesso", "secretaria", "author=equipe") não é destruída.
const KEY_VALUE = new RegExp(
  String.raw`(?<![A-Za-z0-9_-])(\\?["']?)(${KEY_PATTERN})(\\?["']?\s*[:=]\s*)(?!\[REDACTED\])(${VALUE})`,
  'g',
);

// Flag de CLI: --token <valor>, --senha=<valor>, --api-key <valor>.
// Não consome a próxima flag (--token --verbose fica intacto).
const CLI_FLAG = new RegExp(
  String.raw`(?<![A-Za-z0-9_-])(--${KEY_PATTERN})(\s*=\s*|\s+)(?!\[REDACTED\]|--)(${VALUE})`,
  'g',
);

// Elemento XML com tag sensível: <password>valor</password>,
// <authToken>valor</authToken>. Atributos (password="...") caem no KEY_VALUE.
const XML_ELEMENT = new RegExp(
  String.raw`<(${KEY_PATTERN})(\s[^>]*)?>([^<]*)<\/\1>`,
  'g',
);

// Parâmetro de query string com chave sensível: ?senha=...&session_id=...
const QUERY_PARAM = new RegExp(
  String.raw`([?&])(${KEY_PATTERN})=([^&\s]*)`,
  'g',
);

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
  [QUERY_PARAM, (_match, prefix, key) => `${prefix}${key}=[REDACTED]`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+(@)/gi, (_match, prefix, suffix) => `${prefix}[REDACTED]${suffix}`],
  [XML_ELEMENT, (_match, tag, attributes = '') => `<${tag}${attributes}>[REDACTED]</${tag}>`],
  [CLI_FLAG, (_match, flag, separator) => `${flag}${separator}[REDACTED]`],
  [KEY_VALUE, (_match, prefix, key, separator) => `${prefix}${key}${separator}[REDACTED]`],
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
    output[key] = isSensitiveKey(key) ? '[REDACTED]' : redact(item, seen);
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
