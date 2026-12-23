import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export interface DatabaseHealth {
  ok: boolean;
  journalMode: string;
  foreignKeysEnabled: boolean;
  error?: string;
}

export function utcNowIso(): string {
  return new Date().toISOString();
}

export function openDatabase(databasePath: string): Database.Database {
  if (databasePath !== ':memory:') {
    const dir = path.dirname(databasePath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(databasePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');

  return db;
}

export function runInTransaction<T>(db: Database.Database, fn: () => T): T {
  const transaction = db.transaction(fn);
  return transaction();
}

export function checkDatabaseHealth(db: Database.Database): DatabaseHealth {
  try {
    const ping = db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    const journalRow = db.pragma('journal_mode', { simple: true }) as string;
    const fkRow = db.pragma('foreign_keys', { simple: true }) as number;

    return {
      ok: ping?.ok === 1,
      journalMode: String(journalRow).toLowerCase(),
      foreignKeysEnabled: fkRow === 1,
    };
  } catch (err) {
    return {
      ok: false,
      journalMode: 'unknown',
      foreignKeysEnabled: false,
      error: err instanceof Error ? err.message : 'Database connectivity check failed',
    };
  }
}

export function closeDatabase(db: Database.Database): void {
  if (db.open) {
    db.close();
  }
}
