import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { closeDatabase, openDatabase } from '../src/db';
import { runMigrations } from '../src/db/migrate';
import type { Logger } from '../src/utils/logger';

function createSilentLogger(): Logger {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dellivery-health-'));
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

describe('GET /health', () => {
  it('returns 200 with healthy database connectivity, WAL mode, and foreign keys enabled', async () => {
    const db = openDatabase(makeTempDbPath());
    runMigrations(db);
    const app = createApp({ db, logger: createSilentLogger() });

    try {
      const response = await request(app).get('/health');

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('ok');
      expect(typeof response.body.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
      expect(response.body.database).toEqual({
        ok: true,
        journal_mode: 'wal',
        foreign_keys_enabled: true,
      });
    } finally {
      closeDatabase(db);
    }
  });

  it('returns 503 degraded when the database connection is closed', async () => {
    const db = openDatabase(makeTempDbPath());
    const app = createApp({ db, logger: createSilentLogger() });
    closeDatabase(db);

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.database.ok).toBe(false);
  });

  it('returns 404 JSON envelope for unknown routes', async () => {
    const db = openDatabase(makeTempDbPath());
    const app = createApp({ db, logger: createSilentLogger() });

    try {
      const response = await request(app).get('/does-not-exist');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found',
        },
      });
    } finally {
      closeDatabase(db);
    }
  });
});
