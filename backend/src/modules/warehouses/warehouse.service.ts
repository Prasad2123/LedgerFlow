import { and, asc, eq, ilike, isNull, ne, sql } from 'drizzle-orm';
import {
  products,
  productVariants,
  stockBalances,
  units,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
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
        .where(eq(stockBalances.organizationId, organizationId))
        .groupBy(stockBalances.warehouseId)
        .as('wh_agg');

      const conditions = [eq(warehouses.organizationId, organizationId)];
      if (!includeInactive) {
        conditions.push(eq(warehouses.isActive, true));
      }

      return tx
        .select({
          id: warehouses.id,
          organizationId: warehouses.organizationId,
          name: warehouses.name,
          code: warehouses.code,
          address: warehouses.address,
          contactPerson: warehouses.contactPerson,
          contactNumber: warehouses.contactNumber,
          isDefault: warehouses.isDefault,
          isActive: warehouses.isActive,
          createdAt: warehouses.createdAt,
          totalUnits: sql<string>`COALESCE(${agg.totalUnits}, 0)`,
          totalInTransit: sql<string>`COALESCE(${agg.totalInTransit}, 0)`,
          totalValuation: sql<string>`ROUND(COALESCE(${agg.totalValuation}, 0)::numeric, 2)`,
          skuCount: sql<number>`COALESCE(${agg.skuCount}, 0)`,
        })
        .from(warehouses)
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
        .where(and(eq(warehouses.id, warehouseId), eq(warehouses.organizationId, organizationId)))
        .limit(1);

      if (!existing) throw new NotFoundError('Warehouse not found');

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
        .where(and(eq(warehouses.id, warehouseId), eq(warehouses.organizationId, organizationId)))
        .limit(1);
      if (!wh) throw new NotFoundError('Warehouse not found');

      const conditions = [
        eq(stockBalances.organizationId, organizationId),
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
        warehouse: wh,
        stock: buildPaginatedResult(rows, count, query.page, query.limit),
      };
    });
  }
}
