type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACT_KEY_PATTERN =
  /api[_-]?key|secret|token|password|authorization|cookie|headers?|body|raw[_-]?body|query|prompt|phone|mobile|address|line1|line2|street|landmark|pincode|customer[_-]?name|email|customer[_-]?text|message[_-]?text/i;

const BEARER_VALUE_PATTERN = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const SECRET_ASSIGNMENT_PATTERN =
  /\b(api[_-]?key|tms[_-]?api[_-]?key|llm[_-]?api[_-]?key|secret|token|password|authorization)\s*([:=])\s*([^\s,"';}&]+)/gi;
const INDIAN_PHONE_PATTERN = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g;

export function sanitizeString(input: string): string {
  return input
    .replace(BEARER_VALUE_PATTERN, 'Bearer [REDACTED]')
    .replace(SECRET_ASSIGNMENT_PATTERN, '$1$2[REDACTED]')
    .replace(INDIAN_PHONE_PATTERN, '[REDACTED_PHONE]');
}

function sanitizeValue(
  value: unknown,
  key: string | undefined,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (key && (REDACT_KEY_PATTERN.test(key)||/session|conversation|awb|shipment|payload|payment|credential|tenant|customer|name|^text$|^message$/i.test(key))) {
    return '[REDACTED]';
  }
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if(value==='ok'||value==='completed'||value==='interrupted'||value==='failed')return value;
    if(key==='errorKind'&&/^(auth|rate_limited|validation|not_found|conflict|server_error|timeout|network|schema_invalid|unknown)$/.test(value))return value;
    if(key==='method'&&/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/.test(value))return value;
    if(key==='path'||key==='endpoint'){
      return /^\/(?:health|api\/conversation|unmatched|v1\/(?:ndr|shipments\/:id(?:\/(?:address|rto|reattempt|opt-out|payment-mode))?|pincodes\/:id))$/.test(value)?value:'[ROUTE]';
    }
    return '[REDACTED]';
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (value instanceof Error) {
    return {
      category:'exception',
      indicators:sanitizeString(value.message).match(/Bearer \[REDACTED\]|api_key=\[REDACTED\]|\[REDACTED_PHONE\]/gi)??[],
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, undefined, depth + 1, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>)) {
    output[entryKey] = sanitizeValue(entryValue, entryKey, depth + 1, seen);
  }
  return output;
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(minLevel: LogLevel = 'info'): Logger {
  const threshold = LEVEL_PRIORITY[minLevel] ?? LEVEL_PRIORITY.info;

  const emit = (level: LogLevel, message: string, meta?: Record<string, unknown>): void => {
    if (LEVEL_PRIORITY[level] < threshold) {
      return;
    }
    const payload: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      message: /^[a-z][a-z0-9_]{1,64}$/.test(message)?message:'application_event',
    };
    if (meta) {
      payload.meta = sanitizeValue(meta, undefined, 0, new WeakSet<object>());
    }
    const serialized = JSON.stringify(payload);
    if (level === 'error') {
      process.stderr.write(`${serialized}\n`);
    } else {
      process.stdout.write(`${serialized}\n`);
    }
  };

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
  };
}
