import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { createApp } from '../app.js';
import { applyMigrations, applySeeds, type SqlRunner } from '../database/migrate.js';
import * as schema from '../database/schema.js';
import type {
  AppDb,
  AuthProvider,
  AuthSession,
  AuthUserIdentity,
  DatabaseProvider,
  SignUpInput,
  SignUpResult,
} from '../providers/interfaces.js';
import { NoopNotificationProvider } from '../providers/notification/noopNotificationProvider.js';
import { LocalStorageProvider } from '../providers/storage/localStorageProvider.js';
import { BadRequestError, UnauthorizedError } from '../utils/errors.js';

export class PgliteDatabaseProvider implements DatabaseProvider {
  public readonly client: PGlite;
  public readonly db: AppDb;

  constructor() {
    this.client = new PGlite();
    this.db = drizzle(this.client, { schema }) as unknown as AppDb;
  }

  async migrateAndSeed(): Promise<void> {
    const runner: SqlRunner = {
      query: async (sqlText: string, params?: unknown[]) => {
        if (!params || params.length === 0) {
          const res = await this.client.exec(sqlText);
          const last = res[res.length - 1];
          return { rows: (last?.rows ?? []) as Array<Record<string, unknown>> };
        }
        const res = await this.client.query(sqlText, params);
        return { rows: res.rows as Array<Record<string, unknown>> };
      },
    };
    const migrationsDir = path.resolve(process.cwd(), '../database/migrations');
    const seedsDir = path.resolve(process.cwd(), '../database/seeds');
    await applyMigrations(runner, migrationsDir);
    await applySeeds(runner, seedsDir);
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

  async healthCheck(): Promise<boolean> {
    await this.client.query('SELECT 1');
    return true;
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

interface StoredTestUser {
  id: string;
  email: string;
  password: string;
  fullName: string;
  emailVerified: boolean;
}

export class InMemoryAuthProvider implements AuthProvider {
  public readonly providerName = 'test-auth';
  private usersByEmail = new Map<string, StoredTestUser>();
  private tokens = new Map<string, StoredTestUser>();
  private refreshTokens = new Map<string, StoredTestUser>();

  async signUp(input: SignUpInput): Promise<SignUpResult> {
    const email = input.email.toLowerCase();
    if (this.usersByEmail.has(email)) {
      throw new BadRequestError('User already registered');
    }
    const user: StoredTestUser = {
      id: crypto.randomUUID(),
      email,
      password: input.password,
      fullName: input.fullName,
      emailVerified: true,
    };
    this.usersByEmail.set(email, user);
    const session = this.issueSession(user);
    return {
      identity: {
        provider: this.providerName,
        providerUserId: user.id,
        email: user.email,
        emailVerified: true,
        fullName: user.fullName,
      },
      session,
      requiresEmailVerification: false,
    };
  }

  async signIn(
    email: string,
    password: string,
  ): Promise<{ identity: AuthUserIdentity; session: AuthSession }> {
    const user = this.usersByEmail.get(email.toLowerCase());
    if (!user || user.password !== password) {
      throw new UnauthorizedError('Invalid email or password');
    }
    return {
      identity: {
        provider: this.providerName,
        providerUserId: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        fullName: user.fullName,
      },
      session: this.issueSession(user),
    };
  }

  async verifyToken(accessToken: string): Promise<AuthUserIdentity> {
    const user = this.tokens.get(accessToken);
    if (!user) {
      throw new UnauthorizedError('Invalid or expired token');
    }
    return {
      provider: this.providerName,
      providerUserId: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      fullName: user.fullName,
    };
  }

  async refreshSession(
    refreshToken: string,
  ): Promise<{ identity: AuthUserIdentity; session: AuthSession }> {
    const user = this.refreshTokens.get(refreshToken);
    if (!user) throw new UnauthorizedError('Invalid refresh token');
    return {
      identity: {
        provider: this.providerName,
        providerUserId: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        fullName: user.fullName,
      },
      session: this.issueSession(user),
    };
  }

  async signOut(accessToken: string): Promise<void> {
    this.tokens.delete(accessToken);
  }

  async requestPasswordReset(): Promise<void> {}

  async resetPassword(accessToken: string, newPassword: string): Promise<void> {
    const user = this.tokens.get(accessToken);
    if (!user) throw new UnauthorizedError('Invalid token');
    user.password = newPassword;
  }

  async resendVerificationEmail(): Promise<void> {}

  async inviteUserByEmail(email: string, fullName: string): Promise<AuthUserIdentity> {
    const normalized = email.toLowerCase();
    let user = this.usersByEmail.get(normalized);
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email: normalized,
        password: 'TempPassword123!',
        fullName,
        emailVerified: true,
      };
      this.usersByEmail.set(normalized, user);
    }
    return {
      provider: this.providerName,
      providerUserId: user.id,
      email: user.email,
      emailVerified: true,
      fullName: user.fullName,
    };
  }

  async provisionEmployeeUser(input: {
    email: string;
    fullName: string;
    password?: string;
    emailConfirm?: boolean;
  }): Promise<{ identity: AuthUserIdentity; createdNew: boolean }> {
    const normalized = input.email.toLowerCase();
    let user = this.usersByEmail.get(normalized);
    let createdNew = false;
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email: normalized,
        password: input.password || 'TempPassword123!',
        fullName: input.fullName,
        emailVerified: input.emailConfirm ?? true,
      };
      this.usersByEmail.set(normalized, user);
      createdNew = true;
    }
    return {
      createdNew,
      identity: {
        provider: this.providerName,
        providerUserId: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        fullName: user.fullName,
      },
    };
  }

  async resetEmployeePassword(input: {
    providerUserId?: string | null;
    email: string;
    fullName?: string;
    newPassword: string;
  }): Promise<AuthUserIdentity> {
    const normalized = input.email.toLowerCase();
    let user = this.usersByEmail.get(normalized);
    if (!user) {
      user = {
        id: input.providerUserId || crypto.randomUUID(),
        email: normalized,
        password: input.newPassword,
        fullName: input.fullName || normalized.split('@')[0],
        emailVerified: true,
      };
      this.usersByEmail.set(normalized, user);
    } else {
      user.password = input.newPassword;
    }
    return {
      provider: this.providerName,
      providerUserId: user.id,
      email: user.email,
      emailVerified: true,
      fullName: user.fullName,
    };
  }

  async deleteUserByProviderId(providerUserId: string): Promise<void> {
    for (const [email, user] of this.usersByEmail.entries()) {
      if (user.id === providerUserId) {
        this.usersByEmail.delete(email);
      }
    }
  }

  private issueSession(user: StoredTestUser): AuthSession {
    const accessToken = `test-access-${crypto.randomUUID()}`;
    const refreshToken = `test-refresh-${crypto.randomUUID()}`;
    this.tokens.set(accessToken, user);
    this.refreshTokens.set(refreshToken, user);
    return { accessToken, refreshToken };
  }
}

export async function createTestContext() {
  const dbProvider = new PgliteDatabaseProvider();
  await dbProvider.migrateAndSeed();
  const authProvider = new InMemoryAuthProvider();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ledgerflow-test-'));
  const storageProvider = new LocalStorageProvider(tmpDir);
  const notificationProvider = new NoopNotificationProvider();

  const app = createApp({
    dbProvider,
    authProvider,
    storageProvider,
    notificationProvider,
  });

  return {
    app,
    dbProvider,
    authProvider,
    cleanup: async () => {
      await dbProvider.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}
