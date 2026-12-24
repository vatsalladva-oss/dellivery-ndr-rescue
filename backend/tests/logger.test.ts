import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { closeDatabase, openDatabase } from '../src/db';
import { createLogger, sanitizeString } from '../src/utils/logger';

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dellivery-logger-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Logger redaction and error handler safety', () => {
  it('redacts sensitive keys including API keys, phone numbers, addresses, pincodes, headers, and body', () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const logger = createLogger('info');

    logger.info('event', {
      api_key: 'super-secret-value',
      customer_phone: '9876543210',
      address_line1: 'Flat 302, Shanti Apartments',
      landmark: 'SBI ATM',
      pincode: '560038',
      customer_name: 'Test Person',
      headers: { authorization: 'Bearer abcdef123456' },
      body: { phone: '9876543210' },
      safe_field: 'ok',
    });

    expect(writeSpy).toHaveBeenCalledTimes(1);
    const output = String(writeSpy.mock.calls[0]?.[0] ?? '');
    const parsed = JSON.parse(output);

    expect(parsed.meta).toEqual({
      api_key: '[REDACTED]',
      customer_phone: '[REDACTED]',
      address_line1: '[REDACTED]',
      landmark: '[REDACTED]',
      pincode: '[REDACTED]',
      customer_name: '[REDACTED]',
      headers: '[REDACTED]',
      body: '[REDACTED]',
      safe_field: 'ok',
    });
    expect(output).not.toContain('super-secret-value');
    expect(output).not.toContain('9876543210');
    expect(output).not.toContain('Shanti Apartments');
    expect(output).not.toContain('560038');
  });

  it('scrubs Bearer tokens, secret assignments, and Indian phone numbers inside free text and Error messages', () => {
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const logger = createLogger('info');

    const err = new Error(
      'Upstream failed with Authorization Bearer mySecretToken123456 api_key=xyz987 call +91 9876543210',
    );
    logger.error('request failed for 9123456789', { error: err });

    const output = String(writeSpy.mock.calls[0]?.[0] ?? '');
    expect(output).not.toContain('mySecretToken123456');
    expect(output).not.toContain('xyz987');
    expect(output).not.toContain('9876543210');
    expect(output).not.toContain('9123456789');
    expect(output).toContain('Bearer [REDACTED]');
    expect(output).toContain('api_key=[REDACTED]');
    expect(output).toContain('[REDACTED_PHONE]');
  });

  it('handles circular references and BigInt safely without throwing', () => {
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const logger = createLogger('info');

    const circular: Record<string, unknown> = { count: BigInt(42) };
    circular.self = circular;

    expect(() => logger.info('circular_test', circular)).not.toThrow();
    const parsed = JSON.parse(String(writeSpy.mock.calls[0]?.[0] ?? '{}'));
    expect(parsed.meta.count).toBe('42');
    expect(parsed.meta.self).toBe('[CIRCULAR]');
  });

  it('keeps sanitizeString intact on non-sensitive text', () => {
    expect(sanitizeString('GET /health 200 ok')).toBe('GET /health 200 ok');
  });

  it('does not echo raw malformed JSON bodies or stack traces in error handler responses', async () => {
    const db = openDatabase(makeTempDbPath());
    const logger = createLogger('error');
    const app = createApp({ db, logger });

    try {
      const response = await request(app)
        .post('/health')
        .set('Content-Type', 'application/json')
        .send('{"phone":"9876543210", bad');

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON',
        },
      });
      expect(JSON.stringify(response.body)).not.toContain('9876543210');
      expect(JSON.stringify(response.body)).not.toContain('stack');
    } finally {
      closeDatabase(db);
    }
  });
});
