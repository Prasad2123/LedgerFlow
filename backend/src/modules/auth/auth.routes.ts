import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { authIdentities, organizationMemberships, organizations, users } from '../../database/schema.js';
import {
  ACCESS_TOKEN_COOKIE,
  createAuthenticateMiddleware,
  ORG_ID_COOKIE,
  REFRESH_TOKEN_COOKIE,
} from '../../middleware/authenticate.js';
import { authRateLimiter } from '../../middleware/rateLimiters.js';
import { createResolveOrganizationMiddleware } from '../../middleware/resolveOrganization.js';
import { validateBody } from '../../middleware/validate.js';
import type { AuthProvider, AuthSession, DatabaseProvider } from '../../providers/interfaces.js';
import { getCookieBaseOptions } from '../../utils/cookies.js';
import { AppError, BadRequestError, ForbiddenError, NotFoundError, ServiceUnavailableError, UnauthorizedError } from '../../utils/errors.js';
import { signPlatformAdminTokens, verifyPlatformAdminToken } from '../../utils/platformAdminJwt.js';
import { onboardingSchema, OrganizationService } from '../organizations/organization.service.js';

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().min(6).max(30).optional().or(z.literal('')),
});

const loginSchema = z
  .object({
    email: z.string().trim().optional(),
    identifier: z.string().trim().optional(),
    organizationName: z.string().trim().max(200).optional(),
    password: z.string().min(1, 'Password is required'),
  })
  .superRefine((data, ctx) => {
    const rawId = (data.identifier || data.email || '').trim();
    if (!rawId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Enter your email address or employee ID',
      });
      return;
    }
    if (rawId.includes('@')) {
      const check = z.string().email().safeParse(rawId);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'Enter a valid email address',
        });
      }
    } else if (!/^[A-Za-z0-9_-]{2,40}$/.test(rawId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Enter a valid email address or Employee ID (e.g. EMP-0002)',
      });
    }
  });

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
});

const resetPasswordSchema = z.object({
  accessToken: z.string().min(1).optional(),
  newPassword: z.string().min(8).max(128),
});

const resendVerificationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
});

const switchOrgSchema = z.object({
  organizationId: z.string().uuid(),
});

function setSessionCookies(res: Response, session: AuthSession, orgId?: string): void {
  const cookieOpts = getCookieBaseOptions();
  res.cookie(ACCESS_TOKEN_COOKIE, session.accessToken, {
    ...cookieOpts,
    maxAge: 1000 * 60 * 60 * 24,
  });
  res.cookie(REFRESH_TOKEN_COOKIE, session.refreshToken, {
    ...cookieOpts,
    maxAge: 1000 * 60 * 60 * 24 * 30,
  });
  if (orgId) {
    res.cookie(ORG_ID_COOKIE, orgId, {
      ...cookieOpts,
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
  }
}

function clearSessionCookies(res: Response): void {
  const cookieOpts = getCookieBaseOptions();
  res.clearCookie(ACCESS_TOKEN_COOKIE, cookieOpts);
  res.clearCookie(REFRESH_TOKEN_COOKIE, cookieOpts);
  res.clearCookie(ORG_ID_COOKIE, cookieOpts);
}

export function createAuthRouter(authProvider: AuthProvider, dbProvider: DatabaseProvider): Router {
  const router = Router();
  const orgService = new OrganizationService(dbProvider, authProvider);
  const authenticate = createAuthenticateMiddleware(authProvider, dbProvider);
  const resolveOrganization = createResolveOrganizationMiddleware(dbProvider);

  router.get('/config', (_req: Request, res: Response) => {
    res.json({
      success: true,
      data: {
        emailVerificationRequired: env.AUTH_EMAIL_VERIFICATION_REQUIRED,
        authProvider: authProvider.providerName,
      },
    });
  });

  router.post(
    '/register',
    authRateLimiter,
    validateBody(registerSchema),
    async (req: Request, res: Response, next) => {
      try {
        const dbReady = await dbProvider.healthCheck(req.requestId);
        if (!dbReady) {
          logger.error(
            { requestId: req.requestId, path: '/auth/register' },
            'Registration aborted because PostgreSQL database is unavailable',
          );
          throw new ServiceUnavailableError(
            'Database service is currently unavailable. Please verify database connectivity and try again.',
          );
        }

        const { email, password, fullName, phone } = req.body;
        const result = await authProvider.signUp({
          email: email.toLowerCase(),
          password,
          fullName,
          phone: phone || undefined,
          emailRedirectTo: env.AUTH_EMAIL_VERIFICATION_REQUIRED
            ? `${env.FRONTEND_URL}/verify-email`
            : undefined,
        });

        const userId = await dbProvider.transaction(async (tx) => {
          const existing = await tx
            .select()
            .from(users)
            .where(eq(users.email, result.identity.email.toLowerCase()))
            .limit(1);

          let resolvedUserId: string;
          if (existing.length > 0) {
            resolvedUserId = existing[0].id;
            await tx
              .update(users)
              .set({
                fullName,
                phone: phone || existing[0].phone,
                emailVerified: result.identity.emailVerified || existing[0].emailVerified,
                updatedAt: new Date(),
              })
              .where(eq(users.id, resolvedUserId));
          } else {
            const [inserted] = await tx
              .insert(users)
              .values({
                email: result.identity.email.toLowerCase(),
                fullName,
                phone: phone || null,
                emailVerified: result.identity.emailVerified,
              })
              .returning();
            resolvedUserId = inserted.id;
          }

          await tx
            .insert(authIdentities)
            .values({
              userId: resolvedUserId,
              provider: result.identity.provider,
              providerUserId: result.identity.providerUserId,
            })
            .onConflictDoUpdate({
              target: [authIdentities.userId, authIdentities.provider],
              set: { providerUserId: result.identity.providerUserId },
            });

          return resolvedUserId;
        });

        if (!env.AUTH_EMAIL_VERIFICATION_REQUIRED && !result.session) {
          logger.error(
            { requestId: req.requestId, provider: result.identity.provider },
            'Development auth mode requires an immediate signup session, but Supabase returned no session because Confirm email is enabled',
          );
          throw new AppError(
            503,
            'SUPABASE_CONFIRM_EMAIL_ENABLED',
            'Account was created, but Supabase did not return an active session because "Confirm email" is enabled in your Supabase project settings.',
          );
        }

        const memberships = await orgService.getUserMemberships(userId);

        logger.info(
          {
            requestId: req.requestId,
            provider: result.identity.provider,
            emailVerificationRequired: env.AUTH_EMAIL_VERIFICATION_REQUIRED,
            hasSession: Boolean(result.session),
          },
          'User registered successfully',
        );

        if (result.session) {
          setSessionCookies(res, result.session, memberships[0]?.organizationId);
        }

        res.status(201).json({
          success: true,
          data: {
            requiresEmailVerification: env.AUTH_EMAIL_VERIFICATION_REQUIRED
              ? result.requiresEmailVerification
              : false,
            authenticated: Boolean(result.session),
            requiresOnboarding: memberships.length === 0,
            email: result.identity.email,
            user: {
              id: userId,
              email: result.identity.email,
              fullName,
              emailVerified: result.identity.emailVerified,
            },
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/login',
    authRateLimiter,
    validateBody(loginSchema),
    async (req: Request, res: Response, next) => {
      try {
        const rawIdentifier = String(req.body.identifier || req.body.email || '').trim();
        const orgHint = String(req.body.organizationName || '').trim().toLowerCase();
        const password = String(req.body.password);

        let loginEmail = rawIdentifier.toLowerCase();
        let preferredOrgId: string | undefined;

        // Support Employee ID login (e.g. EMP-0002) by safely resolving mapped organization email before Supabase Auth
        if (!rawIdentifier.includes('@')) {
          const empCode = rawIdentifier.toUpperCase();
          const matchedMembers = await dbProvider.db
            .select({
              email: users.email,
              userActive: users.isActive,
              membershipActive: organizationMemberships.isActive,
              orgActive: organizations.isActive,
              organizationId: organizations.id,
              orgName: organizations.name,
              orgSlug: organizations.slug,
            })
            .from(organizationMemberships)
            .innerJoin(users, eq(users.id, organizationMemberships.userId))
            .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
            .where(sql`UPPER(${organizationMemberships.employeeCode}) = ${empCode}`);

          const filteredByOrg = orgHint
            ? matchedMembers.filter(
                (m) => m.orgName.toLowerCase() === orgHint || m.orgSlug.toLowerCase() === orgHint,
              )
            : matchedMembers;

          if (filteredByOrg.length === 0) {
            throw new UnauthorizedError('Invalid Employee ID or password');
          }

          const activeMatches = filteredByOrg.filter(
            (m) => m.userActive && m.membershipActive && m.orgActive,
          );
          if (activeMatches.length === 0) {
            clearSessionCookies(res);
            throw new ForbiddenError(
              'Your employee account or organization access is inactive. Contact your Business Owner.',
            );
          }

          if (activeMatches.length > 1) {
            throw new BadRequestError(
              'Multiple businesses use this Employee ID. Enter your Business Name or sign in with your employee email address.',
            );
          }

          loginEmail = activeMatches[0].email.toLowerCase();
          preferredOrgId = activeMatches[0].organizationId;
        }

        // Handle Platform Super Admin sign-in using bcrypt password hash in PostgreSQL + signed JWT
        const [maybeAdmin] = await dbProvider.db
          .select()
          .from(users)
          .where(eq(users.email, loginEmail))
          .limit(1);

        if (maybeAdmin && maybeAdmin.platformRole === 'SUPER_ADMIN' && maybeAdmin.passwordHash) {
          if (!maybeAdmin.isActive) {
            clearSessionCookies(res);
            throw new UnauthorizedError('Super Admin account is deactivated');
          }
          const ok = await bcrypt.compare(password, maybeAdmin.passwordHash);
          if (!ok) {
            throw new UnauthorizedError('Invalid email or password');
          }
          await dbProvider.db
            .update(users)
            .set({ lastLoginAt: new Date(), updatedAt: new Date() })
            .where(eq(users.id, maybeAdmin.id));

          const adminSession = signPlatformAdminTokens({ id: maybeAdmin.id, email: maybeAdmin.email });
          clearSessionCookies(res);
          setSessionCookies(res, adminSession);

          res.json({
            success: true,
            data: {
              user: {
                id: maybeAdmin.id,
                email: maybeAdmin.email,
                fullName: maybeAdmin.fullName,
                emailVerified: maybeAdmin.emailVerified,
                mustChangePassword: false,
                role: 'SUPER_ADMIN',
              },
              role: 'SUPER_ADMIN',
              memberships: [],
              requiresOnboarding: false,
              mustChangePassword: false,
            },
          });
          return;
        }

        const { identity, session } = await authProvider.signIn(loginEmail, password);

        const userRow = await dbProvider.transaction(async (tx) => {
          const existing = await tx
            .select()
            .from(users)
            .where(eq(users.email, identity.email.toLowerCase()))
            .limit(1);

          if (existing.length > 0) {
            if (!existing[0].isActive) {
              clearSessionCookies(res);
              throw new UnauthorizedError('Your employee account has been deactivated. Contact your Business Owner.');
            }
            await tx
              .update(users)
              .set({ lastLoginAt: new Date(), updatedAt: new Date() })
              .where(eq(users.id, existing[0].id));
            await tx
              .insert(authIdentities)
              .values({
                userId: existing[0].id,
                provider: identity.provider,
                providerUserId: identity.providerUserId,
              })
              .onConflictDoNothing();
            return existing[0];
          }

          const [created] = await tx
            .insert(users)
            .values({
              email: identity.email.toLowerCase(),
              fullName: identity.fullName || identity.email.split('@')[0],
              emailVerified: identity.emailVerified,
              lastLoginAt: new Date(),
            })
            .returning();

          await tx
            .insert(authIdentities)
            .values({
              userId: created.id,
              provider: identity.provider,
              providerUserId: identity.providerUserId,
            })
            .onConflictDoNothing();

          return created;
        });

        const memberships = await orgService.getUserMemberships(userRow.id);
        if (memberships.length === 0 && (await orgService.hasAnyMembership(userRow.id))) {
          clearSessionCookies(res);
          throw new ForbiddenError('Your employee account or organization access is inactive. Contact your Business Owner.');
        }

        const activeOrgId =
          (preferredOrgId && memberships.find((m) => m.organizationId === preferredOrgId)?.organizationId) ||
          memberships[0]?.organizationId;
        setSessionCookies(res, session, activeOrgId);

        const role = userRow.platformRole === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'USER';

        res.json({
          success: true,
          data: {
            user: {
              id: userRow.id,
              email: userRow.email,
              fullName: userRow.fullName,
              emailVerified: userRow.emailVerified,
              mustChangePassword: userRow.mustChangePassword,
              role,
            },
            role,
            memberships,
            requiresOnboarding: memberships.length === 0,
            mustChangePassword: userRow.mustChangePassword,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/refresh', authRateLimiter, async (req: Request, res: Response, next) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE];
      if (!refreshToken) {
        throw new UnauthorizedError('Refresh token missing');
      }
      const adminPayload = verifyPlatformAdminToken(refreshToken, 'refresh');
      if (adminPayload) {
        const freshSession = signPlatformAdminTokens({
          id: adminPayload.sub,
          email: adminPayload.email,
        });
        setSessionCookies(res, freshSession);
        res.json({ success: true, data: { refreshed: true } });
        return;
      }
      const { session } = await authProvider.refreshSession(refreshToken);
      setSessionCookies(res, session);
      res.json({ success: true, data: { refreshed: true } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const token = req.cookies?.[ACCESS_TOKEN_COOKIE];
    if (token) {
      await authProvider.signOut(token).catch(() => undefined);
    }
    clearSessionCookies(res);
    res.json({ success: true, data: { loggedOut: true } });
  });

  router.post(
    '/forgot-password',
    authRateLimiter,
    validateBody(forgotPasswordSchema),
    async (req: Request, res: Response, next) => {
      try {
        await authProvider.requestPasswordReset(
          req.body.email.toLowerCase(),
          `${env.FRONTEND_URL}/reset-password`,
        );
        res.json({
          success: true,
          data: { message: 'If an account exists for this email, a reset link has been sent.' },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/reset-password',
    authRateLimiter,
    validateBody(resetPasswordSchema),
    async (req: Request, res: Response, next) => {
      try {
        const token = req.body.accessToken || req.cookies?.[ACCESS_TOKEN_COOKIE];
        if (!token) {
          throw new UnauthorizedError('Reset token is required');
        }
        await authProvider.resetPassword(token, req.body.newPassword);
        res.json({ success: true, data: { reset: true } });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/change-initial-password',
    authRateLimiter,
    authenticate,
    validateBody(z.object({ newPassword: z.string().min(8).max(128) })),
    async (req: Request, res: Response, next) => {
      try {
        await authProvider.resetPassword(req.auth!.accessToken, req.body.newPassword);
        await dbProvider.transaction(async (tx) => {
          await tx
            .update(users)
            .set({
              mustChangePassword: false,
              passwordUpdatedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(users.id, req.auth!.userId));
        });
        // Supabase invalidates existing session JWTs on password change; issue fresh session cookies seamlessly.
        const fresh = await authProvider.signIn(req.auth!.email, req.body.newPassword);
        setSessionCookies(res, fresh.session);
        logger.info({ requestId: req.requestId, userId: req.auth!.userId }, 'Initial temporary password updated');
        res.json({ success: true, data: { changed: true } });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/resend-verification',
    authRateLimiter,
    validateBody(resendVerificationSchema),
    async (req: Request, res: Response, next) => {
      try {
        if (!env.AUTH_EMAIL_VERIFICATION_REQUIRED) {
          throw new NotFoundError('Email verification is disabled in development mode');
        }
        await authProvider.resendVerificationEmail(
          req.body.email.toLowerCase(),
          `${env.FRONTEND_URL}/verify-email`,
        );
        res.json({ success: true, data: { sent: true } });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me', authenticate, async (req: Request, res: Response, next) => {
    try {
      if (req.auth!.platformRole === 'SUPER_ADMIN') {
        res.json({
          success: true,
          data: {
            user: {
              id: req.auth!.userId,
              email: req.auth!.email,
              fullName: req.auth!.fullName,
              emailVerified: req.auth!.emailVerified,
              mustChangePassword: false,
              role: 'SUPER_ADMIN',
            },
            role: 'SUPER_ADMIN',
            memberships: [],
            activeOrganizationId: null,
            roles: ['SUPER_ADMIN'],
            permissions: [],
            requiresOnboarding: false,
          },
        });
        return;
      }

      const memberships = await orgService.getUserMemberships(req.auth!.userId);
      let activeOrganizationId: string | null = null;
      let permissions: string[] = [];
      let roles: string[] = [];

      if (memberships.length > 0) {
        let resolvedErr: unknown = null;
        await new Promise<void>((resolve) => {
          resolveOrganization(req, res, (err?: unknown) => {
            resolvedErr = err ?? null;
            resolve();
          });
        });

        // If cookie lf_org_id points to a revoked/stale organization, clear it and resolve first active membership
        if (resolvedErr && req.cookies?.[ORG_ID_COOKIE]) {
          res.clearCookie(ORG_ID_COOKIE, getCookieBaseOptions());
          delete req.cookies[ORG_ID_COOKIE];
          await new Promise<void>((resolve) => {
            resolveOrganization(req, res, () => resolve());
          });
        }

        if (req.tenant) {
          activeOrganizationId = req.tenant.organizationId;
          permissions = Array.from(req.tenant.permissions);
          roles = req.tenant.roles;
        }
      }

      res.json({
        success: true,
        data: {
          user: {
            id: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
            emailVerified: req.auth!.emailVerified,
            mustChangePassword: req.auth!.mustChangePassword,
            role: req.auth!.platformRole,
          },
          role: req.auth!.platformRole,
          memberships,
          activeOrganizationId,
          roles,
          permissions,
          requiresOnboarding: memberships.length === 0,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/onboarding/complete',
    authenticate,
    validateBody(onboardingSchema),
    async (req: Request, res: Response, next) => {
      try {
        const org = await orgService.createOrganizationFromOnboarding(req.auth!.userId, req.body);
        res.cookie(ORG_ID_COOKIE, org.id, {
          ...getCookieBaseOptions(),
          maxAge: 1000 * 60 * 60 * 24 * 30,
        });
        res.status(201).json({
          success: true,
          data: { organization: org },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/switch-organization',
    authenticate,
    validateBody(switchOrgSchema),
    async (req: Request, res: Response, next) => {
      try {
        const memberships = await orgService.getUserMemberships(req.auth!.userId);
        const match = memberships.find((m) => m.organizationId === req.body.organizationId);
        if (!match) {
          throw new ForbiddenError('You do not have active access to this organization');
        }
        res.cookie(ORG_ID_COOKIE, match.organizationId, {
          ...getCookieBaseOptions(),
          maxAge: 1000 * 60 * 60 * 24 * 30,
        });
        res.json({
          success: true,
          data: { activeOrganizationId: match.organizationId },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

