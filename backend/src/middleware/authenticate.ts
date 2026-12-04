import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { authIdentities, users } from '../database/schema.js';
import type { AuthProvider, DatabaseProvider } from '../providers/interfaces.js';
import { UnauthorizedError } from '../utils/errors.js';

export const ACCESS_TOKEN_COOKIE = 'lf_access_token';
export const REFRESH_TOKEN_COOKIE = 'lf_refresh_token';
export const ORG_ID_COOKIE = 'lf_org_id';

export function extractAccessToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies?.[ACCESS_TOKEN_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

export function createAuthenticateMiddleware(authProvider: AuthProvider, dbProvider: DatabaseProvider) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractAccessToken(req);
      if (!token) {
        throw new UnauthorizedError('Authentication required');
      }

      const identity = await authProvider.verifyToken(token);

      const userRow = await dbProvider.transaction(async (tx) => {
        const existingIdentity = await tx
          .select({
            userId: authIdentities.userId,
            email: users.email,
            fullName: users.fullName,
            emailVerified: users.emailVerified,
            isActive: users.isActive,
            mustChangePassword: users.mustChangePassword,
          })
          .from(authIdentities)
          .innerJoin(users, eq(users.id, authIdentities.userId))
          .where(
            and(
              eq(authIdentities.provider, identity.provider),
              eq(authIdentities.providerUserId, identity.providerUserId),
            ),
          )
          .limit(1);

        if (existingIdentity.length > 0) {
          const found = existingIdentity[0];
          if (!found.isActive) {
            throw new UnauthorizedError('User account is deactivated');
          }
          if (identity.emailVerified && !found.emailVerified) {
            await tx
              .update(users)
              .set({ emailVerified: true, updatedAt: new Date() })
              .where(eq(users.id, found.userId));
          }
          return {
            userId: found.userId,
            email: found.email,
            fullName: found.fullName,
            emailVerified: identity.emailVerified || found.emailVerified,
            mustChangePassword: found.mustChangePassword,
          };
        }

        // First login via external auth provider (e.g., email verification link or invite)
        const existingByEmail = await tx
          .select()
          .from(users)
          .where(eq(users.email, identity.email.toLowerCase()))
          .limit(1);

        let userId: string;
        let fullName = identity.fullName || identity.email.split('@')[0];
        let mustChangePassword = false;

        if (existingByEmail.length > 0) {
          if (!existingByEmail[0].isActive) {
            throw new UnauthorizedError('User account is deactivated');
          }
          userId = existingByEmail[0].id;
          fullName = existingByEmail[0].fullName;
          mustChangePassword = existingByEmail[0].mustChangePassword;
        } else {
          const inserted = await tx
            .insert(users)
            .values({
              email: identity.email.toLowerCase(),
              fullName,
              emailVerified: identity.emailVerified,
            })
            .returning();
          userId = inserted[0].id;
        }

        await tx
          .insert(authIdentities)
          .values({
            userId,
            provider: identity.provider,
            providerUserId: identity.providerUserId,
          })
          .onConflictDoNothing();

        return {
          userId,
          email: identity.email.toLowerCase(),
          fullName,
          emailVerified: identity.emailVerified,
          mustChangePassword,
        };
      });

      req.auth = {
        ...userRow,
        accessToken: token,
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}

