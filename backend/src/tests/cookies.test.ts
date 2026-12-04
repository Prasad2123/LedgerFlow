import { describe, expect, it } from 'vitest';
import { getCookieBaseOptions, normalizeCorsOrigins } from '../utils/cookies.js';

describe('Cross-Site Auth Cookie & CORS Helpers', () => {
  it('uses SameSite=None and Secure=true when COOKIE_SECURE=true or NODE_ENV=production', () => {
    expect(getCookieBaseOptions(true, 'development')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    expect(getCookieBaseOptions(false, 'production')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
  });

  it('uses SameSite=Lax and Secure=false for local HTTP development/testing', () => {
    expect(getCookieBaseOptions(false, 'development')).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    expect(getCookieBaseOptions(false, 'test')).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  });

  it('normalizes trailing slashes and deduplicates CORS origins', () => {
    expect(
      normalizeCorsOrigins(
        'https://ledgerflow2026.netlify.app/',
        'https://ledgerflow2026.netlify.app///, http://localhost:5173/',
      ),
    ).toEqual(['https://ledgerflow2026.netlify.app', 'http://localhost:5173']);
  });
});
