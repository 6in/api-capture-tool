// Normalize URL paths to patterns (e.g., /api/projects/123 → /api/projects/:id)

const DEFAULT_PATTERNS = [
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, // UUID
  /\d+/g, // Numeric IDs
];

export function normalizePath(urlPath, rules) {
  let normalized = urlPath;

  if (rules?.patterns) {
    for (const pattern of rules.patterns) {
      const regex = new RegExp(pattern, 'g');
      normalized = normalized.replace(regex, rules.replacement || ':id');
    }
  } else {
    for (const regex of DEFAULT_PATTERNS) {
      normalized = normalized.replace(regex, ':id');
    }
  }

  return normalized;
}

export function maskHeaders(headers) {
  if (!headers) return {};
  const masked = { ...headers };
  const sensitiveKeys = ['authorization', 'cookie', 'set-cookie', 'x-api-key', 'x-auth-token'];
  for (const key of Object.keys(masked)) {
    if (sensitiveKeys.includes(key.toLowerCase())) {
      const val = masked[key];
      if (typeof val === 'string' && val.length > 8) {
        masked[key] = val.substring(0, 8) + '***MASKED***';
      } else {
        masked[key] = '***MASKED***';
      }
    }
  }
  return masked;
}

export const MASK_VALUE = '***MASKED***';

// Credential-like field-name tokens (matched after splitting camelCase/snake/kebab).
const SENSITIVE_TOKENS = new Set([
  'password', 'passwd', 'pwd', 'passphrase',
  'secret', 'token', 'credential', 'credentials',
  'otp', 'cvv', 'pin',
]);
// Combined forms that only appear when a key has no separators (e.g. "apikey").
const SENSITIVE_JOINED = [
  'apikey', 'secretkey', 'privatekey', 'accesstoken', 'refreshtoken', 'clientsecret',
];

function splitKey(key) {
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2') // camelCase -> snake_case
    .split(/[^a-zA-Z0-9]+/)
    .map((s) => s.toLowerCase())
    .filter(Boolean);
}

// True when a JSON/query field name looks like a credential (password, token, secret…).
// Uses tokenized matching to avoid false positives like "author"/"shipping".
export function isSensitiveKey(key) {
  const parts = splitKey(key);
  if (parts.some((p) => SENSITIVE_TOKENS.has(p))) return true;
  const joined = parts.join('');
  return SENSITIVE_JOINED.some((t) => joined.includes(t));
}

// Recursively mask values whose key looks sensitive. Non-sensitive structure is preserved.
export function maskBody(value, depth = 0) {
  if (value == null || depth > 30) return value;
  if (Array.isArray(value)) return value.map((v) => maskBody(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = isSensitiveKey(k) ? MASK_VALUE : maskBody(v, depth + 1);
    }
    return out;
  }
  return value;
}
