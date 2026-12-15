import type { NextFunction, Request, Response } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  membershipRoles,
  organizationMemberships,
  organizations,
  permissions,
  rolePermissions,
  roles,
} from '../database/schema.js';
import { ALL_PERMISSIONS, type PermissionCode } from '../modules/organizations/constants.js';
import type { DatabaseProvider } from '../providers/interfaces.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { ORG_ID_COOKIE } from './authenticate.js';

const uuidSchema = z.string().uuid();

export function createResolveOrganizationMiddleware(dbProvider: DatabaseProvider) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }

      if (req.auth.platformRole === 'SUPER_ADMIN') {
        throw new ForbiddenError('Platform Super Admin accounts cannot access tenant ERP workspaces');
      }

      if (req.auth.mustChangePassword && !req.originalUrl.startsWith('/api/v1/auth')) {
        throw new AppError(
          403,
          'PASSWORD_CHANGE_REQUIRED',
          'Please change your temporary password before accessing the application.',
        );
      }

      const headerOrgId = req.headers['x-business-id'] || req.headers['x-organization-id'];
      const queryOrgId = typeof req.query?.businessId === 'string' ? req.query.businessId : null;
      const requestedOrgIdRaw =
        typeof headerOrgId === 'string' && headerOrgId.trim()
          ? headerOrgId.trim()
          : queryOrgId && queryOrgId.trim()
            ? queryOrgId.trim()
            : typeof req.cookies?.[ORG_ID_COOKIE] === 'string' && req.cookies[ORG_ID_COOKIE].trim()
              ? req.cookies[ORG_ID_COOKIE].trim()
              : null;

      if (requestedOrgIdRaw && !uuidSchema.safeParse(requestedOrgIdRaw).success) {
        throw new ForbiddenError('Invalid organization identifier');
      }

      const db = dbProvider.db;

      const membershipRows = await db
        .select({
          membershipId: organizationMemberships.id,
          organizationId: organizationMemberships.organizationId,
          isOwner: organizationMemberships.isOwner,
          membershipActive: organizationMemberships.isActive,
          orgActive: organizations.isActive,
        })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
        .where(
          requestedOrgIdRaw
            ? and(
                eq(organizationMemberships.userId, req.auth.userId),
                eq(organizationMemberships.organizationId, requestedOrgIdRaw),
              )
            : and(
                eq(organizationMemberships.userId, req.auth.userId),
                eq(organizationMemberships.isActive, true),
                eq(organizations.isActive, true),
              ),
        )
        .orderBy(asc(organizationMemberships.createdAt))
        .limit(1);

      if (membershipRows.length === 0) {
        throw new ForbiddenError(
          requestedOrgIdRaw
            ? 'You do not have access to this organization'
            : 'No active business organization found. Please complete onboarding.',
        );
      }

      const membership = membershipRows[0];
      if (!membership.membershipActive || !membership.orgActive) {
        throw new ForbiddenError('Your organization membership is inactive');
      }

      const roleRows = await db
        .select({
          roleCode: roles.code,
          permissionCode: permissions.code,
        })
        .from(membershipRoles)
        .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
        .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(eq(membershipRoles.membershipId, membership.membershipId));

      const roleSet = new Set<string>();
      const permissionSet = new Set<PermissionCode>();

      if (membership.isOwner) {
        roleSet.add('business_owner');
        for (const p of ALL_PERMISSIONS) {
          permissionSet.add(p);
        }
      }

      for (const row of roleRows) {
        roleSet.add(row.roleCode);
        if (row.permissionCode) {
          permissionSet.add(row.permissionCode as PermissionCode);
        }
      }

      req.tenant = {
        organizationId: membership.organizationId,
        membershipId: membership.membershipId,
        isOwner: membership.isOwner,
        roles: Array.from(roleSet),
        permissions: permissionSet,
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}

