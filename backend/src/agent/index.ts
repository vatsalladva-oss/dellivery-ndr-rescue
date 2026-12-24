import type Database from 'better-sqlite3';
import type { AppConfig } from '../config/env';
import type { TmsClient } from '../tms/client';
import { WriteBackService } from '../tms/writeback.service';
import type { Logger } from '../utils/logger';
import { RescueAgent } from './agent';
import { createConfiguredLlmProvider } from './llmProvider';
import { ConversationStore } from './store';

export function createRescueAgent(db: Database.Database, config: AppConfig, tmsClient: TmsClient, logger: Logger) {
  if (!config.TMS_TENANT_ID) throw new Error('Agent requires a tenant');
  return new RescueAgent(new ConversationStore(db,config.TMS_TENANT_ID,undefined,config.AGENT_REMINDER_MINUTES * 60_000),{
    provider:createConfiguredLlmProvider(config),
    writer:new WriteBackService({ db,tmsClient,logger }),
  });
}
