import type { PoolConfig } from 'pg';

export type PgConnectionType = 'pooler' | 'direct' | 'local' | 'other';

export interface PgConnectionMetadata {
  host: string;
  port: number;
  user: string;
  database: string;
  connectionType: PgConnectionType;
  hasBracketWrappedPassword: boolean;
}

export function parsePgConnection(connectionString: string): {
  poolConfig: PoolConfig;
  meta: PgConnectionMetadata;
} {
  const trimmed = connectionString.trim();
  const schemeIdx = trimmed.indexOf('://');
  if (schemeIdx === -1) {
    throw new Error('Invalid PostgreSQL connection string');
  }

  const lastAt = trimmed.lastIndexOf('@');
  if (lastAt === -1) {
    return {
      poolConfig: {
        connectionString: trimmed,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      },
      meta: {
        host: 'unknown',
        port: 5432,
        user: 'unknown',
        database: 'postgres',
        connectionType: 'other',
        hasBracketWrappedPassword: false,
      },
    };
  }

  const authPart = trimmed.slice(schemeIdx + 3, lastAt);
  const colonIdx = authPart.indexOf(':');
  if (colonIdx === -1) {
    throw new Error('Invalid PostgreSQL connection string: missing credentials separator');
  }

  const rawUser = authPart.slice(0, colonIdx);
  const rawPassword = authPart.slice(colonIdx + 1);

  const safeDecode = (val: string): string => {
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const user = safeDecode(rawUser);
  const password = safeDecode(rawPassword);
  const hasBracketWrappedPassword = rawPassword.startsWith('[') && rawPassword.endsWith(']');

  const rest = trimmed.slice(lastAt + 1);
  const qIdx = rest.indexOf('?');
  const hostAndDb = qIdx === -1 ? rest : rest.slice(0, qIdx);
  const queryStr = qIdx === -1 ? '' : rest.slice(qIdx + 1);
  const queryParams = new URLSearchParams(queryStr);

  const slashIdx = hostAndDb.indexOf('/');
  const hostPort = slashIdx === -1 ? hostAndDb : hostAndDb.slice(0, slashIdx);
  const database = slashIdx === -1 ? 'postgres' : hostAndDb.slice(slashIdx + 1) || 'postgres';

  const lastColon = hostPort.lastIndexOf(':');
  const host = lastColon === -1 ? hostPort : hostPort.slice(0, lastColon);
  const port = lastColon === -1 ? 5432 : Number(hostPort.slice(lastColon + 1)) || 5432;

  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const connectionType: PgConnectionType = isLocalHost
    ? 'local'
    : host.includes('pooler.supabase.com')
      ? 'pooler'
      : host.startsWith('db.') && host.endsWith('.supabase.co')
        ? 'direct'
        : 'other';

  const sslMode = queryParams.get('sslmode');
  // Supabase Supavisor pooler uses an intermediate cert chain that triggers SELF_SIGNED_CERT_IN_CHAIN
  // under Node's default CA bundle unless rejectUnauthorized: false is used over TLS.
  const ssl =
    sslMode === 'disable' || (isLocalHost && !sslMode)
      ? false
      : { rejectUnauthorized: false };

  return {
    poolConfig: {
      host,
      port,
      user,
      password,
      database,
      ssl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 25000,
      keepAlive: true,
    },
    meta: {
      host,
      port,
      user,
      database,
      connectionType,
      hasBracketWrappedPassword,
    },
  };
}

export function buildPgPoolConfig(connectionString: string): PoolConfig {
  return parsePgConnection(connectionString).poolConfig;
}
