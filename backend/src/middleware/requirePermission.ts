import type { NextFunction, Request, Response } from 'express';
import type { PermissionCode } from '../modules/organizations/constants.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function requirePermission(...required: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (!req.tenant) {
      next(new ForbiddenError('Organization context required'));
      return;
    }
    if (req.tenant.isOwner) {
      next();
      return;
    }

    const hasAll = required.every((perm) => req.tenant!.permissions.has(perm));
    if (!hasAll) {
      next(new ForbiddenError('Insufficient permissions to perform this action'));
      return;
    }

    next();
  };
}

