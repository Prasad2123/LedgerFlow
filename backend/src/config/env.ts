import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRootEnv = path.resolve(__dirname, '../../../.env');

dotenv.config({ path: workspaceRootEnv });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().optional().default(''),
  BACKEND_URL: z.string().url().default('http://localhost:5000'),
  DATABASE_URL: z.string().optional().default(''),
  MIGRATION_DATABASE_URL: z.string().optional().default(''),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  JWT_SECRET: z.string().default('dev-only-jwt-secret-change-in-production-32chars'),
  APP_ENCRYPTION_KEY: z.string().default('dev-only-encryption-key-change-me-32b'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  AUTH_EMAIL_VERIFICATION_REQUIRED: z.enum(['true', 'false']).optional(),
  DEMO_DATA_ENABLED: z.enum(['true', 'false']).optional(),
  DEMO_SEED_PASSWORD: z.string().optional().default(''),
  PUBLIC_CONTACT_EMAIL: z.string().optional().default(''),
  PUBLIC_CONTACT_PHONE: z.string().optional().default(''),
  PUBLIC_CONTACT_LOCATION: z.string().optional().default(''),
  AUTH_PROVIDER: z.enum(['supabase', 'local']).default('supabase'),
  STORAGE_PROVIDER: z.enum(['supabase', 'local']).default('supabase'),
  NOTIFICATION_PROVIDER: z.enum(['noop']).default('noop'),
  LOCAL_STORAGE_DIR: z.string().default('./uploads'),
});

export type EnvConfig = Omit<
  z.infer<typeof envSchema>,
  'AUTH_EMAIL_VERIFICATION_REQUIRED' | 'DEMO_DATA_ENABLED'
> & {
  AUTH_EMAIL_VERIFICATION_REQUIRED: boolean;
  DEMO_DATA_ENABLED: boolean;
};

export function parseEnvConfig(rawEnv: NodeJS.ProcessEnv): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
    throw new Error('Invalid environment configuration');
  }

  const data = parsed.data;
  const emailVerificationRequired =
    data.AUTH_EMAIL_VERIFICATION_REQUIRED !== undefined
      ? data.AUTH_EMAIL_VERIFICATION_REQUIRED === 'true'
      : data.NODE_ENV === 'production';
  const demoDataEnabled = data.DEMO_DATA_ENABLED === 'true';

  if (data.NODE_ENV === 'production' && !emailVerificationRequired) {
    throw new Error(
      'Unsafe configuration: AUTH_EMAIL_VERIFICATION_REQUIRED cannot be false in production',
    );
  }

  if (data.NODE_ENV === 'production' && demoDataEnabled) {
    throw new Error('Unsafe configuration: DEMO_DATA_ENABLED cannot be true in production');
  }

  return {
    ...data,
    AUTH_EMAIL_VERIFICATION_REQUIRED: emailVerificationRequired,
    DEMO_DATA_ENABLED: demoDataEnabled,
  };
}

export function loadEnv(): EnvConfig {
  return parseEnvConfig(process.env);
}

export function isPlaceholderValue(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.includes('your-project.supabase.co') ||
    trimmed.includes('your-supabase-anon-key') ||
    trimmed.includes('your-supabase-service-role-key') ||
    trimmed.includes('your-password@')
  );
}

export const env = loadEnv();
