import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { isPlaceholderValue, parseEnvConfig } from '../config/env.js';
import { buildPgPoolConfig, parsePgConnection } from '../database/pgConfig.js';
import { SupabaseAuthProvider } from '../providers/auth/supabaseAuthProvider.js';
import type { DatabaseProvider } from '../providers/interfaces.js';
import { NoopNotificationProvider } from '../providers/notification/noopNotificationProvider.js';
import { LocalStorageProvider } from '../providers/storage/localStorageProvider.js';
import { decodeEncryptionKey } from '../utils/crypto.js';
import { ServiceUnavailableError } from '../utils/errors.js';

describe('Supabase Configuration, Pool Parsing & Error Mapping', () => {
  it('detects template placeholder values in environment variables', () => {
    expect(isPlaceholderValue('')).toBe(true);
    expect(isPlaceholderValue('https://your-project.supabase.co')).toBe(true);
    expect(isPlaceholderValue('your-supabase-anon-key')).toBe(true);
    expect(isPlaceholderValue('your-supabase-service-role-key')).toBe(true);
    expect(
      isPlaceholderValue('postgresql://postgres:your-password@db.your-project.supabase.co:5432/postgres'),
    ).toBe(true);
    expect(isPlaceholderValue('https://xyzcompany.supabase.co')).toBe(false);
    expect(isPlaceholderValue('sb_publishable_abc123')).toBe(false);
  });

  it('parses PostgreSQL connection URIs safely with special password characters (@ # % ? / : [ ])', () => {
    const cfg = buildPgPoolConfig(
      'postgresql://postgres.projref:pass@word#1?2/3:4@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
    );
    expect(cfg.host).toBe('aws-0-ap-northeast-1.pooler.supabase.com');
    expect(cfg.port).toBe(5432);
    expect(cfg.user).toBe('postgres.projref');
    expect(cfg.password).toBe('pass@word#1?2/3:4');
    expect(cfg.database).toBe('postgres');
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });

    const encoded = buildPgPoolConfig(
      'postgresql://postgres.projref:p%40ss%23w%3Fo%2Fr%3Ad%251@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
    );
    expect(encoded.password).toBe('p@ss#w?o/r:d%1');

    const bracketed = parsePgConnection(
      'postgresql://postgres.projref:[mypass]@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
    );
    expect(bracketed.meta.connectionType).toBe('pooler');
    expect(bracketed.meta.hasBracketWrappedPassword).toBe(true);
  });

  it('decodes 64-char hex APP_ENCRYPTION_KEY to exactly 32 bytes', () => {
    const buf = decodeEncryptionKey('a'.repeat(64));
    expect(buf.length).toBe(32);
  });

  it('initializes with modern sb_publishable_ and sb_secret_ keys without JWT decoding', () => {
    expect(
      () =>
        new SupabaseAuthProvider(
          'https://invalid.localhost',
          'sb_publishable_test_key',
          'sb_secret_test_key',
        ),
    ).not.toThrow();
  });

  it('maps unreachable Supabase Auth fetch failures to 503 ServiceUnavailableError', async () => {
    const provider = new SupabaseAuthProvider(
      'https://nonexistent.invalid',
      'sb_publishable_test_key',
    );

    await expect(
      provider.signUp({
        email: 'user@example.com',
        password: 'Password123!',
        fullName: 'Test User',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it('reports 503 on /health and /health/ready and aborts /auth/register before calling Supabase when DB is down', async () => {
    const fakeDb: DatabaseProvider = {
      db: {} as never,
      transaction: vi.fn(),
      withTenant: vi.fn(),
      healthCheck: vi.fn().mockResolvedValue(false),
      close: vi.fn(),
    };
    const fakeAuth = {
      providerName: 'test-auth',
      signUp: vi.fn(),
      signIn: vi.fn(),
      verifyToken: vi.fn(),
      refreshSession: vi.fn(),
      signOut: vi.fn(),
      requestPasswordReset: vi.fn(),
      resetPassword: vi.fn(),
      resendVerificationEmail: vi.fn(),
    };

    const app = createApp({
      dbProvider: fakeDb,
      authProvider: fakeAuth,
      storageProvider: new LocalStorageProvider('./uploads'),
      notificationProvider: new NoopNotificationProvider(),
    });

    const health = await request(app).get('/api/v1/health/ready');
    expect(health.status).toBe(503);
    expect(health.body.data.database).toBe('disconnected');

    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Test User',
      email: 'test@gmail.com',
      password: 'Password123!',
    });
    expect(reg.status).toBe(503);
    expect(reg.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(reg.body.error.requestId).toBeTruthy();
    expect(fakeAuth.signUp).not.toHaveBeenCalled();
  });

  it('enforces safe AUTH_EMAIL_VERIFICATION_REQUIRED defaults and rejects false in production', () => {
    const devCfg = parseEnvConfig({ NODE_ENV: 'development' });
    expect(devCfg.AUTH_EMAIL_VERIFICATION_REQUIRED).toBe(false);

    const prodCfg = parseEnvConfig({ NODE_ENV: 'production' });
    expect(prodCfg.AUTH_EMAIL_VERIFICATION_REQUIRED).toBe(true);

    expect(() =>
      parseEnvConfig({ NODE_ENV: 'production', AUTH_EMAIL_VERIFICATION_REQUIRED: 'false' }),
    ).toThrow(/Unsafe configuration/);
  });

  it('exposes /auth/config, disables resend-verification in dev mode, and flags missing Supabase session mismatch', async () => {
    const fakeDb: DatabaseProvider = {
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            select: () => ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: 'user-1', phone: null, emailVerified: true }],
                }),
              }),
            }),
            update: () => ({ set: () => ({ where: async () => undefined }) }),
            insert: () => ({ values: () => ({ onConflictDoUpdate: async () => undefined }) }),
          }),
      } as never,
      transaction: async (fn) =>
        fn({
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [{ id: 'user-1', phone: null, emailVerified: true }],
              }),
            }),
          }),
          update: () => ({ set: () => ({ where: async () => undefined }) }),
          insert: () => ({ values: () => ({ onConflictDoUpdate: async () => undefined }) }),
        } as never),
      withTenant: vi.fn(),
      healthCheck: vi.fn().mockResolvedValue(true),
      close: vi.fn(),
    };
    const fakeAuth = {
      providerName: 'supabase',
      signUp: vi.fn().mockResolvedValue({
        identity: {
          provider: 'supabase',
          providerUserId: 'sup-1',
          email: 'devtest@gmail.com',
          emailVerified: false,
        },
        session: null,
        requiresEmailVerification: true,
      }),
      signIn: vi.fn(),
      verifyToken: vi.fn(),
      refreshSession: vi.fn(),
      signOut: vi.fn(),
      requestPasswordReset: vi.fn(),
      resetPassword: vi.fn(),
      resendVerificationEmail: vi.fn(),
    };

    const app = createApp({
      dbProvider: fakeDb,
      authProvider: fakeAuth,
      storageProvider: new LocalStorageProvider('./uploads'),
      notificationProvider: new NoopNotificationProvider(),
    });

    const cfgRes = await request(app).get('/api/v1/auth/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.emailVerificationRequired).toBe(false);

    const resendRes = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'devtest@gmail.com' });
    expect(resendRes.status).toBe(404);

    const mismatchReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Dev Tester',
      email: 'devtest@gmail.com',
      password: 'Password123!',
    });
    expect(mismatchReg.status).toBe(503);
    expect(mismatchReg.body.error.code).toBe('SUPABASE_CONFIRM_EMAIL_ENABLED');
  });
});
