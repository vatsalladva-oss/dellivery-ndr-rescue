import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, runInTransaction, utcNowIso } from '../src/db';
import { getAppliedMigrations, runMigrations } from '../src/db/migrate';

const EXPECTED_TABLES = [
  'brand_configurations',
  'ndr_shipments',
  'conversations',
  'messages',
  'shipment_timeline_events',
  'idempotency_keys',
  'tms_writeback_audit',
  'customer_opt_outs',
  'reminders',
  'llm_usage_logs',
  'schema_migrations',
];

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dellivery-db-'));
  tempDirs.push(dir);
  return path.join(dir, 'dellivery.db');
}

function insertSampleNdr(
  db: Database.Database,
  overrides?: Partial<{ tenant_id: string; ndr_id: string; awb: string; tms_status: string | null }>,
): number {
  const now = utcNowIso();
  const result = db
    .prepare(
      `INSERT INTO ndr_shipments (
        tenant_id, ndr_id, awb, brand, reason_code, courier_remark,
        attempt_no, attempted_at, payment_mode, cod_amount,
        customer_name, customer_phone, preferred_language,
        address_line1, landmark, city, pincode, items_json,
        tms_status, local_status, source, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )`,
    )
    .run(
      overrides?.tenant_id ?? 'tenant_a',
      overrides?.ndr_id ?? 'NDR0001',
      overrides?.awb ?? 'AWB1000',
      'Wakefit',
      'CUSTOMER_NOT_REACHABLE',
      'Phone switched off',
      1,
      now,
      'COD',
      499,
      'Test Customer',
      '9000000001',
      'en',
      '12 Test Street',
      null,
      'Mumbai',
      '400013',
      JSON.stringify([{ sku: 'SKU1', name: 'Item', qty: 1 }]),
      overrides?.tms_status ?? null,
      'open',
      'poll',
      now,
      now,
    );

  return Number(result.lastInsertRowid);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('SQLite database setup and schema invariants', () => {
  it('initializes with WAL mode, foreign keys enabled, and all expected tables', () => {
    const db = openDatabase(makeTempDbPath());

    try {
      runMigrations(db);

      expect(String(db.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1);

      const rows = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>;
      const tableNames = rows.map((row) => row.name);

      for (const expectedTable of EXPECTED_TABLES) {
        expect(tableNames).toContain(expectedTable);
      }
    } finally {
      closeDatabase(db);
    }
  });

  it('runs migrations repeatedly without errors or destroying existing data', () => {
    const db = openDatabase(makeTempDbPath());

    try {
      const firstRun = runMigrations(db);
      expect(firstRun.applied.map(m => m.version)).toEqual(expect.arrayContaining([1, 2]));
      expect(firstRun.skippedCount).toBe(0);

      insertSampleNdr(db, { ndr_id: 'NDR_KEEP_1', awb: 'AWB_KEEP_1' });

      const secondRun = runMigrations(db);
      expect(secondRun.applied.length).toBe(0);
      expect(secondRun.skippedCount).toBe(firstRun.applied.length);

      expect(getAppliedMigrations(db)).toEqual(firstRun.applied);
      const countRow = db.prepare('SELECT COUNT(*) AS count FROM ndr_shipments').get() as {
        count: number;
      };
      expect(countRow.count).toBe(1);
    } finally {
      closeDatabase(db);
    }
  });

  it('enforces foreign key constraints on child tables', () => {
    const db = openDatabase(makeTempDbPath());

    try {
      runMigrations(db);
      const now = utcNowIso();

      expect(() => {
        db.prepare(
          `INSERT INTO conversations (
            id, tenant_id, ndr_shipment_id, awb, channel, status,
            is_eval, started_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('conv_orphan', 'tenant_a', 999999, 'AWB999', 'whatsapp', 'active', 0, now, now, now);
      }).toThrow(/FOREIGN KEY constraint failed/i);

      expect(() => {
        db.prepare(
          `INSERT INTO messages (conversation_id, sender_role, text, created_at)
           VALUES (?, ?, ?, ?)`,
        ).run('missing_conv', 'customer', 'hello', now);
      }).toThrow(/FOREIGN KEY constraint failed/i);
    } finally {
      closeDatabase(db);
    }
  });

  it('allows multiple NDR events per AWB while enforcing tenant-scoped unique constraints', () => {
    const db = openDatabase(makeTempDbPath());

    try {
      runMigrations(db);
      const now = utcNowIso();

      // Same AWB, different ndr_id -> MUST succeed
      const id1 = insertSampleNdr(db, { tenant_id: 'tenant_a', ndr_id: 'NDR_1', awb: 'AWB_SHARED' });
      const id2 = insertSampleNdr(db, { tenant_id: 'tenant_a', ndr_id: 'NDR_2', awb: 'AWB_SHARED' });
      expect(id1).not.toBe(id2);

      // Same tenant + same ndr_id -> MUST fail
      expect(() => {
        insertSampleNdr(db, { tenant_id: 'tenant_a', ndr_id: 'NDR_1', awb: 'AWB_OTHER' });
      }).toThrow(/UNIQUE constraint failed/i);

      // Different tenant + same ndr_id -> MUST succeed (tenant scoped)
      const idOtherTenant = insertSampleNdr(db, {
        tenant_id: 'tenant_b',
        ndr_id: 'NDR_1',
        awb: 'AWB_SHARED',
      });
      expect(idOtherTenant).toBeGreaterThan(id2);

      // Idempotency keys unique per tenant
      db.prepare(
        `INSERT INTO idempotency_keys (
          tenant_id, idempotency_key, endpoint, awb, request_hash, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('tenant_a', 'key-1', '/v1/shipments/AWB_SHARED/reattempt', 'AWB_SHARED', 'hash1', 'pending', now, now);

      expect(() => {
        db.prepare(
          `INSERT INTO idempotency_keys (
            tenant_id, idempotency_key, endpoint, awb, request_hash, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('tenant_a', 'key-1', '/v1/shipments/AWB_SHARED/reattempt', 'AWB_SHARED', 'hash1', 'pending', now, now);
      }).toThrow(/UNIQUE constraint failed/i);

      // Customer opt-out unique per tenant + phone
      db.prepare(
        `INSERT INTO customer_opt_outs (tenant_id, customer_phone, awb, opted_out_at)
         VALUES (?, ?, ?, ?)`,
      ).run('tenant_a', '9000000001', 'AWB_SHARED', now);

      expect(() => {
        db.prepare(
          `INSERT INTO customer_opt_outs (tenant_id, customer_phone, awb, opted_out_at)
           VALUES (?, ?, ?, ?)`,
        ).run('tenant_a', '9000000001', 'AWB_OTHER', now);
      }).toThrow(/UNIQUE constraint failed/i);

      // Brand config unique per tenant + brand_name
      db.prepare(
        `INSERT INTO brand_configurations (tenant_id, brand_name, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
      ).run('tenant_a', 'Wakefit', now, now);

      expect(() => {
        db.prepare(
          `INSERT INTO brand_configurations (tenant_id, brand_name, created_at, updated_at)
           VALUES (?, ?, ?, ?)`,
        ).run('tenant_a', 'Wakefit', now, now);
      }).toThrow(/UNIQUE constraint failed/i);
    } finally {
      closeDatabase(db);
    }
  });

  it('rolls back atomic transactions on failure', () => {
    const db = openDatabase(makeTempDbPath());

    try {
      runMigrations(db);
      const now = utcNowIso();

      expect(() => {
        runInTransaction(db, () => {
          const ndrId = insertSampleNdr(db, { ndr_id: 'NDR_TX_1', awb: 'AWB_TX_1' });
          db.prepare(
            `INSERT INTO conversations (
              id, tenant_id, ndr_shipment_id, awb, channel, status,
              is_eval, started_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run('conv_tx_1', 'tenant_a', ndrId, 'AWB_TX_1', 'whatsapp', 'active', 0, now, now, now);

          throw new Error('Simulated mid-transaction failure');
        });
      }).toThrow('Simulated mid-transaction failure');

      const ndrCount = db.prepare('SELECT COUNT(*) AS count FROM ndr_shipments').get() as {
        count: number;
      };
      const convCount = db.prepare('SELECT COUNT(*) AS count FROM conversations').get() as {
        count: number;
      };
      expect(ndrCount.count).toBe(0);
      expect(convCount.count).toBe(0);
    } finally {
      closeDatabase(db);
    }
  });

  it('persists data accurately after closing and reopening the database file', () => {
    const dbPath = makeTempDbPath();
    const now = utcNowIso();

    const db1 = openDatabase(dbPath);
    runMigrations(db1);
    const ndrId = insertSampleNdr(db1, {
      ndr_id: 'NDR_PERSIST_1',
      awb: 'AWB_PERSIST_1',
      tms_status: null,
    });
    db1
      .prepare(
        `INSERT INTO conversations (
          id, tenant_id, ndr_shipment_id, awb, channel, status,
          is_eval, started_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('conv_persist_1', 'tenant_a', ndrId, 'AWB_PERSIST_1', 'whatsapp', 'active', 0, now, now, now);
    db1
      .prepare(
        `INSERT INTO messages (conversation_id, sender_role, text, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run('conv_persist_1', 'agent', 'Delivery update message', now);
    db1
      .prepare(
        `INSERT INTO llm_usage_logs (
          tenant_id, conversation_id, ndr_shipment_id, provider, model, purpose,
          input_tokens, output_tokens, cost_usd, cost_inr, latency_ms, pii_redacted, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('tenant_a', 'conv_persist_1', ndrId, 'test', 'test-model', 'eval', 100, 50, 0.001, 0.085, 120, 1, now);
    closeDatabase(db1);

    const db2 = openDatabase(dbPath);
    try {
      const migrationResult = runMigrations(db2);
      expect(migrationResult.applied).toHaveLength(0);
      expect(migrationResult.skippedCount).toBe(getAppliedMigrations(db2).length);

      const ndrRow = db2
        .prepare('SELECT ndr_id, awb, tms_status FROM ndr_shipments WHERE ndr_id = ?')
        .get('NDR_PERSIST_1') as { ndr_id: string; awb: string; tms_status: string | null } | undefined;
      expect(ndrRow).toEqual({
        ndr_id: 'NDR_PERSIST_1',
        awb: 'AWB_PERSIST_1',
        tms_status: null,
      });

      const msgRow = db2
        .prepare('SELECT text, sender_role FROM messages WHERE conversation_id = ?')
        .get('conv_persist_1') as { text: string; sender_role: string } | undefined;
      expect(msgRow).toEqual({
        text: 'Delivery update message',
        sender_role: 'agent',
      });

      const usageRow = db2
        .prepare('SELECT cost_inr, pii_redacted FROM llm_usage_logs WHERE conversation_id = ?')
        .get('conv_persist_1') as { cost_inr: number; pii_redacted: number } | undefined;
      expect(usageRow).toEqual({ cost_inr: 0.085, pii_redacted: 1 });
    } finally {
      closeDatabase(db2);
    }
  });
});
