import { and, asc, desc, eq, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import {
  businessInventories,
  notifications,
  organizationSettings,
  organizations,
  productBatches,
  productCategories,
  products,
  productVariants,
  stockBalances,
  stockMovements,
  units,
  users,
  warehouses,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { dec, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export type MovementType =
  | 'opening_stock'
  | 'purchase_received'
  | 'sales_dispatched'
  | 'positive_adjustment'
  | 'negative_adjustment'
  | 'customer_return'
  | 'sale_cancelled'
  | 'transfer_out'
  | 'transfer_in'
  | 'purchase_return'
  | 'stock_count_adjustment';

export interface StockChangeInput {
  organizationId: string;
  productId: string;
  variantId?: string | null;
  batchId?: string | null;
  warehouseId: string;
  movementType: MovementType;
  quantityDelta: string | number | Decimal;
  unitCost?: string | number | Decimal | null;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  remarks?: string;
  userId: string;
  allowNegativeOverride?: boolean;
}

export class InventoryService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async getDefaultWarehouseId(tx: AppDb, organizationId: string): Promise<string> {
    const linkedDefault = await tx
      .select({ id: warehouses.id })
      .from(businessInventories)
      .innerJoin(warehouses, eq(warehouses.id, businessInventories.inventoryId))
      .where(
        and(
          eq(businessInventories.businessId, organizationId),
          eq(businessInventories.isDefault, true),
          eq(warehouses.isActive, true),
        ),
      )
      .limit(1);

    if (linkedDefault.length > 0) return linkedDefault[0].id;

    const anyLinked = await tx
      .select({ id: warehouses.id })
      .from(businessInventories)
      .innerJoin(warehouses, eq(warehouses.id, businessInventories.inventoryId))
      .where(and(eq(businessInventories.businessId, organizationId), eq(warehouses.isActive, true)))
      .orderBy(asc(businessInventories.createdAt))
      .limit(1);

    if (anyLinked.length > 0) return anyLinked[0].id;

    const rows = await tx
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(
        and(
          eq(warehouses.organizationId, organizationId),
          eq(warehouses.isDefault, true),
          eq(warehouses.isActive, true),
        ),
      )
      .limit(1);

    if (rows.length > 0) return rows[0].id;

    const anyWh = await tx
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(and(eq(warehouses.organizationId, organizationId), eq(warehouses.isActive, true)))
      .limit(1);

    if (anyWh.length > 0) return anyWh[0].id;
    throw new BadRequestError('No active inventory or warehouse linked to this business');
  }

  async assertWarehouseAccess(
    tx: AppDb,
    organizationId: string,
    warehouseId: string,
    requiredLevel: 'read' | 'sell' | 'write' = 'read',
  ) {
    const [linked] = await tx
      .select({
        warehouseId: warehouses.id,
        ownerOrgId: warehouses.organizationId,
        isActive: warehouses.isActive,
        accessMode: businessInventories.accessMode,
      })
      .from(businessInventories)
      .innerJoin(warehouses, eq(warehouses.id, businessInventories.inventoryId))
      .where(
        and(
          eq(businessInventories.businessId, organizationId),
          eq(businessInventories.inventoryId, warehouseId),
        ),
      )
      .limit(1);

    if (linked) {
      if (!linked.isActive) {
        throw new BadRequestError('Selected warehouse is inactive');
      }
      if (requiredLevel === 'sell' && linked.accessMode === 'read_only') {
        throw new ForbiddenError('This inventory is linked as read-only for the active business');
      }
      if (requiredLevel === 'write' && linked.accessMode !== 'read_write') {
        throw new ForbiddenError('This inventory does not allow stock additions or adjustments from this business');
      }
      return linked;
    }

    const [owned] = await tx
      .select({
        warehouseId: warehouses.id,
        ownerOrgId: warehouses.organizationId,
        isActive: warehouses.isActive,
      })
      .from(warehouses)
      .where(and(eq(warehouses.id, warehouseId), eq(warehouses.organizationId, organizationId)))
      .limit(1);

    if (!owned) {
      throw new ForbiddenError('Selected warehouse is not linked to the active business');
    }
    if (!owned.isActive) {
      throw new BadRequestError('Selected warehouse is inactive');
    }
    return { ...owned, accessMode: 'read_write' as const };
  }

  /**
   * Atomically updates stock_balances (+ optional batch) and inserts an immutable
   * stock_movements record using row-level locking (FOR UPDATE), maintaining
   * weighted moving average cost on incoming stock.
   */
  async recordMovementInTx(tx: AppDb, input: StockChangeInput) {
    const delta = dec(input.quantityDelta);
    if (delta.isZero()) {
      throw new BadRequestError('Stock quantity change cannot be zero');
    }

    const variantId = input.variantId ?? null;
    const movementLevel = ['sales_dispatched', 'customer_return', 'sale_cancelled'].includes(
      input.movementType,
    )
      ? 'sell'
      : 'write';
    await this.assertWarehouseAccess(tx, input.organizationId, input.warehouseId, movementLevel);

    const [prod] = await tx
      .select({
        organizationId: products.organizationId,
        name: products.name,
        sku: products.sku,
        purchasePrice: products.purchasePrice,
        minStockLevel: products.minStockLevel,
      })
      .from(products)
      .where(eq(products.id, input.productId))
      .limit(1);

    if (!prod) {
      throw new NotFoundError('Product not found or not accessible in linked inventories');
    }

    const stockOwnerOrgId = prod.organizationId;

    await tx
      .insert(stockBalances)
      .values({
        organizationId: stockOwnerOrgId,
        productId: input.productId,
        variantId,
        warehouseId: input.warehouseId,
        quantity: '0.0000',
        avgCost: '0.0000',
      })
      .onConflictDoNothing();

    const lockResult = variantId
      ? await tx.execute(sql`
          SELECT id, quantity, avg_cost
          FROM stock_balances
          WHERE organization_id = ${stockOwnerOrgId}
            AND product_id = ${input.productId}
            AND warehouse_id = ${input.warehouseId}
            AND variant_id = ${variantId}
          FOR UPDATE
        `)
      : await tx.execute(sql`
          SELECT id, quantity, avg_cost
          FROM stock_balances
          WHERE organization_id = ${stockOwnerOrgId}
            AND product_id = ${input.productId}
            AND warehouse_id = ${input.warehouseId}
            AND variant_id IS NULL
          FOR UPDATE
        `);

    const lockedRow = (lockResult.rows?.[0] ?? null) as {
      id: string;
      quantity: string;
      avg_cost: string;
    } | null;

    if (!lockedRow) {
      throw new NotFoundError('Stock balance record not found');
    }

    const [settings] = await tx
      .select({
        allowNegativeStock: organizationSettings.allowNegativeStock,
        blockExpiredSales: organizationSettings.blockExpiredSales,
      })
      .from(organizationSettings)
      .where(eq(organizationSettings.organizationId, input.organizationId))
      .limit(1);

    const previousBalance = dec(lockedRow.quantity);
    const newBalance = previousBalance.plus(delta);

    if (newBalance.lt(0) && !input.allowNegativeOverride && !settings?.allowNegativeStock) {
      throw new ConflictError(
        `Insufficient stock for ${prod?.name ?? 'product'} (SKU: ${prod?.sku ?? 'N/A'}). Available: ${previousBalance.toFixed(2)}, Requested deduction: ${delta.abs().toFixed(2)}`,
      );
    }

    const prevAvgCost = dec(lockedRow.avg_cost || prod?.purchasePrice || 0);
    let nextAvgCost = prevAvgCost;
    const incomingCost = input.unitCost !== undefined && input.unitCost !== null ? dec(input.unitCost) : null;

    if (
      delta.gt(0) &&
      incomingCost !== null &&
      incomingCost.gte(0) &&
      ['purchase_received', 'opening_stock', 'positive_adjustment', 'transfer_in'].includes(
        input.movementType,
      )
    ) {
      const effectivePrevQty = previousBalance.gt(0) ? previousBalance : dec(0);
      const totalQty = effectivePrevQty.plus(delta);
      if (totalQty.gt(0)) {
        nextAvgCost = effectivePrevQty.times(prevAvgCost).plus(delta.times(incomingCost)).div(totalQty);
      } else {
        nextAvgCost = incomingCost;
      }
    }

    if (input.batchId) {
      const batchLock = await tx.execute(sql`
        SELECT id, batch_number, expiry_date, quantity_available
        FROM product_batches
        WHERE id = ${input.batchId}
          AND warehouse_id = ${input.warehouseId}
          AND product_id = ${input.productId}
        FOR UPDATE
      `);
      const batchRow = (batchLock.rows?.[0] ?? null) as {
        id: string;
        batch_number: string;
        expiry_date: string | null;
        quantity_available: string;
      } | null;

      if (!batchRow) {
        throw new NotFoundError('Selected product batch was not found');
      }

      if (
        input.movementType === 'sales_dispatched' &&
        settings?.blockExpiredSales &&
        batchRow.expiry_date &&
        batchRow.expiry_date < todayIsoDate()
      ) {
        throw new ConflictError(
          `Batch ${batchRow.batch_number} expired on ${batchRow.expiry_date} and expired sales are blocked`,
        );
      }

      const prevBatchQty = dec(batchRow.quantity_available);
      const newBatchQty = prevBatchQty.plus(delta);
      if (newBatchQty.lt(0) && !input.allowNegativeOverride && !settings?.allowNegativeStock) {
        throw new ConflictError(
          `Insufficient stock in batch ${batchRow.batch_number}. Available: ${prevBatchQty.toFixed(2)}`,
        );
      }

      await tx
        .update(productBatches)
        .set({
          quantityAvailable: round4(newBatchQty),
          updatedAt: new Date(),
        })
        .where(eq(productBatches.id, batchRow.id));
    }

    await tx
      .update(stockBalances)
      .set({
        quantity: round4(newBalance),
        avgCost: round4(nextAvgCost),
        updatedAt: new Date(),
      })
      .where(eq(stockBalances.id, lockedRow.id));

    const snapshotCost =
      incomingCost !== null
        ? round4(incomingCost)
        : prevAvgCost.gt(0)
          ? round4(prevAvgCost)
          : round4(prod?.purchasePrice ?? 0);

    const [movement] = await tx
      .insert(stockMovements)
      .values({
        organizationId: input.organizationId,
        businessId: input.organizationId,
        productId: input.productId,
        variantId,
        batchId: input.batchId ?? null,
        warehouseId: input.warehouseId,
        movementType: input.movementType,
        quantityChange: round4(delta),
        previousBalance: round4(previousBalance),
        newBalance: round4(newBalance),
        unitCostSnapshot: snapshotCost,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        referenceNumber: input.referenceNumber ?? null,
        remarks: input.remarks ?? null,
        createdBy: input.userId,
      })
      .returning();

    // Emit deduped low stock / out-of-stock notification when stock decreases below threshold
    if (delta.lt(0) && prod && newBalance.lte(dec(prod.minStockLevel))) {
      const notifType = newBalance.lte(0) ? 'out_of_stock' : 'low_stock';
      const dedupeKey = `${notifType}:${input.productId}`;
      const existingNotif = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.organizationId, input.organizationId),
            eq(notifications.dedupeKey, dedupeKey),
            eq(notifications.isRead, false),
          ),
        )
        .limit(1);

      if (existingNotif.length === 0) {
        await tx.insert(notifications).values({
          organizationId: input.organizationId,
          eventType: notifType,
          dedupeKey,
          title: newBalance.lte(0) ? `Out of stock: ${prod.name}` : `Low stock: ${prod.name}`,
          message: `${prod.name} (${prod.sku}) balance is ${newBalance.toFixed(2)} (min: ${dec(prod.minStockLevel).toFixed(2)})`,
          entityType: 'product',
          entityId: input.productId,
        });
      }
    }

    return movement;
  }

  async listInventory(
    organizationId: string,
    query: { page: number; limit: number; search?: string; lowStockOnly?: boolean; warehouseId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const stockAgg = tx
        .select({
          productId: stockBalances.productId,
          totalQty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('total_qty'),
          totalValue: sql<string>`COALESCE(SUM(${stockBalances.quantity} * CASE WHEN ${stockBalances.avgCost} > 0 THEN ${stockBalances.avgCost} ELSE 0 END), 0)`.as('total_value'),
          avgCost: sql<string>`CASE WHEN COALESCE(SUM(${stockBalances.quantity}), 0) > 0 THEN SUM(${stockBalances.quantity} * ${stockBalances.avgCost}) / SUM(${stockBalances.quantity}) ELSE COALESCE(MAX(${stockBalances.avgCost}), 0) END`.as('weighted_avg_cost'),
        })
        .from(stockBalances)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, stockBalances.warehouseId),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .where(query.warehouseId ? eq(stockBalances.warehouseId, query.warehouseId) : undefined)
        .groupBy(stockBalances.productId)
        .as('stock_agg');

      const conditions = [
        or(
          eq(products.organizationId, organizationId),
          sql`EXISTS (
            SELECT 1 FROM stock_balances sb
            INNER JOIN business_inventories bi ON bi.inventory_id = sb.warehouse_id
            WHERE sb.product_id = ${products.id} AND bi.business_id = ${organizationId}
          )`,
        )!,
        isNull(products.deletedAt),
        eq(products.status, 'active'),
      ];

      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(products.name, pattern),
            ilike(products.sku, pattern),
            ilike(products.barcode, pattern),
            ilike(products.hsnSac, pattern),
          )!,
        );
      }

      if (query.lowStockOnly) {
        conditions.push(sql`COALESCE(${stockAgg.totalQty}, 0) <= ${products.minStockLevel}`);
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause);

      const rows = await tx
        .select({
          productId: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
          hsnSac: products.hsnSac,
          categoryName: productCategories.name,
          unitShortName: units.shortName,
          purchasePrice: products.purchasePrice,
          sellingPrice: products.sellingPrice,
          minStockLevel: products.minStockLevel,
          trackBatches: products.trackBatches,
          currentStock: sql<string>`COALESCE(${stockAgg.totalQty}, 0)`,
          avgCost: sql<string>`CASE WHEN COALESCE(${stockAgg.avgCost}, 0) > 0 THEN ROUND(${stockAgg.avgCost}::numeric, 4) ELSE ${products.purchasePrice} END`,
          stockValue: sql<string>`ROUND((COALESCE(${stockAgg.totalQty}, 0) * CASE WHEN COALESCE(${stockAgg.avgCost}, 0) > 0 THEN ${stockAgg.avgCost} ELSE ${products.purchasePrice} END)::numeric, 2)`,
          isLowStock: sql<boolean>`COALESCE(${stockAgg.totalQty}, 0) <= ${products.minStockLevel}`,
        })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause)
        .orderBy(products.name)
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async listMovements(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      productId?: string;
      warehouseId?: string;
      movementType?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        or(
          eq(stockMovements.organizationId, organizationId),
          sql`EXISTS (
            SELECT 1 FROM business_inventories bi
            WHERE bi.inventory_id = ${stockMovements.warehouseId}
              AND bi.business_id = ${organizationId}
          )`,
        )!,
      ];
      if (query.productId) {
        conditions.push(eq(stockMovements.productId, query.productId));
      }
      if (query.warehouseId) {
        conditions.push(eq(stockMovements.warehouseId, query.warehouseId));
      }
      if (query.movementType) {
        conditions.push(eq(stockMovements.movementType, query.movementType));
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockMovements)
        .where(whereClause);

      const rows = await tx
        .select({
          id: stockMovements.id,
          productId: stockMovements.productId,
          variantId: stockMovements.variantId,
          batchId: stockMovements.batchId,
          warehouseId: stockMovements.warehouseId,
          warehouseName: warehouses.name,
          businessId: sql<string>`COALESCE(${stockMovements.businessId}, ${stockMovements.organizationId})`,
          businessName: organizations.name,
          productName: products.name,
          sku: products.sku,
          movementType: stockMovements.movementType,
          quantityChange: stockMovements.quantityChange,
          previousBalance: stockMovements.previousBalance,
          newBalance: stockMovements.newBalance,
          unitCostSnapshot: stockMovements.unitCostSnapshot,
          referenceType: stockMovements.referenceType,
          referenceId: stockMovements.referenceId,
          referenceNumber: stockMovements.referenceNumber,
          remarks: stockMovements.remarks,
          createdByName: users.fullName,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(products, eq(products.id, stockMovements.productId))
        .innerJoin(warehouses, eq(warehouses.id, stockMovements.warehouseId))
        .leftJoin(
          organizations,
          eq(organizations.id, sql`COALESCE(${stockMovements.businessId}, ${stockMovements.organizationId})`),
        )
        .innerJoin(users, eq(users.id, stockMovements.createdBy))
        .where(whereClause)
        .orderBy(desc(stockMovements.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async adjustStock(
    organizationId: string,
    userId: string,
    input: {
      productId: string;
      warehouseId?: string;
      variantId?: string | null;
      batchId?: string | null;
      adjustmentType: 'positive' | 'negative';
      quantity: number;
      unitCost?: number;
      remarks?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, input.productId), isNull(products.deletedAt)))
        .limit(1);

      if (!prod) {
        throw new NotFoundError('Product not found');
      }

      const warehouseId = input.warehouseId || (await this.getDefaultWarehouseId(tx, organizationId));
      const delta =
        input.adjustmentType === 'positive'
          ? dec(input.quantity)
          : dec(input.quantity).negated();

      const movement = await this.recordMovementInTx(tx, {
        organizationId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        batchId: input.batchId ?? null,
        warehouseId,
        movementType:
          input.adjustmentType === 'positive' ? 'positive_adjustment' : 'negative_adjustment',
        quantityDelta: delta,
        unitCost: input.unitCost ?? prod.purchasePrice,
        referenceType: 'manual_adjustment',
        remarks: input.remarks || 'Manual stock adjustment',
        userId,
      });

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'inventory.adjusted',
        entityType: 'stock_movement',
        entityId: movement.id,
        metadata: {
          productId: input.productId,
          warehouseId,
          variantId: input.variantId ?? null,
          adjustmentType: input.adjustmentType,
          quantity: input.quantity,
          newBalance: movement.newBalance,
        },
      });

      return movement;
    });
  }

  async listBatches(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      productId?: string;
      warehouseId?: string;
      nearExpiryDays?: number;
      expiredOnly?: boolean;
      includeEmpty?: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(productBatches.organizationId, organizationId)];
      if (query.productId) conditions.push(eq(productBatches.productId, query.productId));
      if (query.warehouseId) conditions.push(eq(productBatches.warehouseId, query.warehouseId));
      if (!query.includeEmpty) {
        conditions.push(sql`${productBatches.quantityAvailable} > 0`);
      }

      const today = todayIsoDate();
      if (query.expiredOnly) {
        conditions.push(sql`${productBatches.expiryDate} IS NOT NULL AND ${productBatches.expiryDate} < ${today}`);
      } else if (query.nearExpiryDays !== undefined) {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() + query.nearExpiryDays);
        const cutoffStr = cutoff.toISOString().slice(0, 10);
        conditions.push(
          sql`${productBatches.expiryDate} IS NOT NULL AND ${productBatches.expiryDate} >= ${today} AND ${productBatches.expiryDate} <= ${cutoffStr}`,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(productBatches)
        .where(whereClause);

      const rows = await tx
        .select({
          id: productBatches.id,
          productId: productBatches.productId,
          productName: products.name,
          sku: products.sku,
          variantId: productBatches.variantId,
          variantName: productVariants.name,
          warehouseId: productBatches.warehouseId,
          warehouseName: warehouses.name,
          batchNumber: productBatches.batchNumber,
          manufacturingDate: productBatches.manufacturingDate,
          expiryDate: productBatches.expiryDate,
          costPrice: productBatches.costPrice,
          quantityReceived: productBatches.quantityReceived,
          quantityAvailable: productBatches.quantityAvailable,
          stockValue: sql<string>`ROUND((${productBatches.quantityAvailable} * ${productBatches.costPrice})::numeric, 2)`,
          isExpired: sql<boolean>`${productBatches.expiryDate} IS NOT NULL AND ${productBatches.expiryDate} < ${today}`,
          createdAt: productBatches.createdAt,
        })
        .from(productBatches)
        .innerJoin(products, eq(products.id, productBatches.productId))
        .innerJoin(warehouses, eq(warehouses.id, productBatches.warehouseId))
        .leftJoin(productVariants, eq(productVariants.id, productBatches.variantId))
        .where(whereClause)
        .orderBy(asc(productBatches.expiryDate), desc(productBatches.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async createBatchInTx(
    tx: AppDb,
    input: {
      organizationId: string;
      productId: string;
      variantId?: string | null;
      warehouseId: string;
      batchNumber: string;
      manufacturingDate?: string | null;
      expiryDate?: string | null;
      costPrice: string | number | Decimal;
      quantityReceived: string | number | Decimal;
    },
  ) {
    const [existing] = await tx
      .select()
      .from(productBatches)
      .where(
        and(
          eq(productBatches.organizationId, input.organizationId),
          eq(productBatches.productId, input.productId),
          eq(productBatches.warehouseId, input.warehouseId),
          eq(productBatches.batchNumber, input.batchNumber),
        ),
      )
      .limit(1);

    if (existing) {
      const nextRec = dec(existing.quantityReceived).plus(dec(input.quantityReceived));
      const [updated] = await tx
        .update(productBatches)
        .set({
          quantityReceived: round4(nextRec),
          expiryDate: input.expiryDate ?? existing.expiryDate,
          costPrice: round4(input.costPrice),
          updatedAt: new Date(),
        })
        .where(eq(productBatches.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await tx
      .insert(productBatches)
      .values({
        organizationId: input.organizationId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        warehouseId: input.warehouseId,
        batchNumber: input.batchNumber,
        manufacturingDate: input.manufacturingDate || null,
        expiryDate: input.expiryDate || null,
        costPrice: round4(input.costPrice),
        quantityReceived: round4(input.quantityReceived),
        quantityAvailable: '0.0000',
      })
      .returning();

    return created;
  }

  async createManualBatch(
    organizationId: string,
    userId: string,
    input: {
      productId: string;
      variantId?: string | null;
      warehouseId?: string;
      batchNumber: string;
      manufacturingDate?: string | null;
      expiryDate?: string | null;
      costPrice?: number;
      quantity: number;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, input.productId), eq(products.organizationId, organizationId)))
        .limit(1);
      if (!prod) throw new NotFoundError('Product not found');

      const warehouseId = input.warehouseId || (await this.getDefaultWarehouseId(tx, organizationId));
      const costPrice = input.costPrice ?? Number(prod.purchasePrice);

      const batch = await this.createBatchInTx(tx, {
        organizationId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        warehouseId,
        batchNumber: input.batchNumber,
        manufacturingDate: input.manufacturingDate,
        expiryDate: input.expiryDate,
        costPrice,
        quantityReceived: input.quantity,
      });

      if (input.quantity > 0) {
        await this.recordMovementInTx(tx, {
          organizationId,
          productId: input.productId,
          variantId: input.variantId ?? null,
          batchId: batch.id,
          warehouseId,
          movementType: 'positive_adjustment',
          quantityDelta: input.quantity,
          unitCost: costPrice,
          referenceType: 'batch',
          referenceId: batch.id,
          referenceNumber: batch.batchNumber,
          remarks: `Batch ${batch.batchNumber} stock added`,
          userId,
        });
      }

      return batch;
    });
  }
}

export { round2 };
