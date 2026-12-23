import { loadConfig } from '../config/env';
import { createLogger } from '../utils/logger';
import { closeDatabase, openDatabase } from './index';
import { runMigrations } from './migrate';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const db = openDatabase(config.resolvedDatabasePath);

try {
  const result = runMigrations(db);
  logger.info('Database migrations complete', {
    appliedCount: result.applied.length,
    skippedCount: result.skippedCount,
    appliedVersions: result.applied.map((m) => m.version),
  });
} finally {
  closeDatabase(db);
}
