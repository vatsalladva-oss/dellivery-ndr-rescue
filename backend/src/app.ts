import express, { type Express } from 'express';
import type Database from 'better-sqlite3';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRequestLogger } from './middleware/requestLogger';
import { createHealthRouter } from './routes/health.routes';
import type { Logger } from './utils/logger';

export interface AppDependencies {
  db: Database.Database;
  logger: Logger;
}

export function createApp({ db, logger }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(createRequestLogger(logger));

  app.use('/health', createHealthRouter(db));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
