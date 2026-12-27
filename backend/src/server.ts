import {configurePrivacy,expireMessageText,requirePrivacyKey} from './privacy';
import { FirstOutreach } from './firstOutreach';
import { createRescueAgent } from './agent';
import { ConversationService } from './conversationService';
import { createConfiguredLlmProvider } from './agent/llmProvider';
import { WriteBackService } from './tms/writeback.service';
import type { OpsOptions } from './routes/ops';
import { createApp } from './app';
import { loadConfig } from './config/env';
import { closeDatabase, openDatabase } from './db';
import { runMigrations } from './db/migrate';
import { TmsClient } from './tms/client';
import { NdrIngestionService } from './tms/ingestion.service';
import { TmsRateLimiter } from './tms/rateLimiter';
import { createLogger } from './utils/logger';

function main(): void {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = openDatabase(config.resolvedDatabasePath);

  if(config.NODE_ENV==='production'&&!config.DATA_ENCRYPTION_KEY)throw Error('Production requires DATA_ENCRYPTION_KEY');
  if(config.DATA_ENCRYPTION_KEY){
    if(config.DATA_ENCRYPTION_KEY===config.EVAL_ENCRYPTION_KEY)throw Error('Use separate keys');
    configurePrivacy(db,config.DATA_ENCRYPTION_KEY);
  }
  requirePrivacyKey(db);
  const migrationResult = runMigrations(db);
  expireMessageText(db,config.MESSAGE_RETENTION_DAYS);
  logger.info('database_initialized', {
    journalMode: db.pragma('journal_mode', { simple: true }),
    foreignKeysEnabled: db.pragma('foreign_keys', { simple: true }) === 1,
    appliedMigrations: migrationResult.applied.length,
    skippedMigrations: migrationResult.skippedCount,
  });

  const rateLimiter = new TmsRateLimiter({
    maxRequestsPerMinute: config.TMS_RATE_LIMIT_PER_MINUTE,
  });

  let ops: OpsOptions | undefined;
  let reminderTimer: NodeJS.Timeout | undefined;
  let ingestionService: NdrIngestionService | undefined;
  if (config.TMS_API_KEY && config.TMS_TENANT_ID) {
    const tmsClient = new TmsClient({
      baseUrl: config.TMS_BASE_URL,
      apiKey: config.TMS_API_KEY,
      rateLimiter,
      logger,
      timeoutMs: config.TMS_TIMEOUT_MS,
      maxRetries: config.TMS_MAX_RETRIES,
      retryBaseMs: config.TMS_RETRY_BASE_MS,
    });
    const agent = createRescueAgent(db,config,tmsClient,logger);
    if (config.OPS_PASSWORD) ops={agent,writer:new WriteBackService({db,tmsClient,logger}),password:config.OPS_PASSWORD};
    agent.store.recoverInterrupted();
    const outreach=new FirstOutreach(agent.store);
    // Local messages only. Channel delivery and evaluator routes are separate phases.
    reminderTimer = setInterval(() => {
      try {
        outreach.drain();
        agent.store.runDue();
      } catch {
        logger.error('agent_reminder_processing_failed', {});
      }
    }, 30_000);
    reminderTimer.unref();
    ingestionService = new NdrIngestionService({
      db,
      tmsClient,
      tenantId: config.TMS_TENANT_ID,
      logger,
      outreach,
      perPage: 50,
      pollIntervalMs: Math.min(config.TMS_POLL_INTERVAL_MS, 15 * 60_000),
    });
  }

  const conversations = new ConversationService(db,{
    baseUrl: config.TMS_BASE_URL,
    ttlMinutes:config.EVAL_TTL_MINUTES,
    encryptionKey: config.EVAL_ENCRYPTION_KEY,
    timeoutMs: config.TMS_TIMEOUT_MS,
    maxRetries: config.TMS_MAX_RETRIES,
    retryBaseMs: config.TMS_RETRY_BASE_MS,
    provider: createConfiguredLlmProvider(config),
    rateLimiter, logger,
  });
  conversations.recoverInterrupted();

  const app = createApp({
    conversations,
    ops,
    db,
    logger,
    ingestionService,
    rateLimiter,
    evalRpm:config.EVAL_REQUESTS_PER_MINUTE,
    ingestionAdminKey: config.INGESTION_ADMIN_KEY,
  });

  const server = app.listen(config.PORT, config.BIND_HOST, () => {
    if(config.TMS_POLL_ENABLED)ingestionService?.startPolling();
    logger.info('server_started', {
      port: config.PORT,
      env: config.NODE_ENV,
      tmsConfigured: Boolean(ingestionService),
      rateLimitPerMinute: rateLimiter.getMaxRequestsPerMinute(),
    });
  });

  const shutdown = (signal: string): void => {
    logger.info('shutdown_initiated', { signal });
    clearInterval(reminderTimer);
    const drained=ingestionService?.shutdown();
    server.close(async () => {
      await drained;
      closeDatabase(db);
      logger.info('shutdown_complete');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
