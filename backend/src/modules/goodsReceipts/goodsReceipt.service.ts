import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  goodsReceiptItems,
  goodsReceipts,
  organizations,
  products,
  productVariants,
  purchaseOrderItems,
  purchaseOrders,
  purchases,
  suppliers,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchases/purchase.service.js';

export interface CreateGoodsReceiptInput {
  supplierId: string;
  purchaseOrderId?: string | null;
  warehouseId?: string;
  receiptDate?: string;
  notes?: string;
  createPurchaseBill?: boolean;
  supplierInvoiceNumber?: string;
  items: Array<{
    purchaseOrderItemId?: string | null;
    productId: string;
    variantId?: string | null;
    receivedQuantity: number;
    damagedQuantity?: number;
    unitCost: number;
    batchNumber?: string;
    expiryDate?: string;
  }>;
}

export class GoodsReceiptService {
  private readonly inventoryService: InventoryService;
  private readonly purchaseService: PurchaseService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
    this.purchaseService = new PurchaseService(dbProvider);
  }

  async listGoodsReceipts(
    organizationId: string,
    query: { page: number; limit: number; search?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(goodsReceipts.organizationId, organizationId)];
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(ilike(goodsReceipts.grnNumber, p), ilike(suppliers.name, p))!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(goodsReceipts)
        .innerJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
        .where(whereClause);

      const rows = await tx
        .select({
          id: goodsReceipts.id,
          grnNumber: goodsReceipts.grnNumber,
          receiptDate: goodsReceipts.receiptDate,
          purchaseOrderId: goodsReceipts.purchaseOrderId,
          poNumber: purchaseOrders.poNumber,
          supplierId: goodsReceipts.supplierId,
          supplierName: suppliers.name,
          warehouseId: goodsReceipts.warehouseId,
          warehouseName: warehouses.name,
          notes: goodsReceipts.notes,
          createdAt: goodsReceipts.createdAt,
        })
        .from(goodsReceipts)
        .innerJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
        .innerJoin(warehouses, eq(warehouses.id, goodsReceipts.warehouseId))
        .leftJoin(purchaseOrders, eq(purchaseOrders.id, goodsReceipts.purchaseOrderId))
        .where(whereClause)
        .orderBy(desc(goodsReceipts.receiptDate), desc(goodsReceipts.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getGoodsReceiptById(organizationId: string, grnId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [grn] = await tx
        .select({
          id: goodsReceipts.id,
          grnNumber: goodsReceipts.grnNumber,
          receiptDate: goodsReceipts.receiptDate,
          purchaseOrderId: goodsReceipts.purchaseOrderId,
          poNumber: purchaseOrders.poNumber,
          supplierId: goodsReceipts.supplierId,
          supplierName: suppliers.name,
          warehouseId: goodsReceipts.warehouseId,
          warehouseName: warehouses.name,
          notes: goodsReceipts.notes,
          createdAt: goodsReceipts.createdAt,
        })
        .from(goodsReceipts)
        .innerJoin(suppliers, eq(suppliers.id, goodsReceipts.supplierId))
        .innerJoin(warehouses, eq(warehouses.id, goodsReceipts.warehouseId))
        .leftJoin(purchaseOrders, eq(purchaseOrders.id, goodsReceipts.purchaseOrderId))
        .where(and(eq(goodsReceipts.id, grnId), eq(goodsReceipts.organizationId, organizationId)))
        .limit(1);

      if (!grn) throw new NotFoundError('Goods receipt not found');

      const items = await tx
        .select({
          id: goodsReceiptItems.id,
          purchaseOrderItemId: goodsReceiptItems.purchaseOrderItemId,
          productId: goodsReceiptItems.productId,
          productName: products.name,
          sku: products.sku,
          variantId: goodsReceiptItems.variantId,
          variantName: productVariants.name,
          receivedQuantity: goodsReceiptItems.receivedQuantity,
          damagedQuantity: goodsReceiptItems.damagedQuantity,
          unitCost: goodsReceiptItems.unitCost,
          batchNumber: goodsReceiptItems.batchNumber,
          expiryDate: goodsReceiptItems.expiryDate,
        })
        .from(goodsReceiptItems)
        .innerJoin(products, eq(products.id, goodsReceiptItems.productId))
        .leftJoin(productVariants, eq(productVariants.id, goodsReceiptItems.variantId))
        .where(eq(goodsReceiptItems.goodsReceiptId, grnId));

      const [linkedBill] = await tx
        .select({ id: purchases.id, purchaseNumber: purchases.purchaseNumber })
        .from(purchases)
        .where(and(eq(purchases.goodsReceiptId, grnId), eq(purchases.organizationId, organizationId)))
        .limit(1);

      return { goodsReceipt: grn, items, linkedBill: linkedBill ?? null };
    });
  }

  async createGoodsReceipt(
    organizationId: string,
    userId: string,
    input: CreateGoodsReceiptInput,
  ) {
    if (!input.items.length) {
      throw new BadRequestError('At least one receipt line item is required');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [supplier] = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, organizationId)))
        .limit(1);
      if (!supplier) throw new NotFoundError('Supplier not found');

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      let poRow: typeof purchaseOrders.$inferSelect | null = null;
      let poItemMap = new Map<string, typeof purchaseOrderItems.$inferSelect>();

      if (input.purchaseOrderId) {
        await tx.execute(sql`
          SELECT id FROM purchase_orders
          WHERE id = ${input.purchaseOrderId} AND organization_id = ${organizationId}
          FOR UPDATE
        `);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.id, input.purchaseOrderId),
              eq(purchaseOrders.organizationId, organizationId),
            ),
          )
          .limit(1);
        if (!po) throw new NotFoundError('Purchase order not found');
        if (po.status === 'cancelled' || po.status === 'received') {
          throw new ConflictError(`Purchase order is already "${po.status}"`);
        }
        poRow = po;
        const poItems = await tx
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.purchaseOrderId, po.id));
        poItemMap = new Map(poItems.map((i) => [i.id, i]));
      }

      const warehouseId =
        input.warehouseId ||
        poRow?.warehouseId ||
        (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));

      const receiptDate = input.receiptDate || todayIsoDate();
      const grnNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'goods_receipt',
        financialYear: getFinancialYear(receiptDate, org?.fyStart ?? 4),
        prefix: 'GRN',
      });

      const [grn] = await tx
        .insert(goodsReceipts)
        .values({
          organizationId,
          purchaseOrderId: poRow?.id ?? null,
          supplierId: supplier.id,
          warehouseId,
          grnNumber,
          receiptDate,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      const insertedItems: Array<typeof goodsReceiptItems.$inferSelect & { batchId: string | null }> = [];
      for (const line of input.items) {
        const recQty = dec(line.receivedQuantity);
        const dmgQty = dec(line.damagedQuantity ?? 0);
        if (recQty.lt(0) || dmgQty.lt(0) || (recQty.isZero() && dmgQty.isZero())) {
          throw new BadRequestError('Received or damaged quantity must be greater than zero');
        }

        if (line.purchaseOrderItemId) {
          const poItem = poItemMap.get(line.purchaseOrderItemId);
          if (!poItem) {
            throw new BadRequestError(`Purchase order item not found: ${line.purchaseOrderItemId}`);
          }
          const remaining = dec(poItem.orderedQuantity).minus(dec(poItem.receivedQuantity));
          const totalHandled = recQty.plus(dmgQty);
          if (totalHandled.gt(remaining)) {
            throw new BadRequestError(
              `Receipt quantity (${totalHandled.toFixed(2)}) exceeds PO remaining (${remaining.toFixed(2)}) for ${poItem.productNameSnapshot}`,
            );
          }
          await tx
            .update(purchaseOrderItems)
            .set({
              receivedQuantity: round4(dec(poItem.receivedQuantity).plus(totalHandled)),
            })
            .where(eq(purchaseOrderItems.id, poItem.id));
        }

        let batchId: string | null = null;
        if (line.batchNumber && recQty.gt(0)) {
          const batch = await this.inventoryService.createBatchInTx(tx, {
            organizationId,
            productId: line.productId,
            variantId: line.variantId ?? null,
            warehouseId,
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate ?? null,
            costPrice: line.unitCost,
            quantityReceived: recQty,
          });
          batchId = batch.id;
        }

        const [grnItem] = await tx
          .insert(goodsReceiptItems)
          .values({
            organizationId,
            goodsReceiptId: grn.id,
            purchaseOrderItemId: line.purchaseOrderItemId ?? null,
            productId: line.productId,
            variantId: line.variantId ?? null,
            receivedQuantity: round4(recQty),
            damagedQuantity: round4(dmgQty),
            unitCost: round4(line.unitCost),
            batchNumber: line.batchNumber || null,
            expiryDate: line.expiryDate || null,
          })
          .returning();
        insertedItems.push({ ...grnItem, batchId });

        if (recQty.gt(0)) {
          await this.inventoryService.recordMovementInTx(tx, {
            organizationId,
            productId: line.productId,
            variantId: line.variantId ?? null,
            batchId,
            warehouseId,
            movementType: 'purchase_received',
            quantityDelta: recQty,
            unitCost: line.unitCost,
            referenceType: 'goods_receipt',
            referenceId: grn.id,
            referenceNumber: grn.grnNumber,
            remarks: `Goods receipt ${grnNumber}${dmgQty.gt(0) ? ` (damaged rejected: ${dmgQty.toFixed(2)})` : ''}`,
            userId,
          });
        }
      }

      if (poRow) {
        const refreshedPoItems = await tx
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.purchaseOrderId, poRow.id));

        const allReceived = refreshedPoItems.every((i) =>
          dec(i.receivedQuantity).gte(dec(i.orderedQuantity)),
        );
        await tx
          .update(purchaseOrders)
          .set({
            status: allReceived ? 'received' : 'partially_received',
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, poRow.id));
      }

      let linkedBill = null;
      if (input.createPurchaseBill) {
        const billItems = insertedItems
          .filter((i) => Number(i.receivedQuantity) > 0)
          .map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            batchId: i.batchId,
            quantity: Number(i.receivedQuantity),
            unitCost: Number(i.unitCost),
          }));

        if (billItems.length > 0) {
          const billRes = await this.purchaseService.createPurchaseInTx(
            tx,
            organizationId,
            userId,
            {
              supplierId: supplier.id,
              warehouseId,
              purchaseOrderId: poRow?.id ?? null,
              goodsReceiptId: grn.id,
              supplierInvoiceNumber: input.supplierInvoiceNumber,
              purchaseDate: receiptDate,
              receiveImmediately: true,
              skipStockReceipt: true,
              notes: `Bill generated from GRN ${grnNumber}`,
              items: billItems,
            },
          );
          linkedBill = billRes.purchase;
        }
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'goods_receipt.created',
        entityType: 'goods_receipt',
        entityId: grn.id,
        metadata: { grnNumber, purchaseOrderId: poRow?.id ?? null },
      });

      return { goodsReceipt: grn, items: insertedItems, linkedBill };
    });
  }

  async createBillFromGrn(
    organizationId: string,
    userId: string,
    grnId: string,
    input?: { supplierInvoiceNumber?: string; supplierInvoiceDate?: string; dueDate?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [grn] = await tx
        .select()
        .from(goodsReceipts)
        .where(and(eq(goodsReceipts.id, grnId), eq(goodsReceipts.organizationId, organizationId)))
        .limit(1);
      if (!grn) throw new NotFoundError('Goods receipt not found');

      const [existingBill] = await tx
        .select({ id: purchases.id })
        .from(purchases)
        .where(and(eq(purchases.goodsReceiptId, grnId), eq(purchases.organizationId, organizationId)))
        .limit(1);
      if (existingBill) {
        throw new ConflictError('A purchase bill has already been created for this goods receipt');
      }

      const grnItems = await tx
        .select()
        .from(goodsReceiptItems)
        .where(eq(goodsReceiptItems.goodsReceiptId, grnId));

      const billItems = grnItems
        .filter((i) => Number(i.receivedQuantity) > 0)
        .map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          batchNumber: i.batchNumber ?? undefined,
          expiryDate: i.expiryDate ?? undefined,
          quantity: Number(i.receivedQuantity),
          unitCost: Number(i.unitCost),
        }));

      if (!billItems.length) {
        throw new BadRequestError('No received quantity available to bill on this GRN');
      }

      return this.purchaseService.createPurchaseInTx(tx, organizationId, userId, {
        supplierId: grn.supplierId,
        warehouseId: grn.warehouseId,
        purchaseOrderId: grn.purchaseOrderId,
        goodsReceiptId: grn.id,
        supplierInvoiceNumber: input?.supplierInvoiceNumber,
        supplierInvoiceDate: input?.supplierInvoiceDate,
        dueDate: input?.dueDate,
        purchaseDate: grn.receiptDate,
        receiveImmediately: true,
        skipStockReceipt: true,
        notes: `Bill created from GRN ${grn.grnNumber}`,
        items: billItems,
      });
    });
  }
}
