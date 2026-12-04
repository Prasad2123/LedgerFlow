import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  approvalRequests,
  products,
  productVariants,
  stockBalances,
  stockCountItems,
  stockCounts,
  warehouses,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';

export class StockCountService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listCounts(
    organizationId: string,
    query: { page: number; limit: number; status?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(stockCounts.organizationId, organizationId)];
      if (query.status) conditions.push(eq(stockCounts.status, query.status));
      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockCounts)
        .where(whereClause);

      const rows = await tx
        .select({
          id: stockCounts.id,
          countNumber: stockCounts.countNumber,
          warehouseId: stockCounts.warehouseId,
          warehouseName: warehouses.name,
          status: stockCounts.status,
          notes: stockCounts.notes,
          submittedAt: stockCounts.submittedAt,
          appliedAt: stockCounts.appliedAt,
          createdAt: stockCounts.createdAt,
        })
        .from(stockCounts)
        .innerJoin(warehouses, eq(warehouses.id, stockCounts.warehouseId))
        .where(whereClause)
        .orderBy(desc(stockCounts.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  private async getCountByIdInTx(tx: AppDb, organizationId: string, countId: string) {
    const [session] = await tx
      .select({
        id: stockCounts.id,
        countNumber: stockCounts.countNumber,
        warehouseId: stockCounts.warehouseId,
        warehouseName: warehouses.name,
        status: stockCounts.status,
        notes: stockCounts.notes,
        submittedAt: stockCounts.submittedAt,
        appliedAt: stockCounts.appliedAt,
        createdAt: stockCounts.createdAt,
      })
      .from(stockCounts)
      .innerJoin(warehouses, eq(warehouses.id, stockCounts.warehouseId))
      .where(and(eq(stockCounts.id, countId), eq(stockCounts.organizationId, organizationId)))
      .limit(1);

    if (!session) throw new NotFoundError('Stock count session not found');

    const items = await tx
      .select({
        id: stockCountItems.id,
        productId: stockCountItems.productId,
        productName: products.name,
        sku: products.sku,
        variantId: stockCountItems.variantId,
        variantName: productVariants.name,
        expectedQuantity: stockCountItems.expectedQuantity,
        physicalQuantity: stockCountItems.physicalQuantity,
        varianceQuantity: stockCountItems.varianceQuantity,
        remarks: stockCountItems.remarks,
      })
      .from(stockCountItems)
      .innerJoin(products, eq(products.id, stockCountItems.productId))
      .leftJoin(productVariants, eq(productVariants.id, stockCountItems.variantId))
      .where(eq(stockCountItems.stockCountId, countId));

    return { ...session, items };
  }

  async getCountById(organizationId: string, countId: string) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.getCountByIdInTx(tx, organizationId, countId),
    );
  }

  async createCountSession(
    organizationId: string,
    userId: string,
    input: {
      warehouseId: string;
      notes?: string;
      productIds?: string[];
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [wh] = await tx
        .select()
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, input.warehouseId),
            eq(warehouses.organizationId, organizationId),
            eq(warehouses.isActive, true),
          ),
        )
        .limit(1);
      if (!wh) throw new NotFoundError('Warehouse not found');

      const prodConditions = [
        eq(products.organizationId, organizationId),
        eq(products.status, 'active'),
        isNull(products.deletedAt),
      ];
      if (input.productIds && input.productIds.length > 0) {
        prodConditions.push(inArray(products.id, input.productIds));
      }

      const prodRows = await tx
        .select({
          id: products.id,
          balanceQty: sql<string>`COALESCE(${stockBalances.quantity}, 0)`,
        })
        .from(products)
        .leftJoin(
          stockBalances,
          and(
            eq(stockBalances.productId, products.id),
            eq(stockBalances.warehouseId, input.warehouseId),
            isNull(stockBalances.variantId),
          ),
        )
        .where(and(...prodConditions));

      if (prodRows.length === 0) {
        throw new BadRequestError('No active products available for stock count');
      }

      const countNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'stock_count',
        financialYear: getFinancialYear(todayIsoDate()),
        prefix: 'CNT',
      });

      const [session] = await tx
        .insert(stockCounts)
        .values({
          organizationId,
          warehouseId: input.warehouseId,
          countNumber,
          status: 'draft',
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      await tx.insert(stockCountItems).values(
        prodRows.map((p) => ({
          organizationId,
          stockCountId: session.id,
          productId: p.id,
          variantId: null,
          expectedQuantity: round4(p.balanceQty),
          physicalQuantity: round4(p.balanceQty),
          varianceQuantity: '0.0000',
        })),
      );

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'stock_count.created',
        entityType: 'stock_count',
        entityId: session.id,
        metadata: { countNumber, itemCount: prodRows.length },
      });

      return this.getCountByIdInTx(tx, organizationId, session.id);
    });
  }

  async updateCountItems(
    organizationId: string,
    userId: string,
    countId: string,
    entries: Array<{ itemId: string; countedQuantity: number; remarks?: string | null }>,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [session] = await tx
        .select()
        .from(stockCounts)
        .where(and(eq(stockCounts.id, countId), eq(stockCounts.organizationId, organizationId)))
        .limit(1);
      if (!session) throw new NotFoundError('Stock count session not found');
      if (session.status !== 'draft') {
        throw new ConflictError(`Cannot modify entries while count is "${session.status}"`);
      }

      const existingItems = await tx
        .select()
        .from(stockCountItems)
        .where(eq(stockCountItems.stockCountId, countId));
      const itemMap = new Map(existingItems.map((i) => [i.id, i]));

      for (const entry of entries) {
        const existing = itemMap.get(entry.itemId);
        if (!existing) continue;
        const counted = dec(entry.countedQuantity);
        const variance = counted.minus(dec(existing.expectedQuantity));
        await tx
          .update(stockCountItems)
          .set({
            physicalQuantity: round4(counted),
            varianceQuantity: round4(variance),
            remarks: entry.remarks !== undefined ? entry.remarks : existing.remarks,
          })
          .where(eq(stockCountItems.id, existing.id));
      }

      await tx
        .update(stockCounts)
        .set({ updatedAt: new Date() })
        .where(eq(stockCounts.id, countId));

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'stock_count.entries_updated',
        entityType: 'stock_count',
        entityId: countId,
      });

      return this.getCountByIdInTx(tx, organizationId, countId);
    });
  }

  async submitCount(organizationId: string, userId: string, countId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [session] = await tx
        .select()
        .from(stockCounts)
        .where(and(eq(stockCounts.id, countId), eq(stockCounts.organizationId, organizationId)))
        .limit(1);
      if (!session) throw new NotFoundError('Stock count session not found');
      if (session.status !== 'draft') {
        throw new ConflictError(`Cannot submit count in "${session.status}" status`);
      }

      const items = await tx
        .select()
        .from(stockCountItems)
        .where(eq(stockCountItems.stockCountId, countId));

      const totalVarianceAbs = items.reduce(
        (acc, i) => acc.plus(dec(i.varianceQuantity ?? 0).abs()),
        dec(0),
      );

      await tx
        .update(stockCounts)
        .set({ status: 'submitted', submittedAt: new Date(), updatedAt: new Date() })
        .where(eq(stockCounts.id, countId));

      await tx.insert(approvalRequests).values({
        organizationId,
        entityType: 'stock_count',
        entityId: countId,
        referenceNumber: session.countNumber,
        requestedAction: 'apply_stock_count',
        requestedBy: userId,
        status: 'pending',
        reason: `Stock count variance review (total unit variance: ${totalVarianceAbs.toFixed(2)})`,
        metadata: { countId, countNumber: session.countNumber, warehouseId: session.warehouseId },
      });

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'stock_count.submitted',
        entityType: 'stock_count',
        entityId: countId,
      });

      return this.getCountByIdInTx(tx, organizationId, countId);
    });
  }

  async applyCountInTx(tx: AppDb, organizationId: string, reviewerUserId: string, countId: string) {
    const [session] = await tx
      .select()
      .from(stockCounts)
      .where(and(eq(stockCounts.id, countId), eq(stockCounts.organizationId, organizationId)))
      .limit(1);
    if (!session) throw new NotFoundError('Stock count session not found');
    if (['approved', 'applied', 'rejected'].includes(session.status)) {
      throw new ConflictError(`Stock count already ${session.status}`);
    }

    const items = await tx
      .select()
      .from(stockCountItems)
      .where(eq(stockCountItems.stockCountId, countId));

    for (const item of items) {
      const variance = dec(item.varianceQuantity ?? 0);
      if (!variance.isZero()) {
        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: session.warehouseId,
          movementType: 'stock_count_adjustment',
          quantityDelta: variance,
          referenceType: 'stock_count',
          referenceId: session.id,
          referenceNumber: session.countNumber,
          remarks: `Stock count reconciliation (${session.countNumber})`,
          userId: reviewerUserId,
          allowNegativeOverride: false,
        });
      }
    }

    const [updated] = await tx
      .update(stockCounts)
      .set({
        status: 'applied',
        approvedBy: reviewerUserId,
        appliedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(stockCounts.id, countId))
      .returning();

    await tx
      .update(approvalRequests)
      .set({
        status: 'approved',
        approverId: reviewerUserId,
        decidedAt: new Date(),
      })
      .where(
        and(
          eq(approvalRequests.organizationId, organizationId),
          eq(approvalRequests.entityType, 'stock_count'),
          eq(approvalRequests.entityId, countId),
          eq(approvalRequests.status, 'pending'),
        ),
      );

    await writeAuditLog(tx, {
      organizationId,
      userId: reviewerUserId,
      action: 'stock_count.approved',
      entityType: 'stock_count',
      entityId: countId,
    });

    return updated;
  }

  async approveAndApplyCount(organizationId: string, reviewerUserId: string, countId: string) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.applyCountInTx(tx, organizationId, reviewerUserId, countId),
    );
  }

  async rejectCount(organizationId: string, reviewerUserId: string, countId: string, notes?: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [session] = await tx
        .select()
        .from(stockCounts)
        .where(and(eq(stockCounts.id, countId), eq(stockCounts.organizationId, organizationId)))
        .limit(1);
      if (!session) throw new NotFoundError('Stock count session not found');
      if (session.status === 'approved' || session.status === 'rejected') {
        throw new ConflictError(`Stock count already ${session.status}`);
      }

      const [updated] = await tx
        .update(stockCounts)
        .set({ status: 'rejected', updatedAt: new Date() })
        .where(eq(stockCounts.id, countId))
        .returning();

      await tx
        .update(approvalRequests)
        .set({
          status: 'rejected',
          approverId: reviewerUserId,
          decisionNotes: notes || 'Stock count rejected',
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(approvalRequests.organizationId, organizationId),
            eq(approvalRequests.entityType, 'stock_count'),
            eq(approvalRequests.entityId, countId),
            eq(approvalRequests.status, 'pending'),
          ),
        );

      return updated;
    });
  }
}
