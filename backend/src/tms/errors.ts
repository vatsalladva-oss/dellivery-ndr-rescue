export type TmsErrorKind =
  | 'auth'
  | 'rate_limited'
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'server_error'
  | 'timeout'
  | 'network'
  | 'schema_invalid'
  | 'unknown';

export interface TmsErrorOptions {
  kind: TmsErrorKind;
  message: string;
  statusCode?: number;
  errorCode?: string;
  retryable: boolean;
  outcomeUncertain: boolean;
  retryAfterMs?: number;
  cause?: unknown;
}

export class TmsError extends Error {
  public readonly kind: TmsErrorKind;
  public readonly statusCode?: number;
  public readonly errorCode?: string;
  public readonly retryable: boolean;
  public readonly outcomeUncertain: boolean;
  public readonly retryAfterMs?: number;

  constructor(options: TmsErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'TmsError';
    this.kind = options.kind;
    this.statusCode = options.statusCode;
    this.errorCode = options.errorCode;
    this.retryable = options.retryable;
    this.outcomeUncertain = options.outcomeUncertain;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.ceil(seconds * 1000);
    }
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export function classifyHttpStatus(
  status: number,
  errorCode: string | undefined,
  message: string,
  retryAfterMs: number | undefined,
  isWrite: boolean,
): TmsError {
  if (status === 401 || status === 403) {
    return new TmsError({
      kind: 'auth',
      message,
      statusCode: status,
      errorCode,
      retryable: false,
      outcomeUncertain: false,
    });
  }
  if (status === 404) {
    return new TmsError({
      kind: 'not_found',
      message,
      statusCode: status,
      errorCode,
      retryable: false,
      outcomeUncertain: false,
    });
  }
  if (status === 409) {
    return new TmsError({
      kind: 'conflict',
      message,
      statusCode: status,
      errorCode,
      retryable: false,
      outcomeUncertain: isWrite,
    });
  }
  if (status === 429) {
    return new TmsError({
      kind: 'rate_limited',
      message,
      statusCode: status,
      errorCode,
      retryable: true,
      outcomeUncertain: false,
      retryAfterMs,
    });
  }
  if (status >= 400 && status < 500) {
    return new TmsError({
      kind: 'validation',
      message,
      statusCode: status,
      errorCode,
      retryable: false,
      outcomeUncertain: false,
    });
  }
  if (status >= 500) {
    return new TmsError({
      kind: 'server_error',
      message,
      statusCode: status,
      errorCode,
      retryable: true,
      // A 500/502/503/504 during a write may have occurred after server-side persistence.
      outcomeUncertain: isWrite,
    });
  }
  return new TmsError({
    kind: 'unknown',
    message,
    statusCode: status,
    errorCode,
    retryable: false,
    outcomeUncertain: isWrite,
  });
}
