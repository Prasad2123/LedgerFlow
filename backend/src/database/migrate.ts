import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env, isPlaceholderValue } from '../config/env.js';
import { logger } from '../config/logger.js';
import { buildPgPoolConfig } from './pgConfig.js';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../../database/migrations');
const DEFAULT_SEEDS_DIR = path.resolve(__dirname, '../../../database/seeds');

export interface SqlRunner {
  query(sql: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export async function applyMigrations(runner: SqlRunner, migrationsDir?: string): Promise<string[]> {
  const dir = migrationsDir ?? DEFAULT_MIGRATIONS_DIR;

  await runner.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(dir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const appliedRes = await runner.query('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRes.rows.map((r) => String(r.version)));

  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = await fs.readFile(path.join(dir, file), 'utf8');
    await runner.query('BEGIN');
    try {
      await runner.query(sqlText);
      await runner.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await runner.query('COMMIT');
      newlyApplied.push(file);
    } catch (error) {
      await runner.query('ROLLBACK');
      throw error;
    }
  }

  return newlyApplied;
}

export async function applySeeds(runner: SqlRunner, seedsDir?: string): Promise<void> {
  const dir = seedsDir ?? DEFAULT_SEEDS_DIR;
  const files = (await fs.readdir(dir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  for (const file of files) {
    const sqlText = await fs.readFile(path.join(dir, file), 'utf8');
    await runner.query(sqlText);
  }
}

async function main(): Promise<void> {
  const primaryUrl = env.MIGRATION_DATABASE_URL || env.DATABASE_URL;
  if (isPlaceholderValue(primaryUrl)) {
    throw new Error(
      'DATABASE_URL or MIGRATION_DATABASE_URL is missing or still contains template placeholders in .env',
    );
  }

  let pool = new Pool(buildPgPoolConfig(primaryUrl));
  try {
    try {
      await pool.query('SELECT 1');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (env.MIGRATION_DATABASE_URL && env.DATABASE_URL && env.MIGRATION_DATABASE_URL !== env.DATABASE_URL && (code === '28P01' || code === 'ENOTFOUND')) {
        logger.warn({ code }, 'MIGRATION_DATABASE_URL failed; falling back cleanly to DATABASE_URL');
        await pool.end().catch(() => undefined);
        pool = new Pool(buildPgPoolConfig(env.DATABASE_URL));
      } else {
        throw err;
      }
    }
    const applied = await applyMigrations(pool);
    await applySeeds(pool);
    logger.info({ applied }, 'Database migrations and seeds completed');
  } finally {
    await pool.end();
  }
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isCliEntry) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
