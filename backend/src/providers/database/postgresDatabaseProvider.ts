import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { logger } from '../../config/logger.js';
import { parsePgConnection, type PgConnectionMetadata } from '../../database/pgConfig.js';
import * as schema from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../interfaces.js';

const { Pool } = pg;

function classifyPgError(code: string | undefined): string {
  if (code === '28P01' || code === '28000') return 'AUTH_FAILED';
  if (code === 'SELF_SIGNED_CERT_IN_CHAIN' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
    return 'TLS_ERROR';
  }
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'EHOSTUNREACH') {
    return 'NETWORK_ERROR';
  }
  return 'DATABASE_ERROR';
}

export class PostgresDatabaseProvider implements DatabaseProvider {
  private readonly pool: pg.Pool;
  private readonly meta: PgConnectionMetadata;
  public readonly db: AppDb;

  constructor(connectionString: string) {
    if (!connectionString) {
      throw new Error('DATABASE_URL is required to initialize PostgresDatabaseProvider');
    }
    const parsed = parsePgConnection(connectionString);
    this.meta = parsed.meta;

    if (this.meta.hasBracketWrappedPassword) {
      logger.warn(
        {
          connectionType: this.meta.connectionType,
          host: this.meta.host,
          port: this.meta.port,
        },
        'DATABASE_URL password starts with "[" and ends with "]". Remove template square brackets around the password in .env if copied from Supabase Connect.',
      );
    }

    this.pool = new Pool(parsed.poolConfig);
    this.db = drizzle(this.pool, { schema });
  }

  async transaction<T>(fn: (tx: AppDb) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => fn(tx as unknown as AppDb));
  }

  async withTenant<T>(organizationId: string, fn: (tx: AppDb) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_organization_id', ${organizationId}, true)`);
      return fn(tx as unknown as AppDb);
    });
  }

  async healthCheck(diagnosticId?: string): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1 AS connection_test');
      return true;
    } catch (err) {
      const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
      const pgCode =
        typeof errObj.code === 'string'
          ? errObj.code
          : typeof errObj.errno === 'string'
            ? errObj.errno
            : 'UNKNOWN';
      const safeMessage = err instanceof Error ? err.message : 'Database health check failed';

      logger.error(
        {
          diagnosticId: diagnosticId || 'healthcheck',
          errorCategory: classifyPgError(pgCode),
          pgCode,
          message: safeMessage,
          connectionType: this.meta.connectionType,
          host: this.meta.host,
          port: this.meta.port,
          database: this.meta.database,
          user: this.meta.user,
          hasBracketWrappedPassword: this.meta.hasBracketWrappedPassword,
        },
        'Database health check failed',
      );
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
