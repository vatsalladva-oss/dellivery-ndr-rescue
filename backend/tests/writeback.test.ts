import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeDatabase, openDatabase, utcNowIso } from '../src/db';
import { runMigrations } from '../src/db/migrate';
import { TmsClient } from '../src/tms/client';
import { TmsRateLimiter } from '../src/tms/rateLimiter';
import { WriteBackService } from '../src/tms/writeback.service';
import type { Logger } from '../src/utils/logger';

function createSilentLogger(): Logger {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function insertNdr(db: Database.Database, tenantId: string, ndrId: string, awb: string): number {
  const now = utcNowIso();
  const res = db
    .prepare(
      `INSERT INTO ndr_shipments (
        tenant_id, ndr_id, awb, brand, reason_code, courier_remark,
        attempt_no, attempted_at, payment_mode, cod_amount,
        customer_name, customer_phone, preferred_language,
        address_line1, landmark, city, pincode, items_json,
        tms_status, local_status, source, created_at, updated_at
      ) VALUES (?, ?, ?, 'Wakefit', 'CUSTOMER_NOT_REACHABLE', 'No answer', 1, ?, 'COD', 399, 'User', '9000000001', 'en', '12 Main St', NULL, 'Mumbai', '400013', '[]', NULL, 'open', 'poll', ?, ?)`,
    )
    .run(tenantId, ndrId, awb, now, now, now);
  return Number(res.lastInsertRowid);
}

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dellivery-wb-'));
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

describe('WriteBackService idempotency & reconciliation', () => {
  it('prevents duplicate concurrent writes and persists only one idempotency key and audit row', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const ndrId = insertNdr(db, 'tenant_a', 'NDR1', 'AWB1');
    const logger = createSilentLogger();

    const sentKeys: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      sentKeys.push(headers['Idempotency-Key'] ?? '');
      await new Promise((r) => setTimeout(r, 30));
      return jsonResponse({
        awb: 'AWB1',
        status: 'REATTEMPT_SCHEDULED',
        next_attempt: { date: '2026-12-25', slot: 'evening' },
        address: { line1: '12 Main St', city: 'Mumbai', pincode: '400013' },
        payment_mode: 'COD',
        payment_link: null,
        opted_out: false,
      });
    });

    const tmsClient = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      fetchImpl: fetchMock as typeof fetch,
    });
    const service = new WriteBackService({ db, tmsClient, logger });

    try {
      const payload = { date: '2026-12-25', slot: 'evening' as const, note: 'evening please' };
      const [r1, r2] = await Promise.all([
        service.execute({ tenantId: 'tenant_a', ndrShipmentId: ndrId, awb: 'AWB1', actionType: 'reattempt', payload }),
        service.execute({ tenantId: 'tenant_a', ndrShipmentId: ndrId, awb: 'AWB1', actionType: 'reattempt', payload }),
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sentKeys).toHaveLength(1);
      expect(r1.idempotencyKey).toBe(r2.idempotencyKey);
      expect([r1.status, r2.status].sort()).toEqual(['already_succeeded', 'succeeded']);

      const counts = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM idempotency_keys) AS keys,
             (SELECT COUNT(*) FROM tms_writeback_audit) AS audits`,
        )
        .get() as { keys: number; audits: number };
      expect(counts).toEqual({ keys: 1, audits: 1 });
    } finally {
      closeDatabase(db);
    }
  });

  it('reconciles a lost response after a successful TMS write via GET /v1/shipments/{awb}', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const ndrId = insertNdr(db, 'tenant_a', 'NDR1', 'AWB_LOST');
    const logger = createSilentLogger();

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const err = new Error('Socket hang up');
        throw err;
      }
      if (String(url).includes('/v1/shipments/AWB_LOST')) {
        return jsonResponse({
          awb: 'AWB_LOST',
          brand: 'Wakefit',
          status: 'REATTEMPT_SCHEDULED',
          payment_mode: 'COD',
          cod_amount: 399,
          address: { line1: '12 Main St', city: 'Mumbai', pincode: '400013' },
          next_attempt: { date: '2026-12-25', slot: 'morning' },
          opted_out: false,
          timeline: [],
        });
      }
      return jsonResponse({}, 404);
    });

    const tmsClient = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
      logger,
      maxRetries: 0,
      fetchImpl: fetchMock as typeof fetch,
    });
    const service = new WriteBackService({ db, tmsClient, logger });

    try {
      const result = await service.execute({
        tenantId: 'tenant_a',
        ndrShipmentId: ndrId,
        awb: 'AWB_LOST',
        actionType: 'reattempt',
        payload: { date: '2026-12-25', slot: 'morning', note: 'call first' },
      });

      expect(result.status).toBe('reconciled');
      const audit = db
        .prepare('SELECT status FROM tms_writeback_audit WHERE id = ?')
        .get(result.auditId) as { status: string };
      expect(audit.status).toBe('succeeded');
      const ndr = db
        .prepare('SELECT local_status, tms_status FROM ndr_shipments WHERE id = ?')
        .get(ndrId) as { local_status: string; tms_status: string };
      expect(ndr).toEqual({ local_status: 'rescued', tms_status: 'REATTEMPT_SCHEDULED' });
    } finally {
      closeDatabase(db);
    }
  });

  it('escalates unverifiable uncertain writes to dead_letter and reuses exact same idempotency key after restart', async () => {
    const dbPath = makeTempDbPath();
    const logger = createSilentLogger();
    const sentKeys: string[] = [];

    // First process: POST returns 500 and GET reconciliation fails -> must escalate, NOT create a new key
    const db1 = openDatabase(dbPath);
    runMigrations(db1);
    const ndrId = insertNdr(db1, 'tenant_a', 'NDR1', 'AWB_RESTART');

    const fetch1 = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sentKeys.push((init.headers as Record<string, string>)['Idempotency-Key'] ?? '');
        return jsonResponse({ error: { code: 'INTERNAL', message: 'flaky' } }, 500);
      }
      return jsonResponse({ error: { code: 'INTERNAL', message: 'down' } }, 503);
    });

    const service1 = new WriteBackService({
      db: db1,
      tmsClient: new TmsClient({
        baseUrl: 'https://tms.example.test',
        apiKey: 'k1',
        rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
        logger,
        maxRetries: 0,
        fetchImpl: fetch1 as typeof fetch,
      }),
      logger,
    });

    const res1 = await service1.execute({
      tenantId: 'tenant_a',
      ndrShipmentId: ndrId,
      awb: 'AWB_RESTART',
      actionType: 'reattempt',
      payload: { date: '2026-12-25', slot: 'afternoon', note: 'retry safe' },
    });
    expect(res1.status).toBe('escalated_human_review');
    closeDatabase(db1);

    // Simulated restart: reopen DB and retry same action -> MUST reuse exact same key
    const db2 = openDatabase(dbPath);
    const fetch2 = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sentKeys.push((init?.headers as Record<string, string>)['Idempotency-Key'] ?? '');
      return jsonResponse(
        {
          awb: 'AWB_RESTART',
          status: 'REATTEMPT_SCHEDULED',
          next_attempt: { date: '2026-12-25', slot: 'afternoon' },
          address: { line1: '12 Main St', city: 'Mumbai', pincode: '400013' },
          payment_mode: 'COD',
          payment_link: null,
          opted_out: false,
        },
        200,
        { 'idempotent-replay': 'true' },
      );
    });

    const service2 = new WriteBackService({
      db: db2,
      tmsClient: new TmsClient({
        baseUrl: 'https://tms.example.test',
        apiKey: 'k1',
        rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
        logger,
        maxRetries: 0,
        fetchImpl: fetch2 as typeof fetch,
      }),
      logger,
    });

    try {
      const res2 = await service2.execute({
        tenantId: 'tenant_a',
        ndrShipmentId: ndrId,
        awb: 'AWB_RESTART',
        actionType: 'reattempt',
        payload: { date: '2026-12-25', slot: 'afternoon', note: 'retry safe' },
      });
      expect(res2.status).toBe('succeeded');
      expect(res2.idempotentReplay).toBe(true);
      expect(sentKeys).toHaveLength(2);
      expect(sentKeys[0]).toBe(sentKeys[1]);
      expect(res2.idempotencyKey).toBe(res1.idempotencyKey);

      const countRow = db2.prepare('SELECT COUNT(*) AS count FROM idempotency_keys').get() as {
        count: number;
      };
      expect(countRow.count).toBe(1);
    } finally {
      closeDatabase(db2);
    }
  });

  it('rejects address update for unserviceable pincode without calling write endpoint', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const ndrId = insertNdr(db, 'tenant_a', 'NDR1', 'AWB_PIN');
    const logger = createSilentLogger();

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('/v1/pincodes/999999')) {
        return jsonResponse({ pincode: '999999', valid: true, serviceable: false }, 200);
      }
      throw new Error('Unexpected write request');
    });

    const service = new WriteBackService({
      db,
      tmsClient: new TmsClient({
        baseUrl: 'https://tms.example.test',
        apiKey: 'k1',
        rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
        logger,
        fetchImpl: fetchMock as typeof fetch,
      }),
      logger,
    });

    try {
      await expect(
        service.execute({
          tenantId: 'tenant_a',
          ndrShipmentId: ndrId,
          awb: 'AWB_PIN',
          actionType: 'address_update',
          payload: { line1: 'Flat 1', landmark: 'Park', city: 'Mumbai', pincode: '999999' },
        }),
      ).rejects.toMatchObject({ kind: 'validation', retryable: false });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const countRow = db.prepare('SELECT COUNT(*) AS count FROM tms_writeback_audit').get() as {
        count: number;
      };
      expect(countRow.count).toBe(0);
    } finally {
      closeDatabase(db);
    }
  });

  it('records customer_opt_outs synced flag on opt_out write-back', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const ndrId = insertNdr(db, 'tenant_a', 'NDR1', 'AWB_STOP');
    const logger = createSilentLogger();

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        awb: 'AWB_STOP',
        status: 'NDR',
        next_attempt: null,
        address: { line1: '12 Main St', city: 'Mumbai', pincode: '400013' },
        payment_mode: 'COD',
        payment_link: null,
        opted_out: true,
      }),
    );

    const service = new WriteBackService({
      db,
      tmsClient: new TmsClient({
        baseUrl: 'https://tms.example.test',
        apiKey: 'k1',
        rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 25 }),
        logger,
        fetchImpl: fetchMock as typeof fetch,
      }),
      logger,
    });

    try {
      const res = await service.execute({
        tenantId: 'tenant_a',
        ndrShipmentId: ndrId,
        awb: 'AWB_STOP',
        actionType: 'opt_out',
        payload: {},
      });
      expect(res.status).toBe('succeeded');

      const optOut = db
        .prepare('SELECT tms_synced FROM customer_opt_outs WHERE tenant_id = ? AND customer_phone = ?')
        .get('tenant_a', '9000000001') as { tms_synced: number };
      expect(optOut.tms_synced).toBe(1);
    } finally {
      closeDatabase(db);
    }
  });
});
