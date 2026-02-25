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
