import { describe, expect, it, vi } from 'vitest';
import { TmsClient } from '../src/tms/client';
import { TmsError } from '../src/tms/errors';
import { TmsRateLimiter } from '../src/tms/rateLimiter';
import type { Logger } from '../src/utils/logger';

function createCapturingLogger() {
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const logger: Logger = {
    debug: (message, meta) => logs.push({ level: 'debug', message, meta }),
    info: (message, meta) => logs.push({ level: 'info', message, meta }),
    warn: (message, meta) => logs.push({ level: 'warn', message, meta }),
    error: (message, meta) => logs.push({ level: 'error', message, meta }),
  };
  return { logger, logs };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('TmsRateLimiter', () => {
  it('enforces the configured per-minute limit and queues excess calls', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const limiter = new TmsRateLimiter({
      maxRequestsPerMinute: 2,
      windowMs: 60_000,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    await limiter.acquire('key-a');
    await limiter.acquire('key-a');
    await limiter.acquire('key-a'); // exceeds 2/min -> must wait 60_000ms

    expect(sleeps).toEqual([60_000]);
    expect(limiter.getMaxRequestsPerMinute()).toBe(2);
  });

  it('caps configured limit at the TMS hard ceiling of 30 req/min and isolates keys', async () => {
    let clock = 0;
    const limiter = new TmsRateLimiter({
      maxRequestsPerMinute: 99,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });

    expect(limiter.getMaxRequestsPerMinute()).toBe(30);
    await limiter.acquire('key-1');
    await limiter.acquire('key-2');
    const snap = limiter.getSnapshot();
    expect(snap.activeKeys).toBe(2);
    expect(snap.totalUsedInCurrentWindow).toBe(2);
    expect(JSON.stringify(snap)).not.toContain('key-1');
    expect(JSON.stringify(snap)).not.toContain('key-2');
  });
});

describe('TmsClient', () => {
  it('sends Authorization Bearer header and parses paginated NDR response without status', async () => {
    const { logger } = createCapturingLogger();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer secret-test-key');
      return jsonResponse({
        data: [
          {
            ndr_id: 'NDR1',
            awb: 'AWB1',
            brand: 'Wakefit',
            reason_code: 'CUSTOMER_NOT_REACHABLE',
            courier_remark: 'No answer',
            attempt_no: 1,
            attempted_at: '2026-12-23T10:00:00.000Z',
            payment_mode: 'COD',
            cod_amount: 399,
            customer: { name: 'Jane', phone: '9876543210', preferred_language: null },
            address: { line1: '12 Main Rd', city: 'Mumbai', pincode: '400013' },
            items: [{ sku: 'SKU1', name: 'Kurta', qty: 1 }],
          },
        ],
        page: 1,
        per_page: 50,
        total: 1,
        next_page: null,
      });
    });

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'secret-test-key',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      fetchImpl: fetchMock as typeof fetch,
    });

    const res = await client.listNdrs({ status: 'open', page: 1, perPage: 50 });
    expect(res.data).toHaveLength(1);
    expect(res.data[0]?.status).toBeUndefined();
    expect(res.next_page).toBeNull();
  });

  it('retries HTTP 429 honoring Retry-After and counts retries against the shared rate limiter', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const { logger, logs } = createCapturingLogger();
    const rateLimiter = new TmsRateLimiter({
      maxRequestsPerMinute: 25,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'RATE_LIMITED', message: 'Slow down' } }, 429, {
          'Retry-After': '3',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ pincode: '400013', valid: true, serviceable: true }, 200),
      );

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'super-secret-api-key-999',
      rateLimiter,
      logger,
      fetchImpl: fetchMock as typeof fetch,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      random: () => 0,
    });

    const result = await client.validatePincode('400013');
    expect(result.serviceable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps[0]).toBe(3000);
    // Both initial call and retry consumed the shared limiter window
    expect(rateLimiter.getSnapshot().totalUsedInCurrentWindow).toBe(2);
    expect(JSON.stringify(logs)).not.toContain('super-secret-api-key-999');
  });

  it('retries transient 500 errors with exponential backoff and succeeds', async () => {
    const delays: number[] = [];
    const { logger } = createCapturingLogger();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'INTERNAL', message: 'boom' } }, 500))
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'INTERNAL', message: 'boom' } }, 503))
      .mockResolvedValueOnce(jsonResponse({ pincode: '400013', valid: true, serviceable: true }, 200));

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      maxRetries: 3,
      retryBaseMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => 0,
      fetchImpl: fetchMock as typeof fetch,
    });

    const ok = await client.isPincodeServiceable('400013');
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it('does NOT retry permanent 4xx errors', async () => {
    const { logger } = createCapturingLogger();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: 'NOT_FOUND', message: 'No such shipment' } }, 404));

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      maxRetries: 3,
      fetchImpl: fetchMock as typeof fetch,
    });

    await expect(client.getShipment('MISSING')).rejects.toMatchObject({
      kind: 'not_found',
      statusCode: 404,
      retryable: false,
      outcomeUncertain: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('classifies write request timeout as outcomeUncertain=true', async () => {
    const { logger } = createCapturingLogger();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      timeoutMs: 30,
      maxRetries: 0,
      fetchImpl: fetchMock as typeof fetch,
    });

    await expect(
      client.scheduleReattempt(
        'AWB1',
        { date: '2026-12-25', slot: 'morning', note: 'test' },
        'idem-timeout-1',
      ),
    ).rejects.toMatchObject({
      kind: 'timeout',
      outcomeUncertain: true,
    });
  });

  it('rejects invalid 5-digit and valid-but-unserviceable 6-digit pincodes despite HTTP 200', async () => {
    const { logger } = createCapturingLogger();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ pincode: '40002', valid: false, serviceable: false }, 200))
      .mockResolvedValueOnce(jsonResponse({ pincode: '999999', valid: true, serviceable: false }, 200))
      .mockResolvedValueOnce(jsonResponse({ pincode: '400013', valid: true, serviceable: true }, 200));

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      fetchImpl: fetchMock as typeof fetch,
    });

    expect(await client.isPincodeServiceable('40002')).toBe(false);
    expect(await client.isPincodeServiceable('999999')).toBe(false);
    expect(await client.isPincodeServiceable('400013')).toBe(true);
  });

  it('throws schema_invalid on unexpected TMS response shape', async () => {
    const { logger } = createCapturingLogger();
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ unexpected: true }, 200));

    const client = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      fetchImpl: fetchMock as typeof fetch,
    });

    let caught: unknown;
    try {
      await client.getShipment('AWB1');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(TmsError);
    expect((caught as TmsError).kind).toBe('schema_invalid');
  });
});
