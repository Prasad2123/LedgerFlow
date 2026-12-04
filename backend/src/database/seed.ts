import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { applySeeds } from './migrate.js';

const { Pool } = pg;

async function main(): Promise<void> {
  const dbUrl = env.MIGRATION_DATABASE_URL || env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('DATABASE_URL or MIGRATION_DATABASE_URL must be set to run seeds');
  }
  const pool = new Pool({ connectionString: dbUrl });
  try {
    await applySeeds(pool);
    logger.info('Database seeds completed');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});

