import { createApp } from './app.js';
import { env, isPlaceholderValue } from './config/env.js';
import { logger } from './config/logger.js';
import { ensureSuperAdminSeeded } from './database/seedSuperAdmin.js';
import { SupabaseAuthProvider } from './providers/auth/supabaseAuthProvider.js';
import { PostgresDatabaseProvider } from './providers/database/postgresDatabaseProvider.js';
import { NoopNotificationProvider } from './providers/notification/noopNotificationProvider.js';
import { LocalStorageProvider } from './providers/storage/localStorageProvider.js';
import { SupabaseStorageProvider } from './providers/storage/supabaseStorageProvider.js';

function bootstrap(): void {
  if (isPlaceholderValue(env.DATABASE_URL)) {
    logger.error(
      'DATABASE_URL is missing or still contains template placeholders. Update root .env before starting the backend server.',
    );
    process.exit(1);
  }
  if (isPlaceholderValue(env.SUPABASE_URL) || isPlaceholderValue(env.SUPABASE_ANON_KEY)) {
    logger.error(
      'SUPABASE_URL and SUPABASE_ANON_KEY are missing or still contain template placeholders. Update root .env before starting the backend server.',
    );
    process.exit(1);
  }

  const dbProvider = new PostgresDatabaseProvider(env.DATABASE_URL);
  const authProvider = new SupabaseAuthProvider(
    env.SUPABASE_URL,
    env.SUPABASE_ANON_KEY,
    isPlaceholderValue(env.SUPABASE_SERVICE_ROLE_KEY) ? undefined : env.SUPABASE_SERVICE_ROLE_KEY,
  );

  const storageProvider =
    env.STORAGE_PROVIDER === 'supabase' &&
    !isPlaceholderValue(env.SUPABASE_URL) &&
    !isPlaceholderValue(env.SUPABASE_SERVICE_ROLE_KEY)
      ? new SupabaseStorageProvider(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
      : new LocalStorageProvider(env.LOCAL_STORAGE_DIR);

  const notificationProvider = new NoopNotificationProvider();

  const app = createApp({
    dbProvider,
    authProvider,
    storageProvider,
    notificationProvider,
  });

  ensureSuperAdminSeeded(dbProvider).catch((err) => {
    logger.warn({ err }, 'Failed to seed Platform Super Admin account on startup');
  });

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        emailVerificationRequired: env.AUTH_EMAIL_VERIFICATION_REQUIRED,
      },
      'LedgerFlow backend API started',
    );

    if (env.AUTH_PROVIDER === 'supabase' && !env.AUTH_EMAIL_VERIFICATION_REQUIRED) {
      fetch(`${env.SUPABASE_URL}/auth/v1/settings`, {
        headers: { apikey: env.SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(5000),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const settings = (await res.json()) as { mailer_autoconfirm?: boolean };
          if (settings.mailer_autoconfirm === false) {
            logger.warn(
              'AUTH_EMAIL_VERIFICATION_REQUIRED is false, but Supabase project Confirm email is enabled (mailer_autoconfirm=false). Disable Confirm email in Supabase Dashboard -> Authentication -> Sign In / Providers -> Email.',
            );
          }
        })
        .catch(() => undefined);
    }
  });

  const shutdown = async () => {
    logger.info('Shutting down backend server...');
    server.close(async () => {
      await dbProvider.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap();
