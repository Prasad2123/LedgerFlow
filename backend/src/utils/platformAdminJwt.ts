import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface PlatformAdminJwtPayload {
  sub: string;
  email: string;
  role: 'SUPER_ADMIN';
  tokenType: 'access' | 'refresh';
  typ: 'ledgerflow_platform_admin';
}

export function signPlatformAdminTokens(user: { id: string; email: string }) {
  const base = {
    sub: user.id,
    email: user.email.toLowerCase(),
    role: 'SUPER_ADMIN' as const,
    typ: 'ledgerflow_platform_admin' as const,
  };

  const accessToken = jwt.sign({ ...base, tokenType: 'access' }, env.JWT_SECRET, {
    expiresIn: '24h',
  });
  const refreshToken = jwt.sign({ ...base, tokenType: 'refresh' }, env.JWT_SECRET, {
    expiresIn: '30d',
  });

  return {
    accessToken,
    refreshToken,
    expiresAt: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
  };
}

export function verifyPlatformAdminToken(
  token: string,
  expectedType: 'access' | 'refresh' = 'access',
): PlatformAdminJwtPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as Partial<PlatformAdminJwtPayload>;
    if (
      decoded &&
      decoded.typ === 'ledgerflow_platform_admin' &&
      decoded.role === 'SUPER_ADMIN' &&
      decoded.tokenType === expectedType &&
      typeof decoded.sub === 'string' &&
      typeof decoded.email === 'string'
    ) {
      return decoded as PlatformAdminJwtPayload;
    }
    return null;
  } catch {
    return null;
  }
}
