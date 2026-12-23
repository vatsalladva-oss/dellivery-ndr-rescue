import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_PATH: z.string().min(1).default('./data/dellivery.db'),
  TMS_BASE_URL: z
    .string()
    .url()
    .default('https://d2fx6o52qv8n2b.cloudfront.net'),
  TMS_API_KEY: z.string().optional(),
  TMS_TENANT_ID: z.string().optional(),
  LLM_PROVIDER: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  USD_TO_INR_RATE: z.coerce.number().positive().default(85),
  WHATSAPP_WEBHOOK_SECRET: z.string().optional(),
  TMS_WEBHOOK_SECRET: z.string().optional(),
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
