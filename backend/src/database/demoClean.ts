import { env, isPlaceholderValue } from '../config/env.js';
import { SupabaseAuthProvider } from '../providers/auth/supabaseAuthProvider.js';
import { PostgresDatabaseProvider } from '../providers/database/postgresDatabaseProvider.js';
import { cleanDemoData } from './demoManager.js';

async function main(): Promise<void> {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be configured to run demo cleanup');
  }
  const dbProvider = new PostgresDatabaseProvider(env.DATABASE_URL);
  const authProvider = new SupabaseAuthProvider(
    env.SUPABASE_URL,
    env.SUPABASE_ANON_KEY,
    isPlaceholderValue(env.SUPABASE_SERVICE_ROLE_KEY) ? undefined : env.SUPABASE_SERVICE_ROLE_KEY,
  );
  try {
    const result = await cleanDemoData(dbProvider, authProvider);
    console.log(JSON.stringify({ success: true, ...result }, null, 2));
  } finally {
    await dbProvider.close();
  }
}

main().catch((err) => {
  console.error('Demo cleanup failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
