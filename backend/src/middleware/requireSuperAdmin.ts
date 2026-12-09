import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required'));
  }
  if (req.auth.platformRole !== 'SUPER_ADMIN') {
    return next(new ForbiddenError('Platform Super Admin access required'));
  }
  next();
}
