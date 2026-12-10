const ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;
const RESOURCE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const EMAIL_REGEX = /^[^\s@<>()[\]\\,;:\"]+@[^\s@<>()[\]\\,;:\"]+\.[^\s@<>()[\]\\,;:\"]{2,}$/;

const SENSITIVE_KEY_REGEX =
  /(token|secret|password|authorization|cookie|signature|api[_-]?key|access[_-]?token|webhook)/i;

export function isValidEntityId(value: unknown, maxLen = 128): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= maxLen &&
    ID_REGEX.test(value)
  );
}

export function isValidMpResourceId(value: unknown): value is string {
  return typeof value === 'string' && RESOURCE_ID_REGEX.test(value);
}

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 5 &&
    value.length <= 200 &&
    EMAIL_REGEX.test(value.trim())
  );
}

export function redactSensitiveText(raw: unknown): string {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '');
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/APP_USR-[A-Za-z0-9_-]+/g, 'APP_USR-[REDACTED]')
    .replace(/TEST-[A-Za-z0-9_-]{8,}/g, 'TEST-[REDACTED]')
    .replace(/v1=[a-fA-F0-9]{32,}/g, 'v1=[REDACTED]')
    .replace(
      /((?:MP_ACCESS_TOKEN|MP_WEBHOOK_SECRET|SESSION_SECRET|SUPER_ADMIN_PASSWORD|TURSO_AUTH_TOKEN|LIBSQL_AUTH_TOKEN|authToken|password|token|secret)\s*[:=]\s*)["']?[^"'\s,;]+["']?/gi,
      '$1[REDACTED]'
    );
  return text.slice(0, 600);
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(meta)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      clean[key] = '[REDACTED]';
      continue;
    }
    if (typeof val === 'string') {
      clean[key] = redactSensitiveText(val);
    } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
      clean[key] = val;
    } else if (Array.isArray(val)) {
      clean[key] = `[Array(${val.length})]`;
    } else if (val instanceof Error) {
      clean[key] = redactSensitiveText(val.message);
    }
  }
  return clean;
}

export function safeLogInfo(tag: string, message: string, meta?: Record<string, unknown>): void {
  const safeMeta = sanitizeMeta(meta);
  const line = `[${tag}] ${redactSensitiveText(message)}`;
  if (safeMeta && Object.keys(safeMeta).length > 0) {
    console.info(line, JSON.stringify(safeMeta));
  } else {
    console.info(line);
  }
}

export function safeLogWarn(tag: string, message: string, meta?: Record<string, unknown>): void {
  const safeMeta = sanitizeMeta(meta);
  const line = `[${tag}] ${redactSensitiveText(message)}`;
  if (safeMeta && Object.keys(safeMeta).length > 0) {
    console.warn(line, JSON.stringify(safeMeta));
  } else {
    console.warn(line);
  }
}

export function safeLogError(tag: string, err: unknown, meta?: Record<string, unknown>): void {
  const safeMeta = sanitizeMeta(meta);
  const msg = err instanceof Error ? redactSensitiveText(err.message) : redactSensitiveText(err);
  const line = `[${tag}] ${msg}`;
  if (safeMeta && Object.keys(safeMeta).length > 0) {
    console.error(line, JSON.stringify(safeMeta));
  } else {
    console.error(line);
  }
}
