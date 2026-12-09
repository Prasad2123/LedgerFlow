import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  approvalRequests,
  customerPriceListItems,
  customerPriceLists,
  customers,
  invoiceSettings,
  organizations,
  organizationSettings,
  paymentAllocations,
  payments,
  products,
  productVariants,
  salesInvoiceItems,
  salesInvoices,
  stockBalances,
  units,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { calculateGstLine } from '../../utils/gst.js';
import { findIdempotentResponse, saveIdempotentResponse } from '../../utils/idempotency.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PaymentService, type PaymentMethod } from '../payments/payment.service.js';

export type SalesDocType =
  | 'tax_invoice'
  | 'pos_bill'
  | 'proforma'
  | 'dispatch_challan'
  | 'export_tax'
  | 'export_proforma'
  | 'sales_adjustment';

const DOC_DEFAULT_PREFIX: Record<SalesDocType, string> = {
  tax_invoice: 'INV',
  pos_bill: 'POS',
  proforma: 'PF',
  dispatch_challan: 'DC',
  export_tax: 'EXP',
  export_proforma: 'EPF',
  sales_adjustment: 'ADJ',
};

const DOC_SEQUENCE_TYPE: Record<SalesDocType, Parameters<typeof nextSequentialNumber>[1]['sequenceType']> = {
  tax_invoice: 'sales_invoice',
  pos_bill: 'pos_bill',
  proforma: 'proforma',
  dispatch_challan: 'dispatch_challan',
  export_tax: 'export_tax',
  export_proforma: 'export_proforma',
  sales_adjustment: 'sales_adjustment',
};

export interface SalesLineInput {
  productId: string;
  variantId?: string | null;
  batchId?: string | null;
  description?: string;
  hsnSac?: string | null;
  quantity: number;
  unitPrice?: number;
  discountPercent?: number;
  taxRate?: number;
  isTaxExempt?: boolean;
}

export interface CreateInvoiceInput {
  customerId?: string | null;
  walkInCustomerName?: string;
  warehouseId?: string;
  invoiceDate?: string;
  dueDate?: string;
  placeOfSupply?: string;
  customerPoNumber?: string;
  paymentTerms?: string;
  taxInclusive?: boolean;
  discountAmount?: number;
  shippingCharges?: number;
  packagingCharges?: number;
  additionalCharges?: number;
  roundOff?: number;
  notes?: string;
  termsAndConditions?: string;
  internalRemarks?: string;
  quotationId?: string | null;
  salesOrderId?: string | null;
  docType?: SalesDocType;
  currencyCode?: string;
  exchangeRate?: number;
  lutBondNumber?: string;
  portCode?: string;
  shippingBillNumber?: string;
  shippingBillDate?: string;
  parentInvoiceId?: string | null;
  bankAccountId?: string | null;
  items: SalesLineInput[];
  finalizeImmediately?: boolean;
  overrideCreditLimit?: boolean;
  gstApplicableOverride?: boolean;
  initialPayment?: {
    amount: number;
    paymentMethod: PaymentMethod;
    referenceNumber?: string;
  };
  idempotencyKey?: string;
}

export class SalesService {
  private readonly inventoryService: InventoryService;
  private readonly paymentService: PaymentService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
    this.paymentService = new PaymentService(dbProvider);
  }

  async listInvoices(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: string;
      docType?: string;
      customerId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(salesInvoices.organizationId, organizationId),
        isNull(salesInvoices.deletedAt),
      ];
      if (query.docType && query.docType !== 'all') {
        conditions.push(eq(salesInvoices.docType, query.docType));
      }
      if (query.status && query.status !== 'all') {
        conditions.push(eq(salesInvoices.status, query.status));
      }
      if (query.customerId) {
        conditions.push(eq(salesInvoices.customerId, query.customerId));
      }
      if (query.fromDate) conditions.push(sql`${salesInvoices.invoiceDate} >= ${query.fromDate}`);
      if (query.toDate) conditions.push(sql`${salesInvoices.invoiceDate} <= ${query.toDate}`);
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(salesInvoices.invoiceNumber, pattern),
            ilike(salesInvoices.customerNameSnapshot, pattern),
            ilike(salesInvoices.customerPhoneSnapshot, pattern),
            ilike(salesInvoices.customerPoNumber, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(salesInvoices)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(salesInvoices)
        .where(whereClause)
        .orderBy(desc(salesInvoices.invoiceDate), desc(salesInvoices.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getInvoiceById(organizationId: string, invoiceId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [invoice] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, invoiceId),
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .limit(1);

      if (!invoice) throw new NotFoundError('Sales invoice not found');

      const items = await tx
        .select()
        .from(salesInvoiceItems)
        .where(
          and(
            eq(salesInvoiceItems.invoiceId, invoiceId),
            eq(salesInvoiceItems.organizationId, organizationId),
          ),
        );

      const allocations = await tx
        .select({
          id: paymentAllocations.id,
          paymentId: payments.id,
          paymentNumber: payments.paymentNumber,
          paymentDate: payments.paymentDate,
          paymentMethod: payments.paymentMethod,
          referenceNumber: payments.referenceNumber,
          allocatedAmount: paymentAllocations.allocatedAmount,
        })
        .from(paymentAllocations)
        .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
        .where(
          and(
            eq(paymentAllocations.salesInvoiceId, invoiceId),
            eq(paymentAllocations.organizationId, organizationId),
          ),
        );

      const [organization] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const [invSettings] = await tx
        .select()
        .from(invoiceSettings)
        .where(eq(invoiceSettings.organizationId, organizationId))
        .limit(1);

      return {
        invoice,
        items,
        payments: allocations,
        organization,
        invoiceSettings: invSettings,
      };
    });
  }

  async computeInvoiceTotals(
    tx: AppDb,
    organizationId: string,
    items: SalesLineInput[],
    options: {
      warehouseId: string;
      gstApplicable: boolean;
      taxInclusive: boolean;
      isInterState: boolean;
      extraDiscountAmount: number;
      shippingCharges?: number;
      packagingCharges?: number;
      additionalCharges?: number;
      roundOff?: number;
      priceListId?: string | null;
      customerDefaultDiscountPercent?: number;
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
        description: products.description,
        purchasePrice: products.purchasePrice,
        sellingPrice: products.sellingPrice,
        taxRate: products.taxRate,
        isTaxExempt: products.isTaxExempt,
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

    // Load warehouse stock avg_cost snapshots
    const balRows = await tx
      .select({
        productId: stockBalances.productId,
        variantId: stockBalances.variantId,
        avgCost: stockBalances.avgCost,
      })
      .from(stockBalances)
      .where(
        and(
          eq(stockBalances.organizationId, organizationId),
          eq(stockBalances.warehouseId, options.warehouseId),
          inArray(stockBalances.productId, productIds),
        ),
      );
    const balMap = new Map(balRows.map((b) => [`${b.productId}:${b.variantId ?? 'base'}`, b.avgCost]));

    // Load customer price list overrides if assigned
    const priceListItems = options.priceListId
      ? await tx
          .select()
          .from(customerPriceListItems)
          .where(
            and(
              eq(customerPriceListItems.organizationId, organizationId),
              eq(customerPriceListItems.priceListId, options.priceListId),
              inArray(customerPriceListItems.productId, productIds),
            ),
          )
      : [];
    const priceListMap = new Map(
      priceListItems.map((p) => [`${p.productId}:${p.variantId ?? 'base'}`, p.customPrice]),
    );

    let subtotal = dec(0);
    let lineDiscountSum = dec(0);
    let taxableSum = dec(0);
    let cgstSum = dec(0);
    let sgstSum = dec(0);
    let igstSum = dec(0);
    let taxSum = dec(0);
    let lineTotalsSum = dec(0);
    let costTotal = dec(0);

    const computedItems = items.map((line) => {
      const prod = prodMap.get(line.productId);
      if (!prod) {
        throw new BadRequestError('One or more selected products do not belong to this organization');
      }

      const variant = line.variantId ? variantMap.get(line.variantId) : undefined;
      if (line.variantId && (!variant || variant.productId !== prod.id)) {
        throw new BadRequestError(`Invalid variant selected for product ${prod.name}`);
      }

      const key = `${prod.id}:${variant?.id ?? 'base'}`;
      const priceOverride =
        priceListMap.get(key) ?? (variant ? priceListMap.get(`${prod.id}:base`) : undefined);

      const defaultSellPrice =
        priceOverride ?? variant?.sellingPrice ?? prod.sellingPrice ?? '0';
      const avgBalCost = balMap.get(key);
      const effectiveCost =
        avgBalCost && Number(avgBalCost) > 0
          ? avgBalCost
          : (variant?.purchasePrice ?? prod.purchasePrice);

      const qty = dec(line.quantity);
      const unitPrice = dec(line.unitPrice ?? defaultSellPrice);
      const discPct = dec(line.discountPercent ?? options.customerDefaultDiscountPercent ?? 0);
      const isTaxExempt = line.isTaxExempt ?? prod.isTaxExempt;
      const taxRate = isTaxExempt ? dec(0) : dec(line.taxRate ?? prod.taxRate);

      if (qty.lte(0)) throw new BadRequestError('Quantity must be greater than zero');
      if (unitPrice.lt(0)) throw new BadRequestError('Unit price cannot be negative');
      if (discPct.lt(0) || discPct.gt(100)) {
        throw new BadRequestError('Discount percentage must be between 0 and 100');
      }

      const gstLine = calculateGstLine({
        quantity: qty.toString(),
        unitPrice: unitPrice.toString(),
        discountPercent: discPct.toString(),
        taxRate: taxRate.toString(),
        isTaxExempt,
        gstApplicable: options.gstApplicable,
        taxInclusive: options.taxInclusive,
        isInterState: options.isInterState,
      });

      const lineCost = dec(effectiveCost).mul(qty);

      subtotal = subtotal.plus(dec(gstLine.grossAmount));
      lineDiscountSum = lineDiscountSum.plus(dec(gstLine.discountAmount));
      taxableSum = taxableSum.plus(dec(gstLine.taxableAmount));
      cgstSum = cgstSum.plus(dec(gstLine.cgstAmount));
      sgstSum = sgstSum.plus(dec(gstLine.sgstAmount));
      igstSum = igstSum.plus(dec(gstLine.igstAmount));
      taxSum = taxSum.plus(dec(gstLine.taxAmount));
      lineTotalsSum = lineTotalsSum.plus(dec(gstLine.lineTotal));
      costTotal = costTotal.plus(lineCost);

      return {
        productId: prod.id,
        variantId: variant?.id ?? null,
        batchId: line.batchId ?? null,
        productNameSnapshot: variant ? `${prod.name} (${variant.name})` : prod.name,
        skuSnapshot: variant?.sku ?? prod.sku,
        unitNameSnapshot: prod.unitShortName,
        hsnSacSnapshot: line.hsnSac ?? prod.hsnSac ?? null,
        descriptionSnapshot: line.description ?? prod.description ?? null,
        quantity: round4(qty),
        unitPrice: round4(unitPrice),
        costPriceSnapshot: round4(effectiveCost),
        discountPercent: round4(discPct),
        discountAmount: gstLine.discountAmount,
        taxRate: round4(taxRate),
        isTaxExempt,
        taxableAmount: gstLine.taxableAmount,
        cgstRate: gstLine.cgstRate,
        cgstAmount: gstLine.cgstAmount,
        sgstRate: gstLine.sgstRate,
        sgstAmount: gstLine.sgstAmount,
        igstRate: gstLine.igstRate,
        igstAmount: gstLine.igstAmount,
        taxAmount: gstLine.taxAmount,
        lineTotal: gstLine.lineTotal,
      };
    });

    const extraDisc = dec(options.extraDiscountAmount);
    const shipping = dec(options.shippingCharges ?? 0);
    const packaging = dec(options.packagingCharges ?? 0);
    const additional = dec(options.additionalCharges ?? 0);
    const roundOff = dec(options.roundOff ?? 0);
    const totalDiscount = lineDiscountSum.plus(extraDisc);
    const grandTotal = lineTotalsSum
      .minus(extraDisc)
      .plus(shipping)
      .plus(packaging)
      .plus(additional)
      .plus(roundOff);

    if (grandTotal.lt(0)) {
      throw new BadRequestError('Discount cannot exceed invoice total');
    }

    return {
      computedItems,
      subtotal: round2(subtotal),
      discountAmount: round2(totalDiscount),
      taxableAmount: round2(taxableSum),
      cgstAmount: round2(cgstSum),
      sgstAmount: round2(sgstSum),
      igstAmount: round2(igstSum),
      taxAmount: round2(taxSum),
      shippingCharges: round2(shipping),
      packagingCharges: round2(packaging),
      additionalCharges: round2(additional),
      roundOff: round2(roundOff),
      grandTotal: round2(grandTotal),
      costTotal: round2(costTotal),
    };
  }

  async createInvoiceInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    input: CreateInvoiceInput,
  ) {
    if (input.idempotencyKey) {
      const cached = await findIdempotentResponse(
        tx,
        organizationId,
        'sales:create',
        input.idempotencyKey,
      );
      if (cached) {
        return cached.body as { invoice: typeof salesInvoices.$inferSelect; items: unknown[] };
      }
    }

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

    let customerRow: typeof customers.$inferSelect | null = null;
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
    }

    const invoiceDate = input.invoiceDate || todayIsoDate();
    await assertNotPeriodLocked(tx, organizationId, invoiceDate);

    const docType: SalesDocType = input.docType || 'tax_invoice';
    const fy = getFinancialYear(invoiceDate, org.financialYearStartMonth);
    const seriesCfg = (invSettings?.seriesConfig as Record<string, { prefix?: string; fyReset?: boolean }>) || {};
    const docSeries = seriesCfg[docType];
    const resolvedPrefix =
      docSeries?.prefix?.trim() ||
      (docType === 'tax_invoice' ? invSettings?.invoicePrefix : undefined) ||
      DOC_DEFAULT_PREFIX[docType];

    const invoiceNumber = await nextSequentialNumber(tx, {
      organizationId,
      sequenceType: DOC_SEQUENCE_TYPE[docType],
      financialYear: fy,
      prefix: resolvedPrefix,
      fyReset: docSeries?.fyReset ?? true,
    });

    const placeOfSupply = input.placeOfSupply || customerRow?.state || org.state || '';
    const isExportDoc = docType === 'export_tax' || docType === 'export_proforma';
    const gstApplicable = isExportDoc ? Boolean(input.gstApplicableOverride ?? false) : Boolean(org.gstRegistered);
    const isInterState = Boolean(
      gstApplicable &&
        org.state &&
        placeOfSupply &&
        org.state.trim().toLowerCase() !== placeOfSupply.trim().toLowerCase(),
    );
    const taxInclusive = input.taxInclusive ?? Boolean(orgSettings?.taxInclusivePricing);

    const warehouseId =
      input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));

    let activePriceListId: string | null = null;
    if (customerRow) {
      const [pl] = await tx
        .select({ id: customerPriceLists.id })
        .from(customerPriceLists)
        .where(
          and(
            eq(customerPriceLists.organizationId, organizationId),
            eq(customerPriceLists.customerId, customerRow.id),
            eq(customerPriceLists.isActive, true),
          ),
        )
        .limit(1);
      activePriceListId = pl?.id ?? null;
    }

    const calc = await this.computeInvoiceTotals(tx, organizationId, input.items, {
      warehouseId,
      gstApplicable,
      taxInclusive,
      isInterState,
      extraDiscountAmount: input.discountAmount ?? 0,
      shippingCharges: input.shippingCharges,
      packagingCharges: input.packagingCharges,
      additionalCharges: input.additionalCharges,
      roundOff: input.roundOff,
      priceListId: activePriceListId,
      customerDefaultDiscountPercent: 0,
    });

    // Enforce credit limit if configured on customer
    if (
      customerRow &&
      docType !== 'proforma' &&
      docType !== 'export_proforma' &&
      docType !== 'dispatch_challan' &&
      Number(customerRow.creditLimit) > 0 &&
      input.finalizeImmediately &&
      !input.overrideCreditLimit
    ) {
      const [{ unpaidSum }] = await tx
        .select({
          unpaidSum: sql<string>`COALESCE(SUM(${salesInvoices.balanceDue}), 0)`,
        })
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            eq(salesInvoices.customerId, customerRow.id),
            inArray(salesInvoices.status, ['finalized', 'partially_paid']),
          ),
        );

      const paidNow = dec(input.initialPayment?.amount ?? 0);
      const newExposure = dec(unpaidSum)
        .plus(dec(customerRow.openingBalance || 0))
        .plus(dec(calc.grandTotal).minus(paidNow));

      if (newExposure.gt(dec(customerRow.creditLimit))) {
        throw new ConflictError(
          `Customer credit limit of ${dec(customerRow.creditLimit).toFixed(2)} exceeded (projected exposure: ${newExposure.toFixed(2)})`,
        );
      }
    }

    const isNonReceivableDoc =
      docType === 'proforma' || docType === 'export_proforma' || docType === 'dispatch_challan';

    const [created] = await tx
      .insert(salesInvoices)
      .values({
        organizationId,
        customerId: customerRow?.id ?? null,
        warehouseId,
        quotationId: input.quotationId ?? null,
        salesOrderId: input.salesOrderId ?? null,
        docType,
        currencyCode: input.currencyCode || org.currency || 'INR',
        exchangeRate: String(input.exchangeRate ?? 1),
        lutBondNumber: input.lutBondNumber || null,
        portCode: input.portCode || null,
        shippingBillNumber: input.shippingBillNumber || null,
        shippingBillDate: input.shippingBillDate || null,
        parentInvoiceId: input.parentInvoiceId ?? null,
        bankAccountId: input.bankAccountId ?? null,
        eInvoiceStatus: gstApplicable && !isNonReceivableDoc ? 'pending' : 'not_applicable',
        invoiceNumber,
        financialYear: fy,
        invoiceDate,
        dueDate: input.dueDate || null,
        customerPoNumber: input.customerPoNumber || null,
        paymentTerms: input.paymentTerms || invSettings?.defaultPaymentTerms || null,
        customerNameSnapshot:
          customerRow?.name || input.walkInCustomerName?.trim() || 'Walk-in Customer',
        customerPhoneSnapshot: customerRow?.phone ?? null,
        customerGstinSnapshot: customerRow?.gstin ?? null,
        customerStateSnapshot: customerRow?.state ?? null,
        billingAddressSnapshot: customerRow?.billingAddress ?? null,
        shippingAddressSnapshot: customerRow?.shippingAddress ?? null,
        placeOfSupply: placeOfSupply || null,
        isInterState,
        gstApplicable,
        taxInclusive,
        status: 'draft',
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        taxAmount: calc.taxAmount,
        shippingCharges: calc.shippingCharges,
        packagingCharges: calc.packagingCharges,
        additionalCharges: calc.additionalCharges,
        grandTotal: calc.grandTotal,
        paidAmount: '0.00',
        balanceDue: isNonReceivableDoc ? '0.00' : calc.grandTotal,
        costTotal: calc.costTotal,
        notes: input.notes || invSettings?.defaultNotes || null,
        termsAndConditions: input.termsAndConditions || null,
        internalRemarks: input.internalRemarks || null,
        createdBy: userId,
      })
      .returning();

    await tx.insert(salesInvoiceItems).values(
      calc.computedItems.map((item) => ({
        organizationId,
        invoiceId: created.id,
        ...item,
      })),
    );

    // Emit approval request notification if discount threshold configured & exceeded
    const thresholdPct = Number(orgSettings?.discountApprovalThreshold || 0);
    if (thresholdPct > 0 && Number(calc.subtotal) > 0) {
      const effectiveDiscPct = (Number(calc.discountAmount) / Number(calc.subtotal)) * 100;
      if (effectiveDiscPct > thresholdPct) {
        await tx.insert(approvalRequests).values({
          organizationId,
          entityType: 'sales_invoice',
          entityId: created.id,
          referenceNumber: created.invoiceNumber,
          requestedAction: 'large_discount',
          requestedBy: userId,
          status: 'pending',
          reason: `Invoice discount ${effectiveDiscPct.toFixed(1)}% exceeds threshold ${thresholdPct}%`,
          metadata: {
            invoiceId: created.id,
            invoiceNumber: created.invoiceNumber,
            discountAmount: calc.discountAmount,
          },
        });
      }
    }

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: 'invoice.created_draft',
      entityType: 'sales_invoice',
      entityId: created.id,
      metadata: { invoiceNumber, grandTotal: calc.grandTotal },
    });

    let result: { invoice: typeof salesInvoices.$inferSelect; items: unknown[] };
    if (input.finalizeImmediately) {
      result = await this.finalizeInvoiceInTx(
        tx,
        organizationId,
        userId,
        created.id,
        input.initialPayment,
      );
    } else {
      const items = await tx
        .select()
        .from(salesInvoiceItems)
        .where(eq(salesInvoiceItems.invoiceId, created.id));
      result = { invoice: created, items };
    }

    if (input.idempotencyKey) {
      await saveIdempotentResponse(
        tx,
        organizationId,
        'sales:create',
        input.idempotencyKey,
        201,
        result,
      );
    }

    return result;
  }

  async createInvoice(organizationId: string, userId: string, input: CreateInvoiceInput) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.createInvoiceInTx(tx, organizationId, userId, input),
    );
  }

  private async finalizeInvoiceInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    invoiceId: string,
    initialPayment?: { amount: number; paymentMethod: PaymentMethod; referenceNumber?: string },
    options?: { skipStockMovement?: boolean },
  ) {
    const lockedRes = await tx.execute(sql`
      SELECT *
      FROM sales_invoices
      WHERE id = ${invoiceId}
        AND organization_id = ${organizationId}
        AND deleted_at IS NULL
      FOR UPDATE
    `);

    const inv = lockedRes.rows[0] as
      | {
          id: string;
          status: string;
          doc_type: string;
          warehouse_id: string;
          invoice_number: string;
          customer_id: string | null;
          invoice_date: string;
          grand_total: string;
          parent_invoice_id: string | null;
        }
      | undefined;

    if (!inv) throw new NotFoundError('Sales document not found');
    if (inv.status !== 'draft') {
      throw new ConflictError(`Document is already ${inv.status}`);
    }

    await assertNotPeriodLocked(tx, organizationId, inv.invoice_date);

    const items = await tx
      .select()
      .from(salesInvoiceItems)
      .where(
        and(
          eq(salesInvoiceItems.invoiceId, invoiceId),
          eq(salesInvoiceItems.organizationId, organizationId),
        ),
      );

    const shouldDeductStock =
      !options?.skipStockMovement &&
      inv.doc_type !== 'proforma' &&
      inv.doc_type !== 'export_proforma' &&
      inv.doc_type !== 'sales_adjustment';

    if (shouldDeductStock) {
      for (const item of items) {
        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId: item.productId,
          variantId: item.variantId,
          batchId: item.batchId,
          warehouseId: inv.warehouse_id,
          movementType: 'sales_dispatched',
          quantityDelta: dec(item.quantity).negated(),
          unitCost: item.costPriceSnapshot,
          referenceType: inv.doc_type === 'dispatch_challan' ? 'dispatch_challan' : 'sales_invoice',
          referenceId: inv.id,
          referenceNumber: inv.invoice_number,
          remarks: `Stock dispatched for ${inv.doc_type} ${inv.invoice_number}`,
          userId,
        });
      }
    }

    const nextStatus = inv.doc_type === 'dispatch_challan' ? 'dispatched' : 'finalized';

    await tx
      .update(salesInvoices)
      .set({
        status: nextStatus,
        finalizedAt: new Date(),
        finalizedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(salesInvoices.id, inv.id));

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: `${inv.doc_type}.finalized`,
      entityType: 'sales_invoice',
      entityId: inv.id,
      metadata: { invoiceNumber: inv.invoice_number, docType: inv.doc_type, grandTotal: inv.grand_total },
    });

    if (
      initialPayment &&
      initialPayment.amount > 0 &&
      inv.doc_type !== 'proforma' &&
      inv.doc_type !== 'export_proforma' &&
      inv.doc_type !== 'dispatch_challan'
    ) {
      await this.paymentService.recordPaymentInTx(tx, organizationId, userId, {
        partyType: 'customer',
        customerId: inv.customer_id ?? undefined,
        salesInvoiceId: inv.id,
        paymentDate: inv.invoice_date,
        amount: initialPayment.amount,
        paymentMethod: initialPayment.paymentMethod,
        referenceNumber: initialPayment.referenceNumber,
        notes: `Payment on ${inv.invoice_number}`,
      });
    }

    const [updatedInvoice] = await tx
      .select()
      .from(salesInvoices)
      .where(eq(salesInvoices.id, inv.id))
      .limit(1);

    return { invoice: updatedInvoice, items };
  }

  async convertToInvoice(
    organizationId: string,
    userId: string,
    sourceId: string,
    options?: { finalizeImmediately?: boolean },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [source] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, sourceId),
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .limit(1);
      if (!source) throw new NotFoundError('Source document not found');
      if (source.status === 'converted' || source.convertedInvoiceId) {
        throw new ConflictError('Document has already been converted to an invoice');
      }
      if (!['proforma', 'export_proforma', 'dispatch_challan'].includes(source.docType)) {
        throw new BadRequestError('Only Proforma Bills or Dispatch Challans can be converted');
      }

      const sourceItems = await tx
        .select()
        .from(salesInvoiceItems)
        .where(
          and(eq(salesInvoiceItems.invoiceId, sourceId), eq(salesInvoiceItems.organizationId, organizationId)),
        );

      const targetDocType: SalesDocType =
        source.docType === 'export_proforma' ? 'export_tax' : 'tax_invoice';

      const draftResult = await this.createInvoiceInTx(tx, organizationId, userId, {
        customerId: source.customerId,
        walkInCustomerName: source.customerNameSnapshot,
        warehouseId: source.warehouseId,
        invoiceDate: todayIsoDate(),
        dueDate: source.dueDate ?? undefined,
        placeOfSupply: source.placeOfSupply ?? undefined,
        customerPoNumber: source.customerPoNumber ?? undefined,
        paymentTerms: source.paymentTerms ?? undefined,
        taxInclusive: source.taxInclusive,
        shippingCharges: Number(source.shippingCharges),
        packagingCharges: Number(source.packagingCharges),
        additionalCharges: Number(source.additionalCharges),
        notes: source.notes ?? undefined,
        termsAndConditions: source.termsAndConditions ?? undefined,
        docType: targetDocType,
        currencyCode: source.currencyCode,
        exchangeRate: Number(source.exchangeRate),
        lutBondNumber: source.lutBondNumber ?? undefined,
        portCode: source.portCode ?? undefined,
        shippingBillNumber: source.shippingBillNumber ?? undefined,
        shippingBillDate: source.shippingBillDate ?? undefined,
        parentInvoiceId: source.id,
        items: sourceItems.map((it) => ({
          productId: it.productId,
          variantId: it.variantId,
          batchId: it.batchId,
          description: it.descriptionSnapshot ?? undefined,
          hsnSac: it.hsnSacSnapshot,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          discountPercent: Number(it.discountPercent),
          taxRate: Number(it.taxRate),
          isTaxExempt: it.isTaxExempt,
        })),
        finalizeImmediately: false,
      });

      const skipStock = source.docType === 'dispatch_challan' && source.status === 'dispatched';
      const finalResult =
        options?.finalizeImmediately !== false
          ? await this.finalizeInvoiceInTx(
              tx,
              organizationId,
              userId,
              draftResult.invoice.id,
              undefined,
              { skipStockMovement: skipStock },
            )
          : draftResult;

      await tx
        .update(salesInvoices)
        .set({
          status: 'converted',
          convertedInvoiceId: finalResult.invoice.id,
          updatedAt: new Date(),
        })
        .where(eq(salesInvoices.id, source.id));

      return finalResult;
    });
  }

  async finalizeInvoice(
    organizationId: string,
    userId: string,
    invoiceId: string,
    initialPayment?: { amount: number; paymentMethod: PaymentMethod; referenceNumber?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      return this.finalizeInvoiceInTx(tx, organizationId, userId, invoiceId, initialPayment);
    });
  }

  async cancelInvoice(
    organizationId: string,
    userId: string,
    invoiceId: string,
    reason: string,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const lockedRes = await tx.execute(sql`
        SELECT *
        FROM sales_invoices
        WHERE id = ${invoiceId}
          AND organization_id = ${organizationId}
        FOR UPDATE
      `);

      const inv = lockedRes.rows[0] as
        | {
            id: string;
            status: string;
            doc_type: string;
            warehouse_id: string;
            invoice_number: string;
            invoice_date: string;
          }
        | undefined;

      if (!inv) throw new NotFoundError('Sales invoice not found');
      if (inv.status === 'cancelled') {
        throw new ConflictError('Invoice is already cancelled');
      }
      await assertNotPeriodLocked(tx, organizationId, inv.invoice_date);

      if (
        inv.status !== 'draft' &&
        inv.doc_type !== 'proforma' &&
        inv.doc_type !== 'export_proforma' &&
        inv.doc_type !== 'sales_adjustment'
      ) {
        const items = await tx
          .select()
          .from(salesInvoiceItems)
          .where(
            and(
              eq(salesInvoiceItems.invoiceId, invoiceId),
              eq(salesInvoiceItems.organizationId, organizationId),
            ),
          );

        for (const item of items) {
          await this.inventoryService.recordMovementInTx(tx, {
            organizationId,
            productId: item.productId,
            variantId: item.variantId,
            batchId: item.batchId,
            warehouseId: inv.warehouse_id,
            movementType: 'sale_cancelled',
            quantityDelta: dec(item.quantity),
            unitCost: item.costPriceSnapshot,
            referenceType: 'sales_invoice_cancellation',
            referenceId: inv.id,
            referenceNumber: inv.invoice_number,
            remarks: `Stock reversed due to cancellation of ${inv.invoice_number}: ${reason}`,
            userId,
          });
        }
      }

      const [cancelled] = await tx
        .update(salesInvoices)
        .set({
          status: 'cancelled',
          balanceDue: '0.00',
          cancellationReason: reason,
          cancelledAt: new Date(),
          cancelledBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(salesInvoices.id, inv.id))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'invoice.cancelled',
        entityType: 'sales_invoice',
        entityId: inv.id,
        metadata: { invoiceNumber: inv.invoice_number, reason },
      });

      return cancelled;
    });
  }
}
