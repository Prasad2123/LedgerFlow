import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  businessInventories,
  products,
  productVariants,
  stockBalances,
  stockTransferItems,
  stockTransfers,
  users,
  warehouses,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';

export interface CreateTransferInput {
  fromWarehouseId: string;
  toWarehouseId: string;
  transferDate?: string;
  dispatchImmediately?: boolean;
  notes?: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
  }>;
}

export class TransferService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  private async adjustInTransit(
    tx: AppDb,
    input: {
      organizationId: string;
      warehouseId: string;
      productId: string;
      variantId: string | null;
      delta: number;
    },
  ) {
    const [prod] = await tx
      .select({ organizationId: products.organizationId })
      .from(products)
      .where(eq(products.id, input.productId))
      .limit(1);
    const stockOwnerOrgId = prod?.organizationId ?? input.organizationId;

    await tx
      .insert(stockBalances)
      .values({
        organizationId: stockOwnerOrgId,
        productId: input.productId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        quantity: '0.0000',
        inTransitQuantity: '0.0000',
        avgCost: '0.0000',
      })
      .onConflictDoNothing();

    const lockRes = input.variantId
      ? await tx.execute(sql`
          SELECT id, in_transit_quantity
          FROM stock_balances
          WHERE organization_id = ${stockOwnerOrgId}
            AND product_id = ${input.productId}
            AND warehouse_id = ${input.warehouseId}
            AND variant_id = ${input.variantId}
          FOR UPDATE
        `)
      : await tx.execute(sql`
          SELECT id, in_transit_quantity
          FROM stock_balances
          WHERE organization_id = ${stockOwnerOrgId}
            AND product_id = ${input.productId}
            AND warehouse_id = ${input.warehouseId}
            AND variant_id IS NULL
          FOR UPDATE
        `);

    const row = (lockRes.rows?.[0] ?? null) as { id: string; in_transit_quantity: string } | null;
    if (!row) throw new NotFoundError('Destination stock balance record not found');

    const nextInTransit = dec(row.in_transit_quantity).plus(dec(input.delta));
    await tx
      .update(stockBalances)
      .set({
        inTransitQuantity: round4(nextInTransit.lt(0) ? dec(0) : nextInTransit),
        updatedAt: new Date(),
      })
      .where(eq(stockBalances.id, row.id));
  }

  async listTransfers(
    organizationId: string,
    query: { page: number; limit: number; status?: string; search?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(stockTransfers.organizationId, organizationId)];
      if (query.status) conditions.push(eq(stockTransfers.status, query.status));
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(sql`${stockTransfers.transferNumber} ILIKE ${p}`);
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockTransfers)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(stockTransfers)
        .where(whereClause)
        .orderBy(desc(stockTransfers.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const whRows = await tx
        .select({ id: warehouses.id, name: warehouses.name, code: warehouses.code })
        .from(warehouses)
        .where(eq(warehouses.organizationId, organizationId));
      const whMap = new Map(whRows.map((w) => [w.id, w]));

      const enriched = rows.map((r) => ({
        ...r,
        fromWarehouseId: r.sourceWarehouseId,
        toWarehouseId: r.destinationWarehouseId,
        fromWarehouseName: whMap.get(r.sourceWarehouseId)?.name ?? 'Warehouse',
        toWarehouseName: whMap.get(r.destinationWarehouseId)?.name ?? 'Warehouse',
      }));

      return buildPaginatedResult(enriched, count, query.page, query.limit);
    });
  }

  async getTransferById(organizationId: string, transferId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [transfer] = await tx
        .select()
        .from(stockTransfers)
        .where(
          and(eq(stockTransfers.id, transferId), eq(stockTransfers.organizationId, organizationId)),
        )
        .limit(1);
      if (!transfer) throw new NotFoundError('Stock transfer not found');

      const [fromWh] = await tx
        .select({ id: warehouses.id, name: warehouses.name, code: warehouses.code })
        .from(warehouses)
        .where(eq(warehouses.id, transfer.sourceWarehouseId))
        .limit(1);
      const [toWh] = await tx
        .select({ id: warehouses.id, name: warehouses.name, code: warehouses.code })
        .from(warehouses)
        .where(eq(warehouses.id, transfer.destinationWarehouseId))
        .limit(1);

      const items = await tx
        .select({
          id: stockTransferItems.id,
          productId: stockTransferItems.productId,
          productName: products.name,
          sku: products.sku,
          variantId: stockTransferItems.variantId,
          variantName: productVariants.name,
          quantity: stockTransferItems.quantity,
          receivedQuantity: stockTransferItems.receivedQuantity,
        })
        .from(stockTransferItems)
        .innerJoin(products, eq(products.id, stockTransferItems.productId))
        .leftJoin(productVariants, eq(productVariants.id, stockTransferItems.variantId))
        .where(eq(stockTransferItems.transferId, transferId));

      const [creator] = await tx
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, transfer.createdBy))
        .limit(1);

      return {
        ...transfer,
        fromWarehouseId: transfer.sourceWarehouseId,
        toWarehouseId: transfer.destinationWarehouseId,
        fromWarehouse: fromWh,
        toWarehouse: toWh,
        createdByName: creator?.fullName ?? 'User',
        items,
      };
    });
  }

  async createTransfer(organizationId: string, userId: string, input: CreateTransferInput) {
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestError('Source and destination warehouses must be different');
    }
    if (!input.items.length) {
      throw new BadRequestError('At least one product item is required');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const whRows = await tx
        .select({ id: warehouses.id })
        .from(warehouses)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, warehouses.id),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .where(
          and(
            eq(warehouses.isActive, true),
            inArray(warehouses.id, [input.fromWarehouseId, input.toWarehouseId]),
          ),
        );
      if (whRows.length < 2) {
        throw new BadRequestError('Both source and destination warehouses must be active and linked to this business');
      }

      const productIds = [...new Set(input.items.map((i) => i.productId))];
      const prodRows = await tx
        .select()
        .from(products)
        .where(and(inArray(products.id, productIds), isNull(products.deletedAt)));
      const prodMap = new Map(prodRows.map((p) => [p.id, p]));
      for (const item of input.items) {
        if (!prodMap.has(item.productId)) {
          throw new BadRequestError(`Invalid product in transfer: ${item.productId}`);
        }
      }

      const transferDate = input.transferDate || todayIsoDate();
      const transferNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'transfer',
        financialYear: getFinancialYear(transferDate),
        prefix: 'TRF',
      });

      const [transfer] = await tx
        .insert(stockTransfers)
        .values({
          organizationId,
          transferNumber,
          sourceWarehouseId: input.fromWarehouseId,
          destinationWarehouseId: input.toWarehouseId,
          status: 'draft',
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      await tx.insert(stockTransferItems).values(
        input.items.map((item) => ({
          organizationId,
          transferId: transfer.id,
          productId: item.productId,
          variantId: item.variantId ?? null,
          quantity: round4(item.quantity),
          receivedQuantity: '0.0000',
        })),
      );

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'transfer.created',
        entityType: 'stock_transfer',
        entityId: transfer.id,
        metadata: { transferNumber },
      });

      if (input.dispatchImmediately) {
        return this.dispatchTransferInTx(tx, organizationId, userId, transfer.id);
      }

      return transfer;
    });
  }

  private async dispatchTransferInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    transferId: string,
  ) {
    const [transfer] = await tx
      .select()
      .from(stockTransfers)
      .where(
        and(eq(stockTransfers.id, transferId), eq(stockTransfers.organizationId, organizationId)),
      )
      .limit(1);

    if (!transfer) throw new NotFoundError('Stock transfer not found');
    if (transfer.status !== 'draft' && transfer.status !== 'pending') {
      throw new ConflictError(`Cannot dispatch transfer in "${transfer.status}" status`);
    }

    const items = await tx
      .select()
      .from(stockTransferItems)
      .where(eq(stockTransferItems.transferId, transferId));

    for (const item of items) {
      await this.inventoryService.recordMovementInTx(tx, {
        organizationId,
        productId: item.productId,
        variantId: item.variantId,
        warehouseId: transfer.sourceWarehouseId,
        movementType: 'transfer_out',
        quantityDelta: dec(item.quantity).negated(),
        referenceType: 'stock_transfer',
        referenceId: transfer.id,
        referenceNumber: transfer.transferNumber,
        remarks: `Dispatched transfer ${transfer.transferNumber}`,
        userId,
      });

      await this.adjustInTransit(tx, {
        organizationId,
        warehouseId: transfer.destinationWarehouseId,
        productId: item.productId,
        variantId: item.variantId,
        delta: Number(item.quantity),
      });
    }

    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: 'in_transit',
        dispatchedAt: new Date(),
        dispatchedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(stockTransfers.id, transferId))
      .returning();

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: 'transfer.dispatched',
      entityType: 'stock_transfer',
      entityId: transfer.id,
      metadata: { transferNumber: transfer.transferNumber },
    });

    return updated;
  }

  async dispatchTransfer(organizationId: string, userId: string, transferId: string) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.dispatchTransferInTx(tx, organizationId, userId, transferId),
    );
  }

  async receiveTransfer(organizationId: string, userId: string, transferId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [transfer] = await tx
        .select()
        .from(stockTransfers)
        .where(
          and(eq(stockTransfers.id, transferId), eq(stockTransfers.organizationId, organizationId)),
        )
        .limit(1);

      if (!transfer) throw new NotFoundError('Stock transfer not found');
      if (transfer.status !== 'in_transit' && transfer.status !== 'dispatched') {
        throw new ConflictError(`Transfer cannot be received in "${transfer.status}" status`);
      }

      const items = await tx
        .select()
        .from(stockTransferItems)
        .where(eq(stockTransferItems.transferId, transferId));

      for (const item of items) {
        const [srcBal] = await tx
          .select({ avgCost: stockBalances.avgCost })
          .from(stockBalances)
          .where(
            and(
              eq(stockBalances.warehouseId, transfer.sourceWarehouseId),
              eq(stockBalances.productId, item.productId),
            ),
          )
          .limit(1);

        const [prod] = await tx
          .select({ purchasePrice: products.purchasePrice })
          .from(products)
          .where(eq(products.id, item.productId))
          .limit(1);

        const transferCost =
          srcBal && Number(srcBal.avgCost) > 0 ? srcBal.avgCost : (prod?.purchasePrice ?? '0');

        await this.adjustInTransit(tx, {
          organizationId,
          warehouseId: transfer.destinationWarehouseId,
          productId: item.productId,
          variantId: item.variantId,
          delta: -Number(item.quantity),
        });

        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: transfer.destinationWarehouseId,
          movementType: 'transfer_in',
          quantityDelta: item.quantity,
          unitCost: transferCost,
          referenceType: 'stock_transfer',
          referenceId: transfer.id,
          referenceNumber: transfer.transferNumber,
          remarks: `Received transfer ${transfer.transferNumber}`,
          userId,
        });

        await tx
          .update(stockTransferItems)
          .set({ receivedQuantity: item.quantity })
          .where(eq(stockTransferItems.id, item.id));
      }

      const [updated] = await tx
        .update(stockTransfers)
        .set({
          status: 'received',
          receivedAt: new Date(),
          receivedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(stockTransfers.id, transferId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'transfer.received',
        entityType: 'stock_transfer',
        entityId: transfer.id,
        metadata: { transferNumber: transfer.transferNumber },
      });

      return updated;
    });
  }

  async cancelTransfer(organizationId: string, userId: string, transferId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [transfer] = await tx
        .select()
        .from(stockTransfers)
        .where(
          and(eq(stockTransfers.id, transferId), eq(stockTransfers.organizationId, organizationId)),
        )
        .limit(1);

      if (!transfer) throw new NotFoundError('Stock transfer not found');
      if (transfer.status === 'received' || transfer.status === 'cancelled') {
        throw new ConflictError(`Transfer in "${transfer.status}" status cannot be cancelled`);
      }

      if (transfer.status === 'in_transit' || transfer.status === 'dispatched') {
        const items = await tx
          .select()
          .from(stockTransferItems)
          .where(eq(stockTransferItems.transferId, transferId));

        for (const item of items) {
          await this.adjustInTransit(tx, {
            organizationId,
            warehouseId: transfer.destinationWarehouseId,
            productId: item.productId,
            variantId: item.variantId,
            delta: -Number(item.quantity),
          });

          await this.inventoryService.recordMovementInTx(tx, {
            organizationId,
            productId: item.productId,
            variantId: item.variantId,
            warehouseId: transfer.sourceWarehouseId,
            movementType: 'transfer_in',
            quantityDelta: item.quantity,
            referenceType: 'stock_transfer_cancel',
            referenceId: transfer.id,
            referenceNumber: transfer.transferNumber,
            remarks: `Cancelled in-transit transfer ${transfer.transferNumber}`,
            userId,
          });
        }
      }

      const [updated] = await tx
        .update(stockTransfers)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(stockTransfers.id, transferId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'transfer.cancelled',
        entityType: 'stock_transfer',
        entityId: transfer.id,
      });

      return updated;
    });
  }
}
