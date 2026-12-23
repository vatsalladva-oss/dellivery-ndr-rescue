import { createApp } from './app';
import { loadConfig } from './config/env';
import { closeDatabase, openDatabase } from './db';
import { runMigrations } from './db/migrate';
import { createLogger } from './utils/logger';

function main(): void {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = openDatabase(config.resolvedDatabasePath);

  const migrationResult = runMigrations(db);
  logger.info('database_initialized', {
    journalMode: db.pragma('journal_mode', { simple: true }),
    foreignKeysEnabled: db.pragma('foreign_keys', { simple: true }) === 1,
    appliedMigrations: migrationResult.applied.length,
    skippedMigrations: migrationResult.skippedCount,
  });

  const app = createApp({ db, logger });
  const server = app.listen(config.PORT, () => {
    logger.info('server_started', {
      port: config.PORT,
      env: config.NODE_ENV,
      tmsConfigured: Boolean(config.TMS_API_KEY),
    });
  });

  const shutdown = (signal: string): void => {
    logger.info('shutdown_initiated', { signal });
    server.close(() => {
      closeDatabase(db);
      logger.info('shutdown_complete');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
