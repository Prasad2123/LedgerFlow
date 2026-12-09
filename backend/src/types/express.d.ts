import type { PermissionCode } from '../modules/organizations/constants.js';

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  mustChangePassword: boolean;
  platformRole: 'USER' | 'SUPER_ADMIN';
  accessToken: string;
}

export interface TenantContext {
  organizationId: string;
  membershipId: string;
  isOwner: boolean;
  roles: string[];
  permissions: Set<PermissionCode>;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
      tenant?: TenantContext;
    }
  }
}

export {};

