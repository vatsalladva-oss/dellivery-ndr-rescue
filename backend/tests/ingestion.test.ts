import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { closeDatabase, openDatabase } from '../src/db';
import { runMigrations } from '../src/db/migrate';
import { TmsClient } from '../src/tms/client';
import { NdrIngestionService } from '../src/tms/ingestion.service';
import { TmsRateLimiter } from '../src/tms/rateLimiter';
import type { NdrEvent } from '../src/tms/types';
import type { Logger } from '../src/utils/logger';

function createSilentLogger(): Logger {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

function makeNdr(overrides: Partial<NdrEvent>): NdrEvent {
  return {
    ndr_id: overrides.ndr_id ?? 'NDR1',
    awb: overrides.awb ?? 'AWB1',
    brand: overrides.brand ?? 'Wakefit',
    reason_code: overrides.reason_code ?? 'CUSTOMER_NOT_REACHABLE',
    courier_remark: overrides.courier_remark ?? 'No answer',
    attempt_no: overrides.attempt_no ?? 1,
    attempted_at: overrides.attempted_at ?? '2026-12-23T10:00:00.000Z',
    payment_mode: overrides.payment_mode ?? 'COD',
    cod_amount: overrides.cod_amount ?? 499,
    customer: overrides.customer ?? {
      name: 'Test User',
      phone: '9000000001',
      preferred_language: null,
    },
    address: overrides.address ?? {
      line1: '10 Test Road',
      city: 'Mumbai',
      pincode: '400013',
    },
    items: overrides.items ?? [{ sku: 'SKU1', name: 'Kurta', qty: 1 }],
    ...(overrides.status !== undefined ? { status: overrides.status } : {}),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dellivery-ingest-'));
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

describe('NdrIngestionService', () => {
  it('follows next_page until null, stores null status when omitted, supports multi-NDR per AWB, and dedupes repeats', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const rateLimiter = new TmsRateLimiter({ maxRequestsPerMinute: 25 });
    const logger = createSilentLogger();

    const page1 = {
      data: [
        makeNdr({ ndr_id: 'NDR_1', awb: 'AWB_SHARED', attempt_no: 1 }),
        makeNdr({ ndr_id: 'NDR_2', awb: 'AWB_SHARED', attempt_no: 2 }),
      ],
      page: 1,
      per_page: 2,
      total: 3,
      next_page: 2,
    };
    const page2 = {
      data: [makeNdr({ ndr_id: 'NDR_3', awb: 'AWB_2', status: 'open' })],
      page: 2,
      per_page: 2,
      total: 3,
      next_page: null,
    };

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      return parsed.searchParams.get('page') === '2' ? jsonResponse(page2) : jsonResponse(page1);
    });

    const tmsClient = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter,
      logger,
      fetchImpl: fetchMock as typeof fetch,
    });

    const service = new NdrIngestionService({
      db,
      tmsClient,
      tenantId: 'tenant_a',
      logger,
      perPage: 2,
    });

    try {
      const run1 = await service.syncOpenNdrs();
      expect(run1.status).toBe('completed');
      expect(run1.pagesFetched).toBe(2);
      expect(run1.insertedCount).toBe(3);
      expect(run1.updatedCount).toBe(0);
      expect(run1.timelineEventsCreated).toBe(3);

      const ndr1 = db
        .prepare('SELECT tms_status FROM ndr_shipments WHERE tenant_id = ? AND ndr_id = ?')
        .get('tenant_a', 'NDR_1') as { tms_status: string | null };
      const ndr3 = db
        .prepare('SELECT tms_status FROM ndr_shipments WHERE tenant_id = ? AND ndr_id = ?')
        .get('tenant_a', 'NDR_3') as { tms_status: string | null };
      expect(ndr1.tms_status).toBeNull();
      expect(ndr3.tms_status).toBe('open');

      // Re-poll identical feed -> zero new rows, zero duplicate timeline events
      const run2 = await service.syncOpenNdrs();
      expect(run2.insertedCount).toBe(0);
      expect(run2.updatedCount).toBe(3);
      expect(run2.timelineEventsCreated).toBe(0);

      const counts = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM ndr_shipments WHERE tenant_id = 'tenant_a') AS ndrs,
             (SELECT COUNT(*) FROM shipment_timeline_events WHERE tenant_id = 'tenant_a') AS events`,
        )
        .get() as { ndrs: number; events: number };
      expect(counts).toEqual({ ndrs: 3, events: 3 });

      // Second tenant with the same ndr_id stays completely isolated
      const serviceB = new NdrIngestionService({
        db,
        tmsClient,
        tenantId: 'tenant_b',
        logger,
        perPage: 2,
      });
      const runB = await serviceB.syncOpenNdrs();
      expect(runB.insertedCount).toBe(3);
      const tenantBCount = db
        .prepare("SELECT COUNT(*) AS count FROM ndr_shipments WHERE tenant_id = 'tenant_b'")
        .get() as { count: number };
      expect(tenantBCount.count).toBe(3);
    } finally {
      closeDatabase(db);
    }
  });

  it('prevents overlapping polls and supports resuming after mid-run interruption', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const rateLimiter = new TmsRateLimiter({ maxRequestsPerMinute: 25 });
    const logger = createSilentLogger();

    let failPage2 = true;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      if (parsed.searchParams.get('page') === '1') {
        await new Promise((r) => setTimeout(r, 25));
        return jsonResponse({
          data: [makeNdr({ ndr_id: 'NDR_P1', awb: 'AWB_P1' })],
          page: 1,
          per_page: 1,
          total: 2,
          next_page: 2,
        });
      }
      if (failPage2) {
        return jsonResponse({ error: { code: 'INTERNAL', message: 'fail' } }, 500);
      }
      return jsonResponse({
        data: [makeNdr({ ndr_id: 'NDR_P2', awb: 'AWB_P2' })],
        page: 2,
        per_page: 1,
        total: 2,
        next_page: null,
      });
    });

    const tmsClient = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter,
      logger,
      maxRetries: 0,
      fetchImpl: fetchMock as typeof fetch,
    });

    const service = new NdrIngestionService({
      db,
      tmsClient,
      tenantId: 'tenant_a',
      logger,
      perPage: 1,
    });

    try {
      const [firstErr, secondErr] = await Promise.allSettled([
        service.syncOpenNdrs(),
        service.syncOpenNdrs(),
      ]);
      // Overlapping calls shared the exact same active run
      expect(firstErr.status).toBe('rejected');
      expect(secondErr.status).toBe('rejected');
      expect(service.getStatus().lastRun?.lastPageCompleted).toBe(1);
      expect(service.getStatus().lastRun?.nextPage).toBe(2);

      // Resume cleanly from page 2
      failPage2 = false;
      const resumed = await service.syncOpenNdrs({ startPage: 2 });
      expect(resumed.status).toBe('completed');
      expect(resumed.insertedCount).toBe(1);
      expect(service.getStatus().totalPersistedNdrs).toBe(2);
    } finally {
      closeDatabase(db);
    }
  });

  it('protects internal /api/ingestion endpoints with admin key', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const logger = createSilentLogger();
    const rateLimiter = new TmsRateLimiter({ maxRequestsPerMinute: 25 });
    const tmsClient = new TmsClient({
      baseUrl: 'https://tms.example.test',
      apiKey: 'k1',
      rateLimiter,
      logger,
      fetchImpl: vi.fn(async () =>
        jsonResponse({ data: [], page: 1, per_page: 50, total: 0, next_page: null }),
      ) as typeof fetch,
    });
    const ingestionService = new NdrIngestionService({
      db,
      tmsClient,
      tenantId: 'tenant_a',
      logger,
    });

    const appNoKey = createApp({ db, logger, ingestionService, rateLimiter });
    const appWithKey = createApp({
      db,
      logger,
      ingestionService,
      rateLimiter,
      ingestionAdminKey: 'admin-secret',
    });

    try {
      expect((await request(appNoKey).get('/api/ingestion/status')).status).toBe(503);
      expect((await request(appWithKey).get('/api/ingestion/status')).status).toBe(401);
      expect(
        (await request(appWithKey).get('/api/ingestion/status').set('x-admin-key', 'wrong')).status,
      ).toBe(401);

      const okRes = await request(appWithKey)
        .post('/api/ingestion/sync')
        .set('x-admin-key', 'admin-secret')
        .send({ start_page: 1, max_pages: 1 });
      expect(okRes.status).toBe(200);
      expect(okRes.body.result.status).toBe('completed');
    } finally {
      closeDatabase(db);
    }
  });
});
