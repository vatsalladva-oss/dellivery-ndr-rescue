import { sandboxOrigin } from '../tms/origin';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  EVAL_TTL_MINUTES: z.coerce.number().int().min(1).max(10080).default(1440),
  EVAL_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(120),
  DATA_ENCRYPTION_KEY: z.string().optional(),
  MESSAGE_RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).default(0),
  OUTBOUND_MESSAGING: z.literal('disabled').default('disabled'),
  WEB_CONCURRENCY: z.coerce.number().refine(n=>n===1).default(1),
  BIND_HOST: z.enum(['127.0.0.1','0.0.0.0']).default('127.0.0.1'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_PATH: z.string().min(1).default('./data/dellivery.db'),
  TMS_BASE_URL: z
    .string()
    .url()
    .default(sandboxOrigin).refine(value=>value===sandboxOrigin||value===sandboxOrigin+'/', 'Unapproved TMS origin'),
  EVAL_ENCRYPTION_KEY: z.string().optional(),
  TMS_API_KEY: z.string().optional(),
  TMS_TENANT_ID: z.string().optional(),
  TMS_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(30).default(25),
  TMS_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(10000),
  TMS_MAX_RETRIES: z.coerce.number().int().min(0).max(8).default(3),
  TMS_RETRY_BASE_MS: z.coerce.number().int().min(50).max(10000).default(500),
  TMS_POLL_ENABLED:z.enum(['true','false']).default('false').transform(x=>x==='true'),
  TMS_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).max(3600000).default(300000),
  INGESTION_ADMIN_KEY: z.string().optional(),
  LLM_PROVIDER: z.enum(['', 'disabled', 'openai', 'openai-compatible']).optional(),
  LLM_BASE_URL: z.string().url().optional(),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
  LLM_MAX_RETRIES: z.coerce.number().int().min(0).max(5).optional(),
  LLM_INPUT_COST_PER_1M_USD: z.coerce.number().nonnegative().optional(),
  LLM_OUTPUT_COST_PER_1M_USD: z.coerce.number().nonnegative().optional(),
  AGENT_REMINDER_MINUTES: z.coerce.number().int().positive().default(30),
  LLM_MODEL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  GEMINI_FREE_ONLY: z.enum(['YES','NO']).default('YES'),
  GEMINI_BILLING_DISABLED: z.enum(['YES','NO']).default('NO'),
  USD_TO_INR_RATE: z.coerce.number().positive().default(85),
  WHATSAPP_WEBHOOK_SECRET: z.string().optional(),
  TMS_WEBHOOK_SECRET: z.string().optional(),
  OPS_PASSWORD: z.string().min(16).max(256).optional(),
  OPS_SESSION_SECRET: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema> & {
  resolvedDatabasePath: string;
};

export function loadConfig(overrides?: NodeJS.ProcessEnv): AppConfig {
  if (!overrides) {
    dotenv.config({ path: path.join(BACKEND_ROOT, '.env') });
  }
  const sourceEnv = overrides ?? process.env;
  const parsed = envSchema.safeParse(sourceEnv);

  if (!parsed.success) {
    const issueSummary = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issueSummary}`);
  }

  const resolvedDatabasePath = path.isAbsolute(parsed.data.DATABASE_PATH)
    ? parsed.data.DATABASE_PATH
    : path.resolve(BACKEND_ROOT, parsed.data.DATABASE_PATH);

  return {
    ...parsed.data,
    resolvedDatabasePath,
  };
}
