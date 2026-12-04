import type { CookieOptions } from 'express';
import { env } from '../config/env.js';

export function isCrossSiteCookieMode(
  cookieSecure: boolean = env.COOKIE_SECURE,
  nodeEnv: string = env.NODE_ENV,
): boolean {
  return Boolean(cookieSecure || nodeEnv === 'production');
}

/**
 * Shared auth/session cookie attributes ensuring cross-site cookies
 * (Netlify -> Render over HTTPS) use SameSite=None; Secure while local HTTP
 * development retains SameSite=Lax; Secure=false.
 * Pass this exact base object to both res.cookie() and res.clearCookie().
 */
export function getCookieBaseOptions(
  cookieSecure: boolean = env.COOKIE_SECURE,
  nodeEnv: string = env.NODE_ENV,
): CookieOptions {
  const crossSite = isCrossSiteCookieMode(cookieSecure, nodeEnv);
  return {
    httpOnly: true,
    secure: crossSite,
    sameSite: crossSite ? 'none' : 'lax',
    path: '/',
  };
}

export function normalizeCorsOrigins(frontendUrl: string, extraOrigins?: string): string[] {
  const raw = [frontendUrl, ...(extraOrigins ? extraOrigins.split(',') : [])];
  const normalized = raw
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0);
  return Array.from(new Set(normalized));
}
