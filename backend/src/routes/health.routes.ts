import { Router } from 'express';
import type Database from 'better-sqlite3';
import { checkDatabaseHealth, utcNowIso } from '../db';

export function createHealthRouter(db: Database.Database): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const dbHealth = checkDatabaseHealth(db);
    const statusCode = dbHealth.ok ? 200 : 503;

    res.status(statusCode).json({
      status: dbHealth.ok ? 'ok' : 'degraded',
      timestamp: utcNowIso(),
      database: {
        ok: dbHealth.ok,
        journal_mode: dbHealth.journalMode,
        foreign_keys_enabled: dbHealth.foreignKeysEnabled,
      },
    });
  });

  return router;
}
