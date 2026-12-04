import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  invoiceSettings,
  organizations,
  products,
  productVariants,
  purchaseItems,
  purchases,
  suppliers,
  units,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PaymentService, type PaymentMethod } from '../payments/payment.service.js';

export interface PurchaseLineInput {
  productId: string;
  variantId?: string | null;
  batchId?: string | null;
  batchNumber?: string;
  expiryDate?: string;
  hsnSac?: string | null;
  quantity: number;
  unitCost: number;
  discountAmount?: number;
  taxRate?: number;
}

export interface PurchaseInput {
  supplierId: string;
  warehouseId?: string;
  purchaseOrderId?: string | null;
  goodsReceiptId?: string | null;
  supplierInvoiceNumber?: string;
  supplierInvoiceDate?: string;
  purchaseDate?: string;
  dueDate?: string;
  discountAmount?: number;
  shippingCharges?: number;
  additionalCharges?: number;
  notes?: string;
  items: PurchaseLineInput[];
  receiveImmediately?: boolean;
  skipStockReceipt?: boolean;
  initialPayment?: {
    amount: number;
    paymentMethod: PaymentMethod;
    referenceNumber?: string;
  };
}

export class PurchaseService {
  private readonly inventoryService: InventoryService;
  private readonly paymentService: PaymentService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
    this.paymentService = new PaymentService(dbProvider);
  }

  async listPurchases(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(purchases.organizationId, organizationId), isNull(purchases.deletedAt)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(purchases.status, query.status));
      }
      if (query.fromDate) conditions.push(sql`${purchases.purchaseDate} >= ${query.fromDate}`);
      if (query.toDate) conditions.push(sql`${purchases.purchaseDate} <= ${query.toDate}`);
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(purchases.purchaseNumber, pattern),
            ilike(purchases.supplierNameSnapshot, pattern),
            ilike(purchases.supplierInvoiceNumber, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchases)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(purchases)
        .where(whereClause)
        .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getPurchaseById(organizationId: string, purchaseId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [purchase] = await tx
        .select()
        .from(purchases)
        .where(and(eq(purchases.id, purchaseId), eq(purchases.organizationId, organizationId)))
        .limit(1);

      if (!purchase) throw new NotFoundError('Purchase record not found');

      const items = await tx
        .select()
        .from(purchaseItems)
        .where(
          and(
            eq(purchaseItems.purchaseId, purchaseId),
            eq(purchaseItems.organizationId, organizationId),
          ),
        );

      return { purchase, items };
    });
  }

  async computePurchaseLines(
    tx: AppDb,
    organizationId: string,
    warehouseId: string,
    items: PurchaseLineInput[],
    options: {
      headerDiscount: number;
      shippingCharges?: number;
      additionalCharges?: number;
    },
  ) {
    if (!items || items.length === 0) {
      throw new BadRequestError('At least one product line item is required');
    }

    const productIds = Array.from(new Set(items.map((i) => i.productId)));
    const prodRows = await tx
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        hsnSac: products.hsnSac,
        taxRate: products.taxRate,
        unitShortName: units.shortName,
      })
      .from(products)
      .innerJoin(units, eq(units.id, products.unitId))
      .where(and(eq(products.organizationId, organizationId), inArray(products.id, productIds)));

    const prodMap = new Map(prodRows.map((p) => [p.id, p]));

    const variantIds = Array.from(
      new Set(items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    );
    const variantRows =
      variantIds.length > 0
        ? await tx
            .select()
            .from(productVariants)
            .where(
              and(
                eq(productVariants.organizationId, organizationId),
                inArray(productVariants.id, variantIds),
              ),
            )
        : [];
    const variantMap = new Map(variantRows.map((v) => [v.id, v]));

    let subtotal = dec(0);
    let totalTax = dec(0);
    let itemDiscountSum = dec(0);

    const computedItems = [];
    for (const line of items) {
      const prod = prodMap.get(line.productId);
      if (!prod) {
        throw new BadRequestError('One or more selected products do not belong to this organization');
      }
      const variant = line.variantId ? variantMap.get(line.variantId) : undefined;
      if (line.variantId && (!variant || variant.productId !== prod.id)) {
        throw new BadRequestError(`Invalid variant for product ${prod.name}`);
      }

      const qty = dec(line.quantity);
      const cost = dec(line.unitCost);
      const disc = dec(line.discountAmount ?? 0);
      const taxRate = dec(line.taxRate ?? prod.taxRate);

      if (qty.lte(0)) throw new BadRequestError('Quantity must be greater than zero');
      if (cost.lt(0)) throw new BadRequestError('Unit cost cannot be negative');

      const gross = qty.mul(cost);
      if (disc.gt(gross)) {
        throw new BadRequestError(`Discount cannot exceed line amount for ${prod.name}`);
      }

      const taxable = gross.minus(disc);
      const taxAmt = taxable.mul(taxRate).div(100);
      const lineTotal = taxable.plus(taxAmt);

      subtotal = subtotal.plus(gross);
      itemDiscountSum = itemDiscountSum.plus(disc);
      totalTax = totalTax.plus(taxAmt);

      let batchId = line.batchId ?? null;
      if (!batchId && line.batchNumber) {
        const batch = await this.inventoryService.createBatchInTx(tx, {
          organizationId,
          productId: prod.id,
          variantId: variant?.id ?? null,
          warehouseId,
          batchNumber: line.batchNumber,
          expiryDate: line.expiryDate ?? null,
          costPrice: cost,
          quantityReceived: qty,
        });
        batchId = batch.id;
      }

      computedItems.push({
        productId: prod.id,
        variantId: variant?.id ?? null,
        batchId,
        productNameSnapshot: variant ? `${prod.name} (${variant.name})` : prod.name,
        skuSnapshot: variant?.sku ?? prod.sku,
        unitNameSnapshot: prod.unitShortName,
        hsnSacSnapshot: line.hsnSac ?? prod.hsnSac ?? null,
        quantity: round4(qty),
        unitCost: round4(cost),
        discountAmount: round2(disc),
        taxRate: round4(taxRate),
        taxAmount: round2(taxAmt),
        lineTotal: round2(lineTotal),
      });
    }

    const totalDiscount = itemDiscountSum.plus(dec(options.headerDiscount));
    const shipping = dec(options.shippingCharges ?? 0);
    const additional = dec(options.additionalCharges ?? 0);
    const grandTotal = subtotal.minus(totalDiscount).plus(totalTax).plus(shipping).plus(additional);

    if (grandTotal.lt(0)) {
      throw new BadRequestError('Discount cannot exceed purchase total');
    }

    return {
      computedItems,
      subtotal: round2(subtotal),
      discountAmount: round2(totalDiscount),
      taxAmount: round2(totalTax),
      shippingCharges: round2(shipping),
      additionalCharges: round2(additional),
      grandTotal: round2(grandTotal),
    };
  }

  async createPurchaseInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    input: PurchaseInput,
  ) {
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

    const [invSettings] = await tx
      .select({ purchasePrefix: invoiceSettings.purchasePrefix })
      .from(invoiceSettings)
      .where(eq(invoiceSettings.organizationId, organizationId))
      .limit(1);

    const purchaseDate = input.purchaseDate || todayIsoDate();
    await assertNotPeriodLocked(tx, organizationId, purchaseDate);
    const fy = getFinancialYear(purchaseDate, org?.fyStart ?? 4);
    const purchaseNumber = await nextSequentialNumber(tx, {
      organizationId,
      sequenceType: 'purchase',
      financialYear: fy,
      prefix: invSettings?.purchasePrefix || 'PUR',
    });

    const warehouseId =
      input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));
    const calc = await this.computePurchaseLines(tx, organizationId, warehouseId, input.items, {
      headerDiscount: input.discountAmount ?? 0,
      shippingCharges: input.shippingCharges,
      additionalCharges: input.additionalCharges,
    });

    const markReceivedNoStock = Boolean(input.skipStockReceipt && input.receiveImmediately);

    const [created] = await tx
      .insert(purchases)
      .values({
        organizationId,
        supplierId: supplier.id,
        warehouseId,
        purchaseOrderId: input.purchaseOrderId ?? null,
        goodsReceiptId: input.goodsReceiptId ?? null,
        purchaseNumber,
        supplierInvoiceNumber: input.supplierInvoiceNumber || null,
        supplierInvoiceDate: input.supplierInvoiceDate || null,
        supplierNameSnapshot: supplier.name,
        supplierGstinSnapshot: supplier.gstin,
        supplierStateSnapshot: supplier.state,
        purchaseDate,
        dueDate: input.dueDate || null,
        status: markReceivedNoStock ? 'received' : 'draft',
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        shippingCharges: calc.shippingCharges,
        additionalCharges: calc.additionalCharges,
        taxAmount: calc.taxAmount,
        grandTotal: calc.grandTotal,
        paidAmount: '0.00',
        balanceDue: calc.grandTotal,
        notes: input.notes || null,
        receivedAt: markReceivedNoStock ? new Date() : null,
        receivedBy: markReceivedNoStock ? userId : null,
        createdBy: userId,
      })
      .returning();

    const items = await tx
      .insert(purchaseItems)
      .values(
        calc.computedItems.map((item) => ({
          organizationId,
          purchaseId: created.id,
          ...item,
        })),
      )
      .returning();

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: 'purchase.created_draft',
      entityType: 'purchase',
      entityId: created.id,
      metadata: { purchaseNumber, grandTotal: calc.grandTotal },
    });

    if (markReceivedNoStock) {
      if (input.initialPayment && input.initialPayment.amount > 0) {
        await this.paymentService.recordPaymentInTx(tx, organizationId, userId, {
          partyType: 'supplier',
          supplierId: supplier.id,
          purchaseId: created.id,
          paymentDate: purchaseDate,
          amount: input.initialPayment.amount,
          paymentMethod: input.initialPayment.paymentMethod,
          referenceNumber: input.initialPayment.referenceNumber,
          notes: `Payment on purchase bill ${created.purchaseNumber}`,
        });
      }
      const [latest] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, created.id))
        .limit(1);
      return { purchase: latest, items };
    }

    if (input.receiveImmediately) {
      return this.receivePurchaseInTx(tx, organizationId, userId, created.id, input.initialPayment);
    }

    return { purchase: created, items };
  }

  async createPurchase(organizationId: string, userId: string, input: PurchaseInput) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.createPurchaseInTx(tx, organizationId, userId, input),
    );
  }

  async updateDraftPurchase(
    organizationId: string,
    userId: string,
    purchaseId: string,
    input: Partial<PurchaseInput>,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(purchases)
        .where(and(eq(purchases.id, purchaseId), eq(purchases.organizationId, organizationId)))
        .limit(1);

      if (!existing) throw new NotFoundError('Purchase not found');
      if (existing.status !== 'draft') {
        throw new ConflictError('Only draft purchases can be edited');
      }

      let supplierSnapshot: Record<string, unknown> = {};
      if (input.supplierId && input.supplierId !== existing.supplierId) {
        const [sup] = await tx
          .select()
          .from(suppliers)
          .where(
            and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, organizationId)),
          )
          .limit(1);
        if (!sup) throw new NotFoundError('Supplier not found');
        supplierSnapshot = {
          supplierId: sup.id,
          supplierNameSnapshot: sup.name,
          supplierGstinSnapshot: sup.gstin,
          supplierStateSnapshot: sup.state,
        };
      }

      const warehouseId = input.warehouseId || existing.warehouseId;
      const patch: Record<string, unknown> = {
        ...supplierSnapshot,
        warehouseId,
        updatedAt: new Date(),
      };
      if (input.supplierInvoiceNumber !== undefined)
        patch.supplierInvoiceNumber = input.supplierInvoiceNumber || null;
      if (input.supplierInvoiceDate !== undefined)
        patch.supplierInvoiceDate = input.supplierInvoiceDate || null;
      if (input.purchaseDate !== undefined) patch.purchaseDate = input.purchaseDate;
      if (input.dueDate !== undefined) patch.dueDate = input.dueDate || null;
      if (input.notes !== undefined) patch.notes = input.notes || null;

      if (input.items) {
        const calc = await this.computePurchaseLines(tx, organizationId, warehouseId, input.items, {
          headerDiscount: input.discountAmount ?? 0,
          shippingCharges: input.shippingCharges ?? Number(existing.shippingCharges),
          additionalCharges: input.additionalCharges ?? Number(existing.additionalCharges),
        });
        patch.subtotal = calc.subtotal;
        patch.discountAmount = calc.discountAmount;
        patch.taxAmount = calc.taxAmount;
        patch.shippingCharges = calc.shippingCharges;
        patch.additionalCharges = calc.additionalCharges;
        patch.grandTotal = calc.grandTotal;
        patch.balanceDue = calc.grandTotal;

        await tx
          .delete(purchaseItems)
          .where(
            and(
              eq(purchaseItems.purchaseId, purchaseId),
              eq(purchaseItems.organizationId, organizationId),
            ),
          );
        await tx.insert(purchaseItems).values(
          calc.computedItems.map((item) => ({
            organizationId,
            purchaseId,
            ...item,
          })),
        );
      }

      const [updated] = await tx
        .update(purchases)
        .set(patch)
        .where(and(eq(purchases.id, purchaseId), eq(purchases.organizationId, organizationId)))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'purchase.updated',
        entityType: 'purchase',
        entityId: purchaseId,
      });

      const items = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, purchaseId));

      return { purchase: updated, items };
    });
  }

  private async receivePurchaseInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    purchaseId: string,
    initialPayment?: { amount: number; paymentMethod: PaymentMethod; referenceNumber?: string },
  ) {
    const lockedRes = await tx.execute(sql`
      SELECT *
      FROM purchases
      WHERE id = ${purchaseId}
        AND organization_id = ${organizationId}
      FOR UPDATE
    `);

    const pur = lockedRes.rows[0] as
      | {
          id: string;
          status: string;
          warehouse_id: string;
          purchase_number: string;
          supplier_id: string;
          purchase_date: string;
        }
      | undefined;

    if (!pur) throw new NotFoundError('Purchase record not found');
    if (pur.status !== 'draft') {
      throw new ConflictError(`Purchase is already ${pur.status}`);
    }

    const items = await tx
      .select()
      .from(purchaseItems)
      .where(
        and(eq(purchaseItems.purchaseId, purchaseId), eq(purchaseItems.organizationId, organizationId)),
      );

    for (const item of items) {
      await this.inventoryService.recordMovementInTx(tx, {
        organizationId,
        productId: item.productId,
        variantId: item.variantId,
        batchId: item.batchId,
        warehouseId: pur.warehouse_id,
        movementType: 'purchase_received',
        quantityDelta: dec(item.quantity),
        unitCost: item.unitCost,
        referenceType: 'purchase',
        referenceId: pur.id,
        referenceNumber: pur.purchase_number,
        remarks: `Goods received for ${pur.purchase_number}`,
        userId,
      });
    }

    await tx
      .update(purchases)
      .set({
        status: 'received',
        receivedAt: new Date(),
        receivedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(purchases.id, pur.id));

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: 'purchase.received',
      entityType: 'purchase',
      entityId: pur.id,
      metadata: { purchaseNumber: pur.purchase_number, itemCount: items.length },
    });

    if (initialPayment && initialPayment.amount > 0) {
      await this.paymentService.recordPaymentInTx(tx, organizationId, userId, {
        partyType: 'supplier',
        supplierId: pur.supplier_id,
        purchaseId: pur.id,
        paymentDate: pur.purchase_date,
        amount: initialPayment.amount,
        paymentMethod: initialPayment.paymentMethod,
        referenceNumber: initialPayment.referenceNumber,
        notes: `Payment on receipt of ${pur.purchase_number}`,
      });
    }

    const [updatedPurchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, pur.id))
      .limit(1);

    return { purchase: updatedPurchase, items };
  }

  async receivePurchase(
    organizationId: string,
    userId: string,
    purchaseId: string,
    initialPayment?: { amount: number; paymentMethod: PaymentMethod; referenceNumber?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      return this.receivePurchaseInTx(tx, organizationId, userId, purchaseId, initialPayment);
    });
  }
}
