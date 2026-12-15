import { and, desc, eq, getTableColumns, ilike, or, sql } from 'drizzle-orm';
import {
  customerPriceLists,
  customers,
  organizations,
  quotationItems,
  quotations,
  salesOrderItems,
  salesOrders,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { SalesService, type SalesLineInput } from '../sales/sales.service.js';

export interface CreateQuotationInput {
  customerId?: string | null;
  customerName?: string;
  quotationDate?: string;
  validUntil?: string;
  placeOfSupply?: string;
  discountAmount?: number;
  notes?: string;
  termsAndConditions?: string;
  items: SalesLineInput[];
}

export class QuotationService {
  private readonly salesService: SalesService;
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.salesService = new SalesService(dbProvider);
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listQuotations(
    organizationId: string,
    query: { page: number; limit: number; search?: string; status?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(quotations.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(quotations.status, query.status));
      }
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(quotations.quotationNumber, p),
            ilike(quotations.customerNameSnapshot, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(quotations)
        .where(whereClause);

      const rows = await tx
        .select({
          ...getTableColumns(quotations),
          customerPhone: customers.phone,
        })
        .from(quotations)
        .leftJoin(customers, eq(customers.id, quotations.customerId))
        .where(whereClause)
        .orderBy(desc(quotations.quotationDate), desc(quotations.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getQuotationById(organizationId: string, quotationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [quotation] = await tx
        .select()
        .from(quotations)
        .where(and(eq(quotations.id, quotationId), eq(quotations.organizationId, organizationId)))
        .limit(1);
      if (!quotation) throw new NotFoundError('Quotation not found');

      const items = await tx
        .select()
        .from(quotationItems)
        .where(eq(quotationItems.quotationId, quotationId));

      return { quotation, items };
    });
  }

  async createQuotation(organizationId: string, userId: string, input: CreateQuotationInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (!org) throw new NotFoundError('Organization not found');

      let customerRow: typeof customers.$inferSelect | null = null;
      let activePriceListId: string | null = null;
      if (input.customerId) {
        const [found] = await tx
          .select()
          .from(customers)
          .where(
            and(eq(customers.id, input.customerId), eq(customers.organizationId, organizationId)),
          )
          .limit(1);
        if (!found) throw new NotFoundError('Customer not found');
        customerRow = found;

        const [pl] = await tx
          .select({ id: customerPriceLists.id })
          .from(customerPriceLists)
          .where(
            and(
              eq(customerPriceLists.organizationId, organizationId),
              eq(customerPriceLists.customerId, found.id),
              eq(customerPriceLists.isActive, true),
            ),
          )
          .limit(1);
        activePriceListId = pl?.id ?? null;
      }

      const quotationDate = input.quotationDate || todayIsoDate();
      const fy = getFinancialYear(quotationDate, org.financialYearStartMonth);
      const quotationNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'quotation',
        financialYear: fy,
        prefix: 'QTN',
      });

      const placeOfSupply = input.placeOfSupply || customerRow?.state || org.state || '';
      const gstApplicable = Boolean(org.gstRegistered);
      const isInterState = Boolean(
        gstApplicable &&
          org.state &&
          placeOfSupply &&
          org.state.trim().toLowerCase() !== placeOfSupply.trim().toLowerCase(),
      );

      const warehouseId = await this.inventoryService.getDefaultWarehouseId(tx, organizationId);
      const calc = await this.salesService.computeInvoiceTotals(tx, organizationId, input.items, {
        warehouseId,
        gstApplicable,
        taxInclusive: false,
        isInterState,
        extraDiscountAmount: input.discountAmount ?? 0,
        priceListId: activePriceListId,
      });

      const [created] = await tx
        .insert(quotations)
        .values({
          organizationId,
          customerId: customerRow?.id ?? null,
          quotationNumber,
          quotationDate,
          expiryDate: input.validUntil || null,
          customerNameSnapshot:
            customerRow?.name || input.customerName?.trim() || 'Prospective Customer',
          placeOfSupply: placeOfSupply || null,
          isInterState,
          gstApplicable,
          taxInclusive: false,
          status: 'draft',
          subtotal: calc.subtotal,
          discountAmount: calc.discountAmount,
          taxAmount: calc.taxAmount,
          grandTotal: calc.grandTotal,
          notes: input.notes || null,
          termsAndConditions: input.termsAndConditions || null,
          createdBy: userId,
        })
        .returning();

      const items = await tx
        .insert(quotationItems)
        .values(
          calc.computedItems.map((item) => ({
            organizationId,
            quotationId: created.id,
            productId: item.productId,
            variantId: item.variantId,
            productNameSnapshot: item.productNameSnapshot,
            skuSnapshot: item.skuSnapshot,
            unitNameSnapshot: item.unitNameSnapshot,
            hsnSacSnapshot: item.hsnSacSnapshot,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            discountAmount: item.discountAmount,
            taxRate: item.taxRate,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          })),
        )
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'quotation.created',
        entityType: 'quotation',
        entityId: created.id,
        metadata: { quotationNumber, grandTotal: calc.grandTotal },
      });

      return { quotation: created, items };
    });
  }

  async updateStatus(
    organizationId: string,
    userId: string,
    quotationId: string,
    status: 'sent' | 'accepted' | 'rejected' | 'expired',
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(quotations)
        .where(and(eq(quotations.id, quotationId), eq(quotations.organizationId, organizationId)))
        .limit(1);
      if (!existing) throw new NotFoundError('Quotation not found');
      if (existing.status === 'converted') {
        throw new ConflictError('Converted quotation status cannot be changed');
      }

      const [updated] = await tx
        .update(quotations)
        .set({ status, updatedAt: new Date() })
        .where(eq(quotations.id, quotationId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'quotation.status_updated',
        entityType: 'quotation',
        entityId: quotationId,
        metadata: { status },
      });

      return updated;
    });
  }

  async duplicateQuotation(organizationId: string, userId: string, quotationId: string) {
    const existing = await this.getQuotationById(organizationId, quotationId);
    return this.createQuotation(organizationId, userId, {
      customerId: existing.quotation.customerId,
      customerName: existing.quotation.customerNameSnapshot,
      placeOfSupply: existing.quotation.placeOfSupply ?? undefined,
      notes: existing.quotation.notes ?? undefined,
      termsAndConditions: existing.quotation.termsAndConditions ?? undefined,
      items: existing.items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        hsnSac: item.hsnSacSnapshot,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discountPercent: Number(item.discountPercent),
        taxRate: Number(item.taxRate),
      })),
    });
  }

  async convertToInvoice(
    organizationId: string,
    userId: string,
    quotationId: string,
    options?: { finalizeImmediately?: boolean; warehouseId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM quotations
        WHERE id = ${quotationId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);
      const [qtn] = await tx
        .select()
        .from(quotations)
        .where(and(eq(quotations.id, quotationId), eq(quotations.organizationId, organizationId)))
        .limit(1);

      if (!qtn) throw new NotFoundError('Quotation not found');
      if (qtn.status === 'converted' || qtn.convertedInvoiceId) {
        throw new ConflictError('Quotation has already been converted');
      }
      if (qtn.status === 'rejected' || qtn.status === 'expired') {
        throw new BadRequestError(`Cannot convert a ${qtn.status} quotation`);
      }

      const qItems = await tx
        .select()
        .from(quotationItems)
        .where(eq(quotationItems.quotationId, quotationId));

      const invResult = await this.salesService.createInvoiceInTx(tx, organizationId, userId, {
        customerId: qtn.customerId,
        walkInCustomerName: qtn.customerId ? undefined : qtn.customerNameSnapshot,
        warehouseId: options?.warehouseId,
        placeOfSupply: qtn.placeOfSupply ?? undefined,
        notes: qtn.notes ?? `Converted from ${qtn.quotationNumber}`,
        termsAndConditions: qtn.termsAndConditions ?? undefined,
        quotationId: qtn.id,
        finalizeImmediately: Boolean(options?.finalizeImmediately),
        items: qItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          hsnSac: i.hsnSacSnapshot,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          discountPercent: Number(i.discountPercent),
          taxRate: Number(i.taxRate),
        })),
      });

      await tx
        .update(quotations)
        .set({
          status: 'converted',
          convertedInvoiceId: invResult.invoice.id,
          updatedAt: new Date(),
        })
        .where(eq(quotations.id, qtn.id));

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'quotation.converted_to_invoice',
        entityType: 'quotation',
        entityId: qtn.id,
        metadata: { invoiceId: invResult.invoice.id, invoiceNumber: invResult.invoice.invoiceNumber },
      });

      return invResult;
    });
  }

  async convertToSalesOrder(organizationId: string, userId: string, quotationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM quotations
        WHERE id = ${quotationId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);
      const [qtn] = await tx
        .select()
        .from(quotations)
        .where(and(eq(quotations.id, quotationId), eq(quotations.organizationId, organizationId)))
        .limit(1);
      if (!qtn) throw new NotFoundError('Quotation not found');

      if (qtn.status === 'converted' || qtn.convertedInvoiceId) {
        throw new ConflictError('Quotation has already been converted');
      }

      const [existingOrder] = await tx
        .select({ id: salesOrders.id })
        .from(salesOrders)
        .where(eq(salesOrders.quotationId, quotationId))
        .limit(1);
      if (existingOrder) {
        throw new ConflictError('Quotation has already been converted to a sales order');
      }

      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const orderDate = todayIsoDate();
      const orderNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'sales_order',
        financialYear: getFinancialYear(orderDate, org?.financialYearStartMonth ?? 4),
        prefix: 'SO',
      });

      const qItems = await tx
        .select()
        .from(quotationItems)
        .where(eq(quotationItems.quotationId, quotationId));

      const warehouseId = await this.inventoryService.getDefaultWarehouseId(tx, organizationId);

      const [order] = await tx
        .insert(salesOrders)
        .values({
          organizationId,
          customerId: qtn.customerId,
          quotationId: qtn.id,
          warehouseId,
          orderNumber,
          orderDate,
          customerNameSnapshot: qtn.customerNameSnapshot,
          placeOfSupply: qtn.placeOfSupply,
          status: 'confirmed',
          subtotal: round2(dec(qtn.subtotal)),
          discountAmount: round2(dec(qtn.discountAmount)),
          taxAmount: round2(dec(qtn.taxAmount)),
          grandTotal: round2(dec(qtn.grandTotal)),
          notes: qtn.notes,
          createdBy: userId,
        })
        .returning();

      await tx.insert(salesOrderItems).values(
        qItems.map((i) => ({
          organizationId,
          salesOrderId: order.id,
          productId: i.productId,
          variantId: i.variantId,
          productNameSnapshot: i.productNameSnapshot,
          skuSnapshot: i.skuSnapshot,
          unitNameSnapshot: i.unitNameSnapshot,
          quantity: round4(i.quantity),
          fulfilledQuantity: '0.0000',
          unitPrice: round4(i.unitPrice),
          discountPercent: round4(i.discountPercent),
          taxRate: round4(i.taxRate),
          lineTotal: round2(dec(i.lineTotal)),
        })),
      );

      await tx
        .update(quotations)
        .set({
          status: 'converted',
          updatedAt: new Date(),
        })
        .where(eq(quotations.id, quotationId));

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'quotation.converted_to_order',
        entityType: 'quotation',
        entityId: quotationId,
        metadata: { salesOrderId: order.id, orderNumber },
      });

      return order;
    });
  }
}
