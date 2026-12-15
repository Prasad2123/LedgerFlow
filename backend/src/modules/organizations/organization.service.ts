import crypto from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  authIdentities,
  businessInventories,
  expenseCategories,
  invoiceSettings,
  membershipRoles,
  organizationMemberships,
  organizations,
  organizationSettings,
  permissions,
  rolePermissions,
  roles,
  units,
  userPreferences,
  users,
  warehouses,
} from '../../database/schema.js';
import type { AppDb, AuthProvider, AuthUserIdentity, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_ROLE_TEMPLATES,
  DEFAULT_UNITS,
  type PermissionCode,
} from './constants.js';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const onboardingSchema = z
  .object({
    ownerFullName: z.string().trim().min(2).max(200),
    ownerPhone: z.string().trim().min(6).max(30).optional().or(z.literal('')),
    businessName: z.string().trim().min(2).max(200),
    businessType: z.string().trim().min(2).max(100).default('retail'),
    addressLine1: z.string().trim().min(2).max(300),
    addressLine2: z.string().trim().max(300).optional().or(z.literal('')),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    pinCode: z.string().trim().min(3).max(20),
    country: z.string().trim().min(2).max(100).default('India'),
    gstRegistered: z.boolean().default(false),
    gstin: z.string().trim().toUpperCase().optional().or(z.literal('')),
    currency: z.string().trim().min(3).max(10).default('INR'),
    timezone: z.string().trim().min(2).max(100).default('Asia/Kolkata'),
    financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(4),
    invoicePrefix: z.string().trim().min(1).max(20).default('INV'),
    defaultPaymentTerms: z.string().trim().max(100).optional().default('Due on Receipt'),
    sharedInventoryIds: z.array(z.string().uuid()).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.gstRegistered) {
      if (!data.gstin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: 'GSTIN is required when GST registration is enabled',
        });
      } else if (!GSTIN_REGEX.test(data.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: 'Invalid 15-character GSTIN format (note: format check only)',
        });
      }
    }
  });

export type OnboardingInput = z.infer<typeof onboardingSchema>;

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'business'}-${suffix}`;
}

export class OrganizationService {
  constructor(
    private readonly dbProvider: DatabaseProvider,
    private readonly authProvider?: AuthProvider,
  ) {}

  async getUserMemberships(userId: string) {
    const rows = await this.dbProvider.db
      .select({
        membershipId: organizationMemberships.id,
        organizationId: organizations.id,
        organizationName: organizations.name,
        slug: organizations.slug,
        businessType: organizations.businessType,
        city: organizations.city,
        gstin: organizations.gstin,
        currency: organizations.currency,
        timezone: organizations.timezone,
        state: organizations.state,
        gstRegistered: organizations.gstRegistered,
        ownerUserId: organizations.ownerUserId,
        isOwner: organizationMemberships.isOwner,
        isActive: organizationMemberships.isActive,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .where(
        and(
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.isActive, true),
          eq(organizations.isActive, true),
        ),
      )
      .orderBy(asc(organizationMemberships.createdAt));

    return rows;
  }

  async hasAnyMembership(userId: string): Promise<boolean> {
    const rows = await this.dbProvider.db
      .select({ id: organizationMemberships.id })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, userId))
      .limit(1);
    return rows.length > 0;
  }

  async createOrganizationFromOnboarding(
    userId: string,
    input: OnboardingInput & { sharedInventoryIds?: string[] },
  ) {
    return this.dbProvider.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          fullName: input.ownerFullName,
          phone: input.ownerPhone || null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));

      const [org] = await tx
        .insert(organizations)
        .values({
          name: input.businessName,
          slug: slugify(input.businessName),
          businessType: input.businessType,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2 || null,
          city: input.city,
          state: input.state,
          pinCode: input.pinCode,
          country: input.country,
          gstRegistered: input.gstRegistered,
          gstin: input.gstRegistered ? input.gstin || null : null,
          currency: input.currency,
          timezone: input.timezone,
          financialYearStartMonth: input.financialYearStartMonth,
          ownerUserId: userId,
        })
        .returning();

      await tx.insert(organizationSettings).values({
        organizationId: org.id,
      });

      await tx.insert(invoiceSettings).values({
        organizationId: org.id,
        invoicePrefix: input.invoicePrefix,
        defaultPaymentTerms: input.defaultPaymentTerms,
      });

      const [defaultWarehouse] = await tx
        .insert(warehouses)
        .values({
          organizationId: org.id,
          name: 'Main Warehouse',
          code: 'MAIN',
          isDefault: true,
        })
        .returning();

      await tx
        .insert(businessInventories)
        .values({
          businessId: org.id,
          inventoryId: defaultWarehouse.id,
          isDefault: true,
          accessMode: 'read_write',
        })
        .onConflictDoNothing();

      if (input.sharedInventoryIds && input.sharedInventoryIds.length > 0) {
        const ownedWh = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .innerJoin(organizations, eq(organizations.id, warehouses.organizationId))
          .where(
            and(
              inArray(warehouses.id, input.sharedInventoryIds),
              eq(organizations.ownerUserId, userId),
              eq(warehouses.isActive, true),
            ),
          );
        if (ownedWh.length > 0) {
          await tx
            .insert(businessInventories)
            .values(
              ownedWh.map((w) => ({
                businessId: org.id,
                inventoryId: w.id,
                isDefault: false,
                accessMode: 'read_write' as const,
              })),
            )
            .onConflictDoNothing();
        }
      }

      await tx.insert(units).values(
        DEFAULT_UNITS.map((u) => ({
          organizationId: org.id,
          name: u.name,
          shortName: u.shortName,
          isSystem: true,
        })),
      );

      await tx
        .insert(expenseCategories)
        .values(
          DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
            organizationId: org.id,
            name,
            isSystem: true,
          })),
        )
        .onConflictDoNothing();

      // Ensure all permission records exist (self-healing if seed wasn't run manually)
      const permRows = await this.ensurePermissionsExist(tx);
      const permMap = new Map(permRows.map((p) => [p.code, p.id]));

      let ownerRoleId: string | null = null;
      for (const template of DEFAULT_ROLE_TEMPLATES) {
        const [role] = await tx
          .insert(roles)
          .values({
            organizationId: org.id,
            code: template.code,
            name: template.name,
            description: template.description,
            isSystem: true,
          })
          .returning();

        if (template.code === 'business_owner') {
          ownerRoleId = role.id;
        }

        const rpValues = template.permissions
          .map((code) => permMap.get(code))
          .filter((id): id is string => Boolean(id))
          .map((permissionId) => ({
            roleId: role.id,
            permissionId,
          }));

        if (rpValues.length > 0) {
          await tx.insert(rolePermissions).values(rpValues).onConflictDoNothing();
        }
      }

      const employeeCode = await nextSequentialNumber(tx, {
        organizationId: org.id,
        sequenceType: 'employee',
        financialYear: 'ALL',
        prefix: 'EMP',
      });

      const [membership] = await tx
        .insert(organizationMemberships)
        .values({
          organizationId: org.id,
          userId,
          isOwner: true,
          isActive: true,
          employeeCode,
          designation: 'Business Owner',
        })
        .returning();

      if (ownerRoleId) {
        await tx.insert(membershipRoles).values({
          membershipId: membership.id,
          roleId: ownerRoleId,
        });
      }

      await writeAuditLog(tx, {
        organizationId: org.id,
        userId,
        action: 'organization.created',
        entityType: 'organization',
        entityId: org.id,
        metadata: { businessName: org.name },
      });

      return org;
    });
  }

  private async ensurePermissionsExist(tx: AppDb) {
    const existing = await tx.select().from(permissions);
    const existingCodes = new Set(existing.map((p) => p.code));
    const missing = ALL_PERMISSIONS.filter((code) => !existingCodes.has(code));

    if (missing.length > 0) {
      await tx
        .insert(permissions)
        .values(
          missing.map((code) => ({
            code,
            name: code.replace(':', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
            module: code.split(':')[0],
          })),
        )
        .onConflictDoNothing();
      return tx.select().from(permissions);
    }
    return existing;
  }

  async getCurrentOrganization(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (!org) throw new NotFoundError('Organization not found');

      const [orgSettings] = await tx
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.organizationId, organizationId))
        .limit(1);

      const [invSettings] = await tx
        .select()
        .from(invoiceSettings)
        .where(eq(invoiceSettings.organizationId, organizationId))
        .limit(1);

      return {
        organization: org,
        settings: orgSettings,
        invoiceSettings: invSettings,
      };
    });
  }

  async updateCurrentOrganization(
    organizationId: string,
    userId: string,
    patch: {
      name?: string;
      businessType?: string;
      email?: string | null;
      phone?: string | null;
      addressLine1?: string | null;
      addressLine2?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
      country?: string;
      gstRegistered?: boolean;
      gstin?: string | null;
      currency?: string;
      timezone?: string;
      financialYearStartMonth?: number;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(organizations)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, organizationId))
        .returning();

      if (!updated) throw new NotFoundError('Organization not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'organization.updated',
        entityType: 'organization',
        entityId: organizationId,
      });

      return updated;
    });
  }

  async updateSettings(
    organizationId: string,
    userId: string,
    patch: {
      allowNegativeStock?: boolean;
      taxInclusivePricing?: boolean;
      defaultTaxRate?: string;
      dateFormat?: string;
      language?: string;
      blockExpiredSales?: boolean;
      discountApprovalThreshold?: string;
      valuationMethod?: 'weighted_average';
      employeeIdPrefix?: string;
      periodLockDate?: string | null;
      modulePreferences?: Record<string, unknown>;
      dashboardPreferences?: Record<string, unknown>;
      notificationPreferences?: Record<string, unknown>;
      invoicePrefix?: string;
      purchasePrefix?: string;
      defaultPaymentTerms?: string | null;
      defaultNotes?: string | null;
      showBusinessGstin?: boolean;
      showBusinessAddress?: boolean;
      showBankDetails?: boolean;
      bankDetails?: string | null;
      footerText?: string | null;
      signatureLabel?: string | null;
      showSignature?: boolean;
      printTemplate?: string;
      paperSize?: string;
      visibleFields?: Record<string, boolean>;
      signatureImageUrl?: string | null;
      stampImageUrl?: string | null;
      seriesConfig?: Record<string, unknown>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const orgSettingsPatch: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.allowNegativeStock !== undefined)
        orgSettingsPatch.allowNegativeStock = patch.allowNegativeStock;
      if (patch.taxInclusivePricing !== undefined)
        orgSettingsPatch.taxInclusivePricing = patch.taxInclusivePricing;
      if (patch.defaultTaxRate !== undefined) orgSettingsPatch.defaultTaxRate = patch.defaultTaxRate;
      if (patch.dateFormat !== undefined) orgSettingsPatch.dateFormat = patch.dateFormat;
      if (patch.language !== undefined) orgSettingsPatch.language = patch.language;
      if (patch.blockExpiredSales !== undefined)
        orgSettingsPatch.blockExpiredSales = patch.blockExpiredSales;
      if (patch.discountApprovalThreshold !== undefined)
        orgSettingsPatch.discountApprovalThreshold = patch.discountApprovalThreshold;
      if (patch.valuationMethod !== undefined)
        orgSettingsPatch.valuationMethod = patch.valuationMethod;
      if (patch.employeeIdPrefix !== undefined)
        orgSettingsPatch.employeeIdPrefix = patch.employeeIdPrefix.toUpperCase();
      if (patch.periodLockDate !== undefined)
        orgSettingsPatch.periodLockDate = patch.periodLockDate;
      if (patch.modulePreferences !== undefined)
        orgSettingsPatch.modulePreferences = patch.modulePreferences;
      if (patch.dashboardPreferences !== undefined)
        orgSettingsPatch.dashboardPreferences = patch.dashboardPreferences;
      if (patch.notificationPreferences !== undefined)
        orgSettingsPatch.notificationPreferences = patch.notificationPreferences;

      const invSettingsPatch: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.invoicePrefix !== undefined) invSettingsPatch.invoicePrefix = patch.invoicePrefix;
      if (patch.purchasePrefix !== undefined)
        invSettingsPatch.purchasePrefix = patch.purchasePrefix;
      if (patch.defaultPaymentTerms !== undefined)
        invSettingsPatch.defaultPaymentTerms = patch.defaultPaymentTerms;
      if (patch.defaultNotes !== undefined) invSettingsPatch.defaultNotes = patch.defaultNotes;
      if (patch.showBusinessGstin !== undefined)
        invSettingsPatch.showBusinessGstin = patch.showBusinessGstin;
      if (patch.showBusinessAddress !== undefined)
        invSettingsPatch.showBusinessAddress = patch.showBusinessAddress;
      if (patch.showBankDetails !== undefined)
        invSettingsPatch.showBankDetails = patch.showBankDetails;
      if (patch.bankDetails !== undefined) invSettingsPatch.bankDetails = patch.bankDetails;
      if (patch.footerText !== undefined) invSettingsPatch.footerText = patch.footerText;
      if (patch.signatureLabel !== undefined)
        invSettingsPatch.signatureLabel = patch.signatureLabel;
      if (patch.showSignature !== undefined) invSettingsPatch.showSignature = patch.showSignature;
      if (patch.printTemplate !== undefined) invSettingsPatch.printTemplate = patch.printTemplate;
      if (patch.paperSize !== undefined) invSettingsPatch.paperSize = patch.paperSize;
      if (patch.visibleFields !== undefined) invSettingsPatch.visibleFields = patch.visibleFields;
      if (patch.signatureImageUrl !== undefined)
        invSettingsPatch.signatureImageUrl = patch.signatureImageUrl;
      if (patch.stampImageUrl !== undefined) invSettingsPatch.stampImageUrl = patch.stampImageUrl;
      if (patch.seriesConfig !== undefined) invSettingsPatch.seriesConfig = patch.seriesConfig;

      const [updatedSettings] = await tx
        .update(organizationSettings)
        .set(orgSettingsPatch)
        .where(eq(organizationSettings.organizationId, organizationId))
        .returning();

      const [updatedInv] = await tx
        .update(invoiceSettings)
        .set(invSettingsPatch)
        .where(eq(invoiceSettings.organizationId, organizationId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'settings.updated',
        entityType: 'organization_settings',
        entityId: organizationId,
      });

      return { settings: updatedSettings, invoiceSettings: updatedInv };
    });
  }

  private generateTemporaryPassword(): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const symbols = '!@#$%&*';
    const all = upper + lower + digits + symbols;
    const chars = [
      upper[crypto.randomInt(upper.length)],
      lower[crypto.randomInt(lower.length)],
      digits[crypto.randomInt(digits.length)],
      symbols[crypto.randomInt(symbols.length)],
    ];
    for (let i = 0; i < 8; i++) {
      chars.push(all[crypto.randomInt(all.length)]);
    }
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }

  async listStaff(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const members = await tx
        .select({
          membershipId: organizationMemberships.id,
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          phone: users.phone,
          isOwner: organizationMemberships.isOwner,
          isActive: organizationMemberships.isActive,
          employeeCode: organizationMemberships.employeeCode,
          department: organizationMemberships.department,
          designation: organizationMemberships.designation,
          assignedWarehouseId: organizationMemberships.assignedWarehouseId,
          assignedWarehouseName: warehouses.name,
          mustChangePassword: users.mustChangePassword,
          lastPasswordResetAt: organizationMemberships.lastPasswordResetAt,
          joinedAt: organizationMemberships.joinedAt,
        })
        .from(organizationMemberships)
        .innerJoin(users, eq(users.id, organizationMemberships.userId))
        .leftJoin(warehouses, eq(warehouses.id, organizationMemberships.assignedWarehouseId))
        .where(eq(organizationMemberships.organizationId, organizationId))
        .orderBy(asc(organizationMemberships.joinedAt));

      const userIds = members.map((m) => m.userId);
      const identityLinks =
        userIds.length > 0
          ? await tx
              .select({ userId: authIdentities.userId })
              .from(authIdentities)
              .where(inArray(authIdentities.userId, userIds))
          : [];
      const authLinkedSet = new Set(identityLinks.map((i) => i.userId));

      const memberIds = members.map((m) => m.membershipId);
      const roleLinks =
        memberIds.length > 0
          ? await tx
              .select({
                membershipId: membershipRoles.membershipId,
                roleId: roles.id,
                roleCode: roles.code,
                roleName: roles.name,
              })
              .from(membershipRoles)
              .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
              .where(inArray(membershipRoles.membershipId, memberIds))
          : [];

      const rolesByMember = new Map<string, Array<{ id: string; code: string; name: string }>>();
      for (const link of roleLinks) {
        const list = rolesByMember.get(link.membershipId) ?? [];
        list.push({ id: link.roleId, code: link.roleCode, name: link.roleName });
        rolesByMember.set(link.membershipId, list);
      }

      return members.map((m) => ({
        ...m,
        hasAuthAccount: authLinkedSet.has(m.userId),
        roles: rolesByMember.get(m.membershipId) ?? [],
      }));
    });
  }

  async inviteOrAddStaff(
    organizationId: string,
    actorUserId: string,
    input: {
      email: string;
      fullName: string;
      phone?: string;
      roleId: string;
      department?: string;
      designation?: string;
      assignedWarehouseId?: string | null;
      passwordMode?: 'auto' | 'manual' | 'invite';
      initialPassword?: string;
    },
  ) {
    const emailNormalized = input.email.trim().toLowerCase();
    const passwordMode = input.passwordMode ?? (input.initialPassword ? 'manual' : 'invite');

    let tempPassword: string | null = null;
    if (passwordMode === 'manual') {
      if (!input.initialPassword || input.initialPassword.length < 8) {
        throw new BadRequestError('Initial temporary password must be at least 8 characters');
      }
      tempPassword = input.initialPassword;
    } else if (passwordMode === 'auto') {
      tempPassword = this.generateTemporaryPassword();
    }

    // Pre-check role, warehouse, and whether user is already a member BEFORE calling external Auth API
    const precheck = await this.dbProvider.withTenant(organizationId, async (tx) => {
      const [targetRole] = await tx
        .select()
        .from(roles)
        .where(and(eq(roles.id, input.roleId), eq(roles.organizationId, organizationId)))
        .limit(1);
      if (!targetRole) {
        throw new BadRequestError('Selected role does not belong to this organization');
      }
      if (targetRole.code === 'business_owner') {
        throw new BadRequestError('Cannot assign Business Owner role to added employees');
      }

      if (input.assignedWarehouseId) {
        const [wh] = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.id, input.assignedWarehouseId),
              eq(warehouses.organizationId, organizationId),
            ),
          )
          .limit(1);
        if (!wh) throw new BadRequestError('Selected warehouse does not belong to this organization');
      }

      const [existingUser] = await tx
        .select()
        .from(users)
        .where(eq(users.email, emailNormalized))
        .limit(1);

      if (existingUser) {
        const existingMemberships = await tx
          .select({
            id: organizationMemberships.id,
            organizationId: organizationMemberships.organizationId,
          })
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, organizationId),
              eq(organizationMemberships.userId, existingUser.id),
            ),
          )
          .limit(1);

        if (existingMemberships.length > 0) {
          throw new ConflictError('An employee with this email already exists in this business.');
        }
      }

      return { targetRole, existingUser: existingUser ?? null };
    });

    // Provision / link auth account outside DB transaction, tracking newly created auth users for rollback
    let authIdentity: AuthUserIdentity | null = null;
    let createdNewAuthUser = false;

    if (this.authProvider?.provisionEmployeeUser) {
      const res = await this.authProvider.provisionEmployeeUser({
        email: emailNormalized,
        fullName: input.fullName,
        phone: input.phone,
        password: precheck.existingUser ? undefined : tempPassword ?? undefined,
        emailConfirm: !env.AUTH_EMAIL_VERIFICATION_REQUIRED,
      });
      authIdentity = res.identity;
      createdNewAuthUser = res.createdNew;
    } else if (!precheck.existingUser && this.authProvider?.inviteUserByEmail) {
      authIdentity = await this.authProvider.inviteUserByEmail(emailNormalized, input.fullName);
      createdNewAuthUser = true;
    }

    const revealedTempPassword = precheck.existingUser ? null : tempPassword;

    try {
      return await this.dbProvider.withTenant(organizationId, async (tx) => {
        let [user] = await tx
          .select()
          .from(users)
          .where(eq(users.email, emailNormalized))
          .limit(1);

        if (!user) {
          [user] = await tx
            .insert(users)
            .values({
              email: emailNormalized,
              fullName: input.fullName,
              phone: input.phone || null,
              emailVerified: Boolean(authIdentity?.emailVerified || !env.AUTH_EMAIL_VERIFICATION_REQUIRED),
              mustChangePassword: Boolean(revealedTempPassword),
            })
            .returning();
        }

        if (authIdentity) {
          await tx
            .insert(authIdentities)
            .values({
              userId: user.id,
              provider: authIdentity.provider,
              providerUserId: authIdentity.providerUserId,
            })
            .onConflictDoNothing();
        }

        const [orgSettingsRow] = await tx
          .select({ employeeIdPrefix: organizationSettings.employeeIdPrefix })
          .from(organizationSettings)
          .where(eq(organizationSettings.organizationId, organizationId))
          .limit(1);

        const prefix = (orgSettingsRow?.employeeIdPrefix || 'EMP').toUpperCase();
        const employeeCode = await nextSequentialNumber(tx, {
          organizationId,
          sequenceType: 'employee',
          financialYear: 'ALL',
          prefix,
        });

        const [membership] = await tx
          .insert(organizationMemberships)
          .values({
            organizationId,
            userId: user.id,
            isOwner: false,
            isActive: true,
            invitedBy: actorUserId,
            employeeCode,
            department: input.department || null,
            designation: input.designation || null,
            assignedWarehouseId: input.assignedWarehouseId || null,
          })
          .returning();

        await tx.insert(membershipRoles).values({
          membershipId: membership.id,
          roleId: precheck.targetRole.id,
        });

        await writeAuditLog(tx, {
          organizationId,
          userId: actorUserId,
          action: 'staff.added',
          entityType: 'organization_membership',
          entityId: membership.id,
          metadata: {
            email: emailNormalized,
            employeeCode,
            roleCode: precheck.targetRole.code,
            passwordProvisioned: Boolean(revealedTempPassword),
          },
        });

        return {
          ...membership,
          fullName: user.fullName,
          email: user.email,
          temporaryPassword: revealedTempPassword,
          mustChangePassword: Boolean(revealedTempPassword),
          existingUser: Boolean(precheck.existingUser),
        };
      });
    } catch (err) {
      if (createdNewAuthUser && authIdentity?.providerUserId && this.authProvider?.deleteUserByProviderId) {
        await this.authProvider.deleteUserByProviderId(authIdentity.providerUserId);
      }
      throw err;
    }
  }

  async updateStaffMembership(
    organizationId: string,
    actorUserId: string,
    membershipId: string,
    input: {
      isActive?: boolean;
      roleId?: string;
      fullName?: string;
      phone?: string | null;
      department?: string | null;
      designation?: string | null;
      assignedWarehouseId?: string | null;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.id, membershipId),
            eq(organizationMemberships.organizationId, organizationId),
          ),
        )
        .limit(1);

      if (!existing) throw new NotFoundError('Staff membership not found');
      if (existing.isOwner && input.isActive === false) {
        throw new BadRequestError('Business owner membership cannot be deactivated');
      }

      if (input.assignedWarehouseId) {
        const [wh] = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.id, input.assignedWarehouseId),
              eq(warehouses.organizationId, organizationId),
            ),
          )
          .limit(1);
        if (!wh) throw new BadRequestError('Invalid warehouse for this organization');
      }

      const memberPatch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.isActive !== undefined) memberPatch.isActive = input.isActive;
      if (input.department !== undefined) memberPatch.department = input.department || null;
      if (input.designation !== undefined) memberPatch.designation = input.designation || null;
      if (input.assignedWarehouseId !== undefined)
        memberPatch.assignedWarehouseId = input.assignedWarehouseId || null;

      await tx
        .update(organizationMemberships)
        .set(memberPatch)
        .where(eq(organizationMemberships.id, membershipId));

      if (input.fullName !== undefined || input.phone !== undefined) {
        await tx
          .update(users)
          .set({
            ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
            ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.userId));
      }

      if (input.roleId) {
        const [targetRole] = await tx
          .select()
          .from(roles)
          .where(and(eq(roles.id, input.roleId), eq(roles.organizationId, organizationId)))
          .limit(1);
        if (!targetRole) throw new BadRequestError('Invalid role for this organization');
        if (existing.isOwner && targetRole.code !== 'business_owner') {
          throw new BadRequestError('Business owner role cannot be downgraded');
        }

        await tx.delete(membershipRoles).where(eq(membershipRoles.membershipId, membershipId));
        await tx.insert(membershipRoles).values({
          membershipId,
          roleId: targetRole.id,
        });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId: actorUserId,
        action: 'staff.updated',
        entityType: 'organization_membership',
        entityId: membershipId,
        metadata: {
          isActive: input.isActive,
          roleId: input.roleId,
          department: input.department,
          designation: input.designation,
          assignedWarehouseId: input.assignedWarehouseId,
        },
      });

      return { updated: true };
    });
  }

  async resetStaffPassword(
    organizationId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    membershipId: string,
    input: { mode: 'auto' | 'manual'; newPassword?: string },
  ) {
    if (!actorIsOwner) {
      throw new ForbiddenError('Only the Business Owner can reset employee login passwords');
    }

    let nextTempPassword: string;
    if (input.mode === 'manual') {
      if (!input.newPassword || input.newPassword.length < 8) {
        throw new BadRequestError('Temporary password must be at least 8 characters');
      }
      nextTempPassword = input.newPassword;
    } else {
      nextTempPassword = this.generateTemporaryPassword();
    }

    const target = await this.dbProvider.withTenant(organizationId, async (tx) => {
      const [row] = await tx
        .select({
          membershipId: organizationMemberships.id,
          userId: users.id,
          email: users.email,
          fullName: users.fullName,
          isOwner: organizationMemberships.isOwner,
          employeeCode: organizationMemberships.employeeCode,
        })
        .from(organizationMemberships)
        .innerJoin(users, eq(users.id, organizationMemberships.userId))
        .where(
          and(
            eq(organizationMemberships.id, membershipId),
            eq(organizationMemberships.organizationId, organizationId),
          ),
        )
        .limit(1);

      if (!row) throw new NotFoundError('Employee membership not found in this organization');
      if (row.isOwner) {
        throw new BadRequestError('Owner account password cannot be reset via employee password reset');
      }

      const [identity] = await tx
        .select({ providerUserId: authIdentities.providerUserId })
        .from(authIdentities)
        .where(eq(authIdentities.userId, row.userId))
        .limit(1);

      return { ...row, providerUserId: identity?.providerUserId ?? null };
    });

    if (!this.authProvider?.resetEmployeePassword) {
      throw new BadRequestError('Configured authentication provider does not support admin password reset');
    }

    const linkedIdentity = await this.authProvider.resetEmployeePassword({
      providerUserId: target.providerUserId,
      email: target.email,
      fullName: target.fullName,
      newPassword: nextTempPassword,
      emailConfirm: !env.AUTH_EMAIL_VERIFICATION_REQUIRED,
    });

    await this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx
        .insert(authIdentities)
        .values({
          userId: target.userId,
          provider: linkedIdentity.provider,
          providerUserId: linkedIdentity.providerUserId,
        })
        .onConflictDoNothing();

      await tx
        .update(users)
        .set({
          mustChangePassword: true,
          emailVerified: Boolean(linkedIdentity.emailVerified || !env.AUTH_EMAIL_VERIFICATION_REQUIRED),
          updatedAt: new Date(),
        })
        .where(eq(users.id, target.userId));

      await tx
        .update(organizationMemberships)
        .set({
          lastPasswordResetAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(organizationMemberships.id, membershipId));

      await writeAuditLog(tx, {
        organizationId,
        userId: actorUserId,
        action: 'staff.password_reset',
        entityType: 'organization_membership',
        entityId: membershipId,
        metadata: {
          employeeCode: target.employeeCode,
          email: target.email,
          mode: input.mode,
        },
      });
    });

    return {
      membershipId: target.membershipId,
      employeeCode: target.employeeCode,
      email: target.email,
      fullName: target.fullName,
      temporaryPassword: nextTempPassword,
      mustChangePassword: true,
    };
  }

  async listRolesAndPermissions(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensurePermissionsExist(tx);
      const allPerms = await tx.select().from(permissions).orderBy(asc(permissions.module));
      const orgRoles = await tx
        .select()
        .from(roles)
        .where(eq(roles.organizationId, organizationId))
        .orderBy(asc(roles.createdAt));

      const roleIds = orgRoles.map((r) => r.id);
      const rpRows =
        roleIds.length > 0
          ? await tx
              .select({
                roleId: rolePermissions.roleId,
                permissionCode: permissions.code,
              })
              .from(rolePermissions)
              .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
              .where(inArray(rolePermissions.roleId, roleIds))
          : [];

      const permsByRole = new Map<string, string[]>();
      for (const row of rpRows) {
        const list = permsByRole.get(row.roleId) ?? [];
        list.push(row.permissionCode);
        permsByRole.set(row.roleId, list);
      }

      return {
        permissions: allPerms,
        roles: orgRoles.map((r) => ({
          ...r,
          permissions: permsByRole.get(r.id) ?? [],
        })),
      };
    });
  }

  async updateRolePermissions(
    organizationId: string,
    actorUserId: string,
    roleId: string,
    permissionCodes: PermissionCode[],
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [role] = await tx
        .select()
        .from(roles)
        .where(and(eq(roles.id, roleId), eq(roles.organizationId, organizationId)))
        .limit(1);

      if (!role) throw new NotFoundError('Role not found');
      if (role.code === 'business_owner') {
        throw new BadRequestError('Business Owner permissions cannot be restricted');
      }

      const permRows =
        permissionCodes.length > 0
          ? await tx.select().from(permissions).where(inArray(permissions.code, permissionCodes))
          : [];

      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (permRows.length > 0) {
        await tx.insert(rolePermissions).values(
          permRows.map((p) => ({
            roleId,
            permissionId: p.id,
          })),
        );
      }

      await writeAuditLog(tx, {
        organizationId,
        userId: actorUserId,
        action: 'role.permissions_updated',
        entityType: 'role',
        entityId: roleId,
        metadata: { permissions: permissionCodes },
      });

      return { roleId, permissions: permRows.map((p) => p.code) };
    });
  }

  async getUserPreferences(userId: string) {
    const [prefs] = await this.dbProvider.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    return (
      prefs
        ? { ...prefs, theme: prefs.theme === 'dark' ? 'dark' : 'light' }
        : {
            userId,
            theme: 'light',
          }
    );
  }

  async updateUserPreferences(
    userId: string,
    patch: { theme?: 'light' | 'dark'; organizationId?: string | null },
  ) {
    const [existing] = await this.dbProvider.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    if (!existing) {
      const [created] = await this.dbProvider.db
        .insert(userPreferences)
        .values({
          userId,
          organizationId: patch.organizationId ?? null,
          theme: patch.theme ?? 'light',
        })
        .returning();
      return created;
    }

    const [updated] = await this.dbProvider.db
      .update(userPreferences)
      .set({
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.organizationId !== undefined ? { organizationId: patch.organizationId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, userId))
      .returning();

    return updated;
  }
}

