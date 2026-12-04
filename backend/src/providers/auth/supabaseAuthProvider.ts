import {
  createClient,
  isAuthRetryableFetchError,
  type AuthError,
  type SupabaseClient,
} from '@supabase/supabase-js';
import { logger } from '../../config/logger.js';
import {
  BadRequestError,
  ConflictError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../utils/errors.js';
import type {
  AuthProvider,
  AuthSession,
  AuthUserIdentity,
  ProvisionEmployeeAuthInput,
  ResetEmployeePasswordInput,
  SignUpInput,
  SignUpResult,
} from '../interfaces.js';

function mapSupabaseAuthError(error: AuthError | null, action: string, fallbackMessage: string): never {
  if (!error) {
    throw new BadRequestError(fallbackMessage);
  }

  if (
    isAuthRetryableFetchError(error) ||
    error.status === 0 ||
    error.status === 502 ||
    error.status === 503 ||
    /fetch failed/i.test(error.message)
  ) {
    logger.error(
      { action, status: error.status, code: error.code, message: error.message },
      'Supabase Auth network or service failure',
    );
    throw new ServiceUnavailableError(
      'Authentication service is currently unavailable. Please verify Supabase configuration and connectivity.',
    );
  }

  logger.warn(
    { action, status: error.status, code: error.code, message: error.message },
    'Supabase Auth rejected request',
  );

  if (error.code === 'user_already_exists' || /already registered/i.test(error.message)) {
    throw new ConflictError(error.message);
  }

  throw new BadRequestError(error.message || fallbackMessage);
}

export class SupabaseAuthProvider implements AuthProvider {
  public readonly providerName = 'supabase';
  private readonly anonClient: SupabaseClient;
  private readonly adminClient: SupabaseClient | null;

  constructor(supabaseUrl: string, supabaseAnonKey: string, serviceRoleKey?: string) {
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new ServiceUnavailableError('Supabase authentication is not configured');
    }

    // Both legacy anon JWTs and modern sb_publishable_ keys work directly as Supabase API keys.
    // Never attempt to JWT-decode API keys.
    this.anonClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    this.adminClient = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  }

  async signUp(input: SignUpInput): Promise<SignUpResult> {
    const { data, error } = await this.anonClient.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        emailRedirectTo: input.emailRedirectTo,
        data: {
          full_name: input.fullName,
          phone: input.phone ?? null,
        },
      },
    });

    if (error || !data.user) {
      mapSupabaseAuthError(error, 'auth.signUp', 'Registration failed');
    }

    const session: AuthSession | null = data.session
      ? {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at,
        }
      : null;

    return {
      identity: {
        provider: this.providerName,
        providerUserId: data.user.id,
        email: data.user.email ?? input.email,
        emailVerified: Boolean(data.user.email_confirmed_at),
        fullName: input.fullName,
      },
      session,
      requiresEmailVerification: !data.session,
    };
  }

  async signIn(
    email: string,
    password: string,
  ): Promise<{ identity: AuthUserIdentity; session: AuthSession }> {
    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await this.anonClient.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (error) {
      if (
        isAuthRetryableFetchError(error) ||
        error.status === 0 ||
        error.status === 502 ||
        error.status === 503 ||
        /fetch failed/i.test(error.message)
      ) {
        mapSupabaseAuthError(error, 'auth.signIn', 'Authentication service unavailable');
      }
      throw new UnauthorizedError('Invalid email or password');
    }

    if (!data.user || !data.session) {
      throw new UnauthorizedError('Invalid email or password');
    }

    return {
      identity: {
        provider: this.providerName,
        providerUserId: data.user.id,
        email: (data.user.email ?? normalizedEmail).toLowerCase(),
        emailVerified: Boolean(data.user.email_confirmed_at),
        fullName: (data.user.user_metadata?.full_name as string | undefined) ?? undefined,
      },
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at,
      },
    };
  }

  async verifyToken(accessToken: string): Promise<AuthUserIdentity> {
    const { data, error } = await this.anonClient.auth.getUser(accessToken);
    if (error) {
      if (
        isAuthRetryableFetchError(error) ||
        error.status === 0 ||
        error.status === 502 ||
        error.status === 503 ||
        /fetch failed/i.test(error.message)
      ) {
        mapSupabaseAuthError(error, 'auth.verifyToken', 'Authentication service unavailable');
      }
      throw new UnauthorizedError('Invalid or expired authentication token');
    }
    if (!data.user) {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    return {
      provider: this.providerName,
      providerUserId: data.user.id,
      email: data.user.email ?? '',
      emailVerified: Boolean(data.user.email_confirmed_at),
      fullName: (data.user.user_metadata?.full_name as string | undefined) ?? undefined,
    };
  }

  async refreshSession(
    refreshToken: string,
  ): Promise<{ identity: AuthUserIdentity; session: AuthSession }> {
    const { data, error } = await this.anonClient.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.user || !data.session) {
      throw new UnauthorizedError('Session expired. Please log in again.');
    }

    return {
      identity: {
        provider: this.providerName,
        providerUserId: data.user.id,
        email: data.user.email ?? '',
        emailVerified: Boolean(data.user.email_confirmed_at),
        fullName: (data.user.user_metadata?.full_name as string | undefined) ?? undefined,
      },
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at,
      },
    };
  }

  async signOut(_accessToken: string): Promise<void> {
    if (this.adminClient) {
      await this.anonClient.auth.signOut().catch(() => undefined);
    }
  }

  async requestPasswordReset(email: string, redirectTo: string): Promise<void> {
    const { error } = await this.anonClient.auth.resetPasswordForEmail(email, {
      redirectTo,
    });
    if (error) {
      mapSupabaseAuthError(error, 'auth.requestPasswordReset', 'Unable to send reset email');
    }
  }

  async resetPassword(accessToken: string, newPassword: string): Promise<void> {
    const identity = await this.verifyToken(accessToken);
    if (!this.adminClient) {
      throw new ServiceUnavailableError('Password reset requires service role configuration');
    }
    const { error } = await this.adminClient.auth.admin.updateUserById(identity.providerUserId, {
      password: newPassword,
    });
    if (error) {
      mapSupabaseAuthError(error, 'auth.resetPassword', 'Unable to update password');
    }
  }

  async resendVerificationEmail(email: string, redirectTo?: string): Promise<void> {
    const { error } = await this.anonClient.auth.resend({
      type: 'signup',
      email,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    if (error) {
      mapSupabaseAuthError(error, 'auth.resendVerification', 'Unable to resend verification email');
    }
  }

  async inviteUserByEmail(email: string, fullName: string): Promise<AuthUserIdentity> {
    if (!this.adminClient) {
      throw new ServiceUnavailableError('Staff invitation requires Supabase service role key');
    }
    const { data, error } = await this.adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
    });
    if (error || !data.user) {
      mapSupabaseAuthError(error, 'auth.inviteUserByEmail', 'Unable to invite user');
    }
    return {
      provider: this.providerName,
      providerUserId: data.user.id,
      email: data.user.email ?? email,
      emailVerified: Boolean(data.user.email_confirmed_at),
      fullName,
    };
  }

  private async findAdminUserByEmail(email: string) {
    if (!this.adminClient) {
      throw new ServiceUnavailableError('Employee provisioning requires Supabase service role key');
    }
    const target = email.trim().toLowerCase();
    let page = 1;
    const perPage = 200;
    while (page <= 25) {
      const { data, error } = await this.adminClient.auth.admin.listUsers({ page, perPage });
      if (error) {
        mapSupabaseAuthError(error, 'auth.listUsers', 'Unable to verify existing auth account');
      }
      const match = data.users.find((u) => (u.email || '').toLowerCase() === target);
      if (match) return match;
      if (data.users.length < perPage) break;
      page += 1;
    }
    return null;
  }

  async provisionEmployeeUser(
    input: ProvisionEmployeeAuthInput,
  ): Promise<{ identity: AuthUserIdentity; createdNew: boolean }> {
    if (!this.adminClient) {
      throw new ServiceUnavailableError('Employee provisioning requires Supabase service role key');
    }
    const email = input.email.trim().toLowerCase();

    const existing = await this.findAdminUserByEmail(email);
    if (existing) {
      // If account already exists but was never confirmed/signed in and owner gave an initial temp password, complete activation
      if (!existing.last_sign_in_at && input.password) {
        const { data: updated, error: updateErr } = await this.adminClient.auth.admin.updateUserById(
          existing.id,
          {
            password: input.password,
            email_confirm: input.emailConfirm ?? true,
            user_metadata: {
              ...(existing.user_metadata ?? {}),
              full_name: input.fullName,
              ...(input.phone ? { phone: input.phone } : {}),
            },
          },
        );
        if (updateErr || !updated.user) {
          mapSupabaseAuthError(updateErr, 'auth.updateProvisionedEmployee', 'Unable to activate employee account');
        }
        return {
          createdNew: false,
          identity: {
            provider: this.providerName,
            providerUserId: updated.user.id,
            email: updated.user.email ?? email,
            emailVerified: Boolean(updated.user.email_confirmed_at),
            fullName: input.fullName,
          },
        };
      }

      return {
        createdNew: false,
        identity: {
          provider: this.providerName,
          providerUserId: existing.id,
          email: existing.email ?? email,
          emailVerified: Boolean(existing.email_confirmed_at),
          fullName: (existing.user_metadata?.full_name as string | undefined) || input.fullName,
        },
      };
    }

    if (input.password) {
      const { data, error } = await this.adminClient.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: input.emailConfirm ?? true,
        user_metadata: {
          full_name: input.fullName,
          ...(input.phone ? { phone: input.phone } : {}),
        },
      });
      if (error || !data.user) {
        mapSupabaseAuthError(error, 'auth.createEmployeeUser', 'Unable to create employee login account');
      }
      return {
        createdNew: true,
        identity: {
          provider: this.providerName,
          providerUserId: data.user.id,
          email: data.user.email ?? email,
          emailVerified: Boolean(data.user.email_confirmed_at),
          fullName: input.fullName,
        },
      };
    }

    const invited = await this.inviteUserByEmail(email, input.fullName);
    return { identity: invited, createdNew: true };
  }

  async resetEmployeePassword(input: ResetEmployeePasswordInput): Promise<AuthUserIdentity> {
    if (!this.adminClient) {
      throw new ServiceUnavailableError('Password reset requires Supabase service role key');
    }
    const email = input.email.trim().toLowerCase();
    let uid = input.providerUserId || null;

    if (!uid) {
      const existing = await this.findAdminUserByEmail(email);
      uid = existing?.id ?? null;
    }

    if (!uid) {
      const provisioned = await this.provisionEmployeeUser({
        email,
        fullName: input.fullName || email.split('@')[0],
        password: input.newPassword,
        emailConfirm: input.emailConfirm ?? true,
      });
      return provisioned.identity;
    }

    const { data, error } = await this.adminClient.auth.admin.updateUserById(uid, {
      password: input.newPassword,
      ...(input.emailConfirm ? { email_confirm: true } : {}),
    });
    if (error || !data.user) {
      mapSupabaseAuthError(error, 'auth.resetEmployeePassword', 'Unable to reset employee password');
    }

    return {
      provider: this.providerName,
      providerUserId: data.user.id,
      email: data.user.email ?? email,
      emailVerified: Boolean(data.user.email_confirmed_at),
      fullName: (data.user.user_metadata?.full_name as string | undefined) || input.fullName,
    };
  }

  async deleteUserByProviderId(providerUserId: string): Promise<void> {
    if (!this.adminClient) return;
    await this.adminClient.auth.admin.deleteUser(providerUserId).catch((err) => {
      logger.warn({ err, providerUserId }, 'Failed to rollback newly created Supabase Auth user');
    });
  }
}
