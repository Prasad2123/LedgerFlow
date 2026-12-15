import { and, asc, eq, ilike, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  businessInventories,
  organizationMemberships,
  organizations,
  products,
  productVariants,
  stockBalances,
  units,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export class WarehouseService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listWarehouses(organizationId: string, includeInactive = false) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const agg = tx
        .select({
          warehouseId: stockBalances.warehouseId,
          totalUnits: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('total_units'),
          totalInTransit: sql<string>`COALESCE(SUM(${stockBalances.inTransitQuantity}), 0)`.as(
            'total_in_transit',
          ),
          totalValuation: sql<string>`COALESCE(SUM(${stockBalances.quantity} * CASE WHEN ${stockBalances.avgCost} > 0 THEN ${stockBalances.avgCost} ELSE ${products.purchasePrice} END), 0)`.as(
            'total_valuation',
          ),
          skuCount: sql<number>`COUNT(DISTINCT CASE WHEN ${stockBalances.quantity} > 0 THEN ${stockBalances.productId} END)::int`.as(
            'sku_count',
          ),
        })
        .from(stockBalances)
        .innerJoin(products, eq(products.id, stockBalances.productId))
        .groupBy(stockBalances.warehouseId)
        .as('wh_agg');

      const conditions = [eq(businessInventories.businessId, organizationId)];
      if (!includeInactive) {
        conditions.push(eq(warehouses.isActive, true));
      }

      return tx
        .select({
          id: warehouses.id,
          organizationId: warehouses.organizationId,
          ownerBusinessName: organizations.name,
          name: warehouses.name,
          code: warehouses.code,
          address: warehouses.address,
          contactPerson: warehouses.contactPerson,
          contactNumber: warehouses.contactNumber,
          isDefault: businessInventories.isDefault,
          accessMode: businessInventories.accessMode,
          isShared: sql<boolean>`(${warehouses.organizationId} <> ${organizationId})`,
          isActive: warehouses.isActive,
          createdAt: warehouses.createdAt,
          totalUnits: sql<string>`COALESCE(${agg.totalUnits}, 0)`,
          totalInTransit: sql<string>`COALESCE(${agg.totalInTransit}, 0)`,
          totalValuation: sql<string>`ROUND(COALESCE(${agg.totalValuation}, 0)::numeric, 2)`,
          skuCount: sql<number>`COALESCE(${agg.skuCount}, 0)`,
        })
        .from(businessInventories)
        .innerJoin(warehouses, eq(warehouses.id, businessInventories.inventoryId))
        .innerJoin(organizations, eq(organizations.id, warehouses.organizationId))
        .leftJoin(agg, eq(agg.warehouseId, warehouses.id))
        .where(and(...conditions))
        .orderBy(asc(warehouses.name));
    });
  }

  async createWarehouse(
    organizationId: string,
    userId: string,
    input: {
      name: string;
      code: string;
      address?: string | null;
      contactPerson?: string | null;
      phone?: string | null;
      isDefault?: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const normalizedCode = input.code.trim().toUpperCase();
      const dup = await tx
        .select({ id: warehouses.id })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.organizationId, organizationId),
            sql`LOWER(${warehouses.code}) = LOWER(${normalizedCode})`,
          ),
        )
        .limit(1);

      if (dup.length > 0) {
        throw new ConflictError(`Warehouse code "${normalizedCode}" already exists`);
      }

      if (input.isDefault) {
        await tx
          .update(warehouses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(warehouses.organizationId, organizationId));
        await tx
          .update(businessInventories)
          .set({ isDefault: false })
          .where(eq(businessInventories.businessId, organizationId));
      }

      const [created] = await tx
        .insert(warehouses)
        .values({
          organizationId,
          name: input.name,
          code: normalizedCode,
          address: input.address || null,
          contactPerson: input.contactPerson || null,
          contactNumber: input.phone || null,
          isDefault: Boolean(input.isDefault),
          isActive: true,
        })
        .returning();

      await tx
        .insert(businessInventories)
        .values({
          businessId: organizationId,
          inventoryId: created.id,
          isDefault: Boolean(input.isDefault),
          accessMode: 'read_write',
        })
        .onConflictDoNothing();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'warehouse.created',
        entityType: 'warehouse',
        entityId: created.id,
        metadata: { name: created.name, code: created.code },
      });

      return created;
    });
  }

  async updateWarehouse(
    organizationId: string,
    userId: string,
    warehouseId: string,
    input: {
      name?: string;
      code?: string;
      address?: string | null;
      contactPerson?: string | null;
      phone?: string | null;
      isDefault?: boolean;
      isActive?: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(warehouses)
        .where(eq(warehouses.id, warehouseId))
        .limit(1);

      if (!existing) throw new NotFoundError('Warehouse not found');

      if (input.isDefault) {
        await tx
          .update(businessInventories)
          .set({ isDefault: false })
          .where(eq(businessInventories.businessId, organizationId));
        await tx
          .update(businessInventories)
          .set({ isDefault: true })
          .where(
            and(
              eq(businessInventories.businessId, organizationId),
              eq(businessInventories.inventoryId, warehouseId),
            ),
          );
      }

      // If shared from another business, only default preference per business updates cleanly
      if (existing.organizationId !== organizationId) {
        if (
          input.name !== undefined ||
          input.code !== undefined ||
          input.isActive !== undefined
        ) {
          throw new ForbiddenError('Edit shared inventory properties from its owning business');
        }
        return existing;
      }

      if (input.code && input.code.toUpperCase() !== existing.code.toUpperCase()) {
        const dup = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.organizationId, organizationId),
              sql`LOWER(${warehouses.code}) = LOWER(${input.code})`,
              ne(warehouses.id, warehouseId),
            ),
          )
          .limit(1);
        if (dup.length > 0) {
          throw new ConflictError(`Warehouse code "${input.code.toUpperCase()}" already exists`);
        }
      }

      if (existing.isDefault && input.isActive === false) {
        throw new BadRequestError('Default warehouse cannot be archived; set another default first');
      }

      if (input.isDefault) {
        await tx
          .update(warehouses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(warehouses.organizationId, organizationId));
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.code !== undefined) patch.code = input.code.trim().toUpperCase();
      if (input.address !== undefined) patch.address = input.address || null;
      if (input.contactPerson !== undefined) patch.contactPerson = input.contactPerson || null;
      if (input.phone !== undefined) patch.contactNumber = input.phone || null;
      if (input.isDefault !== undefined) patch.isDefault = input.isDefault;
      if (input.isActive !== undefined) patch.isActive = input.isActive;

      const [updated] = await tx
        .update(warehouses)
        .set(patch)
        .where(eq(warehouses.id, warehouseId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'warehouse.updated',
        entityType: 'warehouse',
        entityId: warehouseId,
      });

      return updated;
    });
  }

  async archiveWarehouse(organizationId: string, userId: string, warehouseId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.id, warehouseId), eq(warehouses.organizationId, organizationId)))
        .limit(1);

      if (!existing) throw new NotFoundError('Warehouse not found');
      if (existing.isDefault) {
        throw new BadRequestError('Cannot archive default warehouse');
      }

      const [{ qty }] = await tx
        .select({ qty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)` })
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.organizationId, organizationId),
            eq(stockBalances.warehouseId, warehouseId),
          ),
        );

      if (Number(qty) > 0) {
        throw new ConflictError(
          'Cannot archive a warehouse that still holds positive stock. Transfer stock first.',
        );
      }

      const [updated] = await tx
        .update(warehouses)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(warehouses.id, warehouseId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'warehouse.archived',
        entityType: 'warehouse',
        entityId: warehouseId,
      });

      return updated;
    });
  }

  async getWarehouseStock(
    organizationId: string,
    warehouseId: string,
    query: { page: number; limit: number; search?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [wh] = await tx
        .select()
        .from(warehouses)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, warehouses.id),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .where(eq(warehouses.id, warehouseId))
        .limit(1);
      if (!wh) throw new NotFoundError('Warehouse not found');

      const conditions = [
        eq(stockBalances.warehouseId, warehouseId),
        isNull(products.deletedAt),
      ];
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(sql`(${ilike(products.name, p)} OR ${ilike(products.sku, p)})`);
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockBalances)
        .innerJoin(products, eq(products.id, stockBalances.productId))
        .where(whereClause);

      const rows = await tx
        .select({
          id: stockBalances.id,
          productId: products.id,
          productName: products.name,
          sku: products.sku,
          variantId: stockBalances.variantId,
          variantName: productVariants.name,
          unitShortName: units.shortName,
          quantity: stockBalances.quantity,
          inTransitQuantity: stockBalances.inTransitQuantity,
          avgCost: sql<string>`CASE WHEN ${stockBalances.avgCost} > 0 THEN ${stockBalances.avgCost} ELSE ${products.purchasePrice} END`,
          valuation: sql<string>`ROUND((${stockBalances.quantity} * CASE WHEN ${stockBalances.avgCost} > 0 THEN ${stockBalances.avgCost} ELSE ${products.purchasePrice} END)::numeric, 2)`,
        })
        .from(stockBalances)
        .innerJoin(products, eq(products.id, stockBalances.productId))
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(productVariants, eq(productVariants.id, stockBalances.variantId))
        .where(whereClause)
        .orderBy(asc(products.name))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        warehouse: wh.warehouses,
        stock: buildPaginatedResult(rows, count, query.page, query.limit),
      };
    });
  }

  /**
   * Lists all Businesses and Inventories owned by the active business's owner,
   * enabling M2M linking/sharing across the owner's businesses without leaking other tenants.
   */
  async getOwnerInventoryPool(actingOrgId: string, userId: string) {
    return this.dbProvider.transaction(async (tx) => {
      const [actingOrg] = await tx
        .select({
          id: organizations.id,
          ownerUserId: organizations.ownerUserId,
        })
        .from(organizations)
        .where(eq(organizations.id, actingOrgId))
        .limit(1);
      if (!actingOrg) throw new NotFoundError('Business not found');

      const [membership] = await tx
        .select({ isOwner: organizationMemberships.isOwner })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, actingOrgId),
            eq(organizationMemberships.userId, userId),
            eq(organizationMemberships.isActive, true),
          ),
        )
        .limit(1);
      if (!membership?.isOwner || actingOrg.ownerUserId !== userId) {
        throw new ForbiddenError('Only the Business Owner can link inventories across businesses');
      }

      const ownerBusinesses = await tx
        .select({
          id: organizations.id,
          name: organizations.name,
          businessType: organizations.businessType,
          city: organizations.city,
          gstin: organizations.gstin,
        })
        .from(organizations)
        .where(
          and(
            eq(organizations.ownerUserId, userId),
            eq(organizations.isActive, true),
          ),
        )
        .orderBy(asc(organizations.createdAt));

      const bizIds = ownerBusinesses.map((b) => b.id);
      if (bizIds.length === 0) {
        return { businesses: [], inventories: [] };
      }

      const allWarehouses = await tx
        .select({
          id: warehouses.id,
          organizationId: warehouses.organizationId,
          name: warehouses.name,
          code: warehouses.code,
          address: warehouses.address,
          isActive: warehouses.isActive,
        })
        .from(warehouses)
        .where(
          and(
            inArray(warehouses.organizationId, bizIds),
            eq(warehouses.isActive, true),
          ),
        )
        .orderBy(asc(warehouses.name));

      const links = await tx
        .select({
          id: businessInventories.id,
          businessId: businessInventories.businessId,
          inventoryId: businessInventories.inventoryId,
          isDefault: businessInventories.isDefault,
          accessMode: businessInventories.accessMode,
        })
        .from(businessInventories)
        .where(inArray(businessInventories.businessId, bizIds));

      const bizNameMap = new Map(ownerBusinesses.map((b) => [b.id, b.name]));

      const inventories = allWarehouses.map((w) => ({
        ...w,
        ownerBusinessName: bizNameMap.get(w.organizationId) || 'Business',
        links: links
          .filter((l) => l.inventoryId === w.id)
          .map((l) => ({
            ...l,
            businessName: bizNameMap.get(l.businessId) || 'Business',
          })),
      }));

      return {
        businesses: ownerBusinesses,
        inventories,
      };
    });
  }

  async linkInventoryToBusiness(
    actingOrgId: string,
    userId: string,
    warehouseId: string,
    input: {
      targetBusinessId: string;
      isDefault?: boolean;
      accessMode?: 'read_write' | 'sell_only' | 'read_only';
    },
  ) {
    return this.dbProvider.transaction(async (tx) => {
      const [inv] = await tx
        .select({
          id: warehouses.id,
          name: warehouses.name,
          organizationId: warehouses.organizationId,
          isActive: warehouses.isActive,
          ownerUserId: organizations.ownerUserId,
        })
        .from(warehouses)
        .innerJoin(organizations, eq(organizations.id, warehouses.organizationId))
        .where(eq(warehouses.id, warehouseId))
        .limit(1);
      if (!inv || !inv.isActive) throw new NotFoundError('Inventory not found or inactive');

      const [targetBiz] = await tx
        .select({
          id: organizations.id,
          name: organizations.name,
          ownerUserId: organizations.ownerUserId,
          isActive: organizations.isActive,
        })
        .from(organizations)
        .where(eq(organizations.id, input.targetBusinessId))
        .limit(1);
      if (!targetBiz || !targetBiz.isActive) throw new NotFoundError('Target business not found');

      if (inv.ownerUserId !== userId || targetBiz.ownerUserId !== userId) {
        throw new ForbiddenError('You can only link inventories and businesses that you own');
      }

      if (input.isDefault) {
        await tx
          .update(businessInventories)
          .set({ isDefault: false })
          .where(eq(businessInventories.businessId, targetBiz.id));
      }

      const [link] = await tx
        .insert(businessInventories)
        .values({
          businessId: targetBiz.id,
          inventoryId: inv.id,
          isDefault: Boolean(input.isDefault),
          accessMode: input.accessMode || 'read_write',
        })
        .onConflictDoUpdate({
          target: [businessInventories.businessId, businessInventories.inventoryId],
          set: {
            isDefault: Boolean(input.isDefault),
            accessMode: input.accessMode || 'read_write',
          },
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId: actingOrgId,
        userId,
        action: 'inventory.business_linked',
        entityType: 'warehouse',
        entityId: inv.id,
        metadata: {
          targetBusinessId: targetBiz.id,
          targetBusinessName: targetBiz.name,
          accessMode: link.accessMode,
          isDefault: link.isDefault,
        },
      });

      return link;
    });
  }

  async unlinkInventoryFromBusiness(
    actingOrgId: string,
    userId: string,
    warehouseId: string,
    targetBusinessId: string,
  ) {
    return this.dbProvider.transaction(async (tx) => {
      const [targetBiz] = await tx
        .select({ id: organizations.id, ownerUserId: organizations.ownerUserId })
        .from(organizations)
        .where(eq(organizations.id, targetBusinessId))
        .limit(1);
      if (!targetBiz) throw new NotFoundError('Business not found');

      const [wh] = await tx
        .select({
          id: warehouses.id,
          organizationId: warehouses.organizationId,
          ownerUserId: organizations.ownerUserId,
        })
        .from(warehouses)
        .innerJoin(organizations, eq(organizations.id, warehouses.organizationId))
        .where(eq(warehouses.id, warehouseId))
        .limit(1);
      if (!wh) throw new NotFoundError('Inventory not found');

      if (targetBiz.ownerUserId !== userId || wh.ownerUserId !== userId) {
        throw new ForbiddenError('You can only unlink inventories across businesses that you own');
      }

      const existingLinks = await tx
        .select()
        .from(businessInventories)
        .where(eq(businessInventories.businessId, targetBusinessId));

      if (existingLinks.length <= 1) {
        throw new ConflictError('A business must stay linked to at least one active inventory');
      }

      const targetLink = existingLinks.find((l) => l.inventoryId === warehouseId);
      if (!targetLink) {
        throw new NotFoundError('Business inventory link not found');
      }

      await tx
        .delete(businessInventories)
        .where(
          and(
            eq(businessInventories.businessId, targetBusinessId),
            eq(businessInventories.inventoryId, warehouseId),
          ),
        );

      if (targetLink.isDefault) {
        const nextLink = existingLinks.find((l) => l.inventoryId !== warehouseId);
        if (nextLink) {
          await tx
            .update(businessInventories)
            .set({ isDefault: true })
            .where(eq(businessInventories.id, nextLink.id));
        }
      }

      await writeAuditLog(tx, {
        organizationId: actingOrgId,
        userId,
        action: 'inventory.business_unlinked',
        entityType: 'warehouse',
        entityId: warehouseId,
        metadata: { targetBusinessId },
      });

      return { unlinked: true };
    });
  }
}
