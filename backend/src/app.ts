import express, { type Express } from 'express';
import type Database from 'better-sqlite3';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRequestLogger } from './middleware/requestLogger';
import { conversationRouter } from './routes/conversation.routes';
import type { ConversationService } from './conversationService';
import { createHealthRouter } from './routes/health.routes';
import { createIngestionRouter } from './routes/ingestion.routes';
import type { NdrIngestionService } from './tms/ingestion.service';
import type { TmsRateLimiter } from './tms/rateLimiter';
import type { Logger } from './utils/logger';

export interface AppDependencies {
  db: Database.Database;
  logger: Logger;
  conversations?: ConversationService;
  ingestionService?: NdrIngestionService;
  rateLimiter?: TmsRateLimiter;
  ingestionAdminKey?: string;
}

export function createApp({
  db,
  logger,
  ingestionService,
  conversations,
  rateLimiter,
  ingestionAdminKey,
}: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(createRequestLogger(logger));

  app.use('/health', createHealthRouter(db));

  if (conversations) {
    app.use('/api/eval',conversationRouter(conversations));
    app.use('/api/chat',conversationRouter(conversations,true));
  }

  if (ingestionService && rateLimiter) {
    app.use(
      '/api/ingestion',
      createIngestionRouter({
        ingestionService,
        rateLimiter,
        adminKey: ingestionAdminKey,
      }),
    );
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
