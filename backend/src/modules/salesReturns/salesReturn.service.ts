import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  creditNotes,
  customers,
  organizations,
  salesInvoiceItems,
  salesInvoices,
  salesReturnItems,
  salesReturns,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';

export interface CreateSalesReturnInput {
  salesInvoiceId: string;
  warehouseId?: string;
  returnDate?: string;
  reason: string;
  items: Array<{
    salesInvoiceItemId: string;
    quantity: number;
    condition: 'saleable' | 'damaged';
  }>;
}

export class SalesReturnService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listSalesReturns(
    organizationId: string,
    query: { page: number; limit: number; search?: string; customerId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(salesReturns.organizationId, organizationId)];
      if (query.customerId) conditions.push(eq(salesReturns.customerId, query.customerId));
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(salesReturns.returnNumber, p),
            ilike(salesInvoices.invoiceNumber, p),
            ilike(salesInvoices.customerNameSnapshot, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(salesReturns)
        .innerJoin(salesInvoices, eq(salesInvoices.id, salesReturns.salesInvoiceId))
        .where(whereClause);

      const rows = await tx
        .select({
          id: salesReturns.id,
          returnNumber: salesReturns.returnNumber,
          returnDate: salesReturns.returnDate,
          salesInvoiceId: salesReturns.salesInvoiceId,
          invoiceNumber: salesInvoices.invoiceNumber,
          customerId: salesReturns.customerId,
          customerName: salesInvoices.customerNameSnapshot,
          customerPhone: salesInvoices.customerPhoneSnapshot,
          reason: salesReturns.reason,
          subtotal: salesReturns.subtotal,
          taxAmount: salesReturns.taxAmount,
          totalAmount: salesReturns.totalAmount,
          status: salesReturns.status,
          createdAt: salesReturns.createdAt,
        })
        .from(salesReturns)
        .innerJoin(salesInvoices, eq(salesInvoices.id, salesReturns.salesInvoiceId))
        .where(whereClause)
        .orderBy(desc(salesReturns.returnDate), desc(salesReturns.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getSalesReturnById(organizationId: string, returnId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [ret] = await tx
        .select({
          id: salesReturns.id,
          returnNumber: salesReturns.returnNumber,
          returnDate: salesReturns.returnDate,
          salesInvoiceId: salesReturns.salesInvoiceId,
          invoiceNumber: salesInvoices.invoiceNumber,
          customerId: salesReturns.customerId,
          customerName: salesInvoices.customerNameSnapshot,
          warehouseId: salesReturns.warehouseId,
          reason: salesReturns.reason,
          subtotal: salesReturns.subtotal,
          taxAmount: salesReturns.taxAmount,
          totalAmount: salesReturns.totalAmount,
          status: salesReturns.status,
          createdAt: salesReturns.createdAt,
        })
        .from(salesReturns)
        .innerJoin(salesInvoices, eq(salesInvoices.id, salesReturns.salesInvoiceId))
        .where(and(eq(salesReturns.id, returnId), eq(salesReturns.organizationId, organizationId)))
        .limit(1);

      if (!ret) throw new NotFoundError('Sales return not found');

      const items = await tx
        .select({
          id: salesReturnItems.id,
          invoiceItemId: salesReturnItems.invoiceItemId,
          productId: salesReturnItems.productId,
          variantId: salesReturnItems.variantId,
          productName: salesInvoiceItems.productNameSnapshot,
          sku: salesInvoiceItems.skuSnapshot,
          quantity: salesReturnItems.quantity,
          unitPrice: salesReturnItems.unitPrice,
          taxAmount: salesReturnItems.taxAmount,
          lineTotal: salesReturnItems.lineTotal,
          condition: salesReturnItems.condition,
        })
        .from(salesReturnItems)
        .innerJoin(salesInvoiceItems, eq(salesInvoiceItems.id, salesReturnItems.invoiceItemId))
        .where(eq(salesReturnItems.salesReturnId, returnId));

      const [creditNote] = await tx
        .select()
        .from(creditNotes)
        .where(eq(creditNotes.salesReturnId, returnId))
        .limit(1);

      return { salesReturn: ret, items, creditNote: creditNote ?? null };
    });
  }

  async createSalesReturn(
    organizationId: string,
    userId: string,
    input: CreateSalesReturnInput,
  ) {
    if (!input.items.length) {
      throw new BadRequestError('At least one return item is required');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const [inv] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, input.salesInvoiceId),
            eq(salesInvoices.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!inv) throw new NotFoundError('Sales invoice not found');
      if (inv.status === 'draft' || inv.status === 'cancelled') {
        throw new ConflictError(`Cannot create return for a "${inv.status}" invoice`);
      }

      const invItems = await tx
        .select()
        .from(salesInvoiceItems)
        .where(eq(salesInvoiceItems.invoiceId, inv.id));
      const invItemMap = new Map(invItems.map((i) => [i.id, i]));

      const prevReturnedRows = await tx
        .select({
          invoiceItemId: salesReturnItems.invoiceItemId,
          returnedQty: sql<string>`COALESCE(SUM(${salesReturnItems.quantity}), 0)`,
        })
        .from(salesReturnItems)
        .innerJoin(salesReturns, eq(salesReturns.id, salesReturnItems.salesReturnId))
        .where(
          and(
            eq(salesReturns.salesInvoiceId, inv.id),
            eq(salesReturns.status, 'completed'),
          ),
        )
        .groupBy(salesReturnItems.invoiceItemId);
      const returnedMap = new Map(prevReturnedRows.map((r) => [r.invoiceItemId, dec(r.returnedQty)]));

      const warehouseId = input.warehouseId || inv.warehouseId;
      const returnDate = input.returnDate || todayIsoDate();
      const fy = getFinancialYear(returnDate, org?.financialYearStartMonth ?? 4);

      let subtotal = dec(0);
      let cgstTotal = dec(0);
      let sgstTotal = dec(0);
      let igstTotal = dec(0);
      let taxTotal = dec(0);
      let grandTotal = dec(0);

      const resolvedLines: Array<{
        invItem: typeof salesInvoiceItems.$inferSelect;
        qty: ReturnType<typeof dec>;
        unitPriceEffective: ReturnType<typeof dec>;
        lineTax: ReturnType<typeof dec>;
        lineTotal: ReturnType<typeof dec>;
        condition: 'saleable' | 'damaged';
      }> = [];

      for (const reqItem of input.items) {
        const invItem = invItemMap.get(reqItem.salesInvoiceItemId);
        if (!invItem) {
          throw new BadRequestError(`Invoice item not found: ${reqItem.salesInvoiceItemId}`);
        }
        const alreadyReturned = returnedMap.get(invItem.id) ?? dec(0);
        const eligible = dec(invItem.quantity).minus(alreadyReturned);
        const qty = dec(reqItem.quantity);

        if (qty.lte(0) || qty.gt(eligible)) {
          throw new BadRequestError(
            `Return quantity (${qty.toFixed(2)}) exceeds eligible returnable quantity (${eligible.toFixed(2)}) for ${invItem.productNameSnapshot}`,
          );
        }

        const ratio = qty.div(dec(invItem.quantity));
        const lineTaxable = dec(invItem.taxableAmount).mul(ratio);
        const lineCgst = dec(invItem.cgstAmount).mul(ratio);
        const lineSgst = dec(invItem.sgstAmount).mul(ratio);
        const lineIgst = dec(invItem.igstAmount).mul(ratio);
        const lineTax = dec(invItem.taxAmount).mul(ratio);
        const lineTotal = dec(invItem.lineTotal).mul(ratio);

        subtotal = subtotal.plus(lineTaxable);
        cgstTotal = cgstTotal.plus(lineCgst);
        sgstTotal = sgstTotal.plus(lineSgst);
        igstTotal = igstTotal.plus(lineIgst);
        taxTotal = taxTotal.plus(lineTax);
        grandTotal = grandTotal.plus(lineTotal);

        resolvedLines.push({
          invItem,
          qty,
          unitPriceEffective: lineTaxable.div(qty),
          lineTax,
          lineTotal,
          condition: reqItem.condition,
        });
      }

      const returnNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'sales_return',
        financialYear: fy,
        prefix: 'SRN',
      });

      const [ret] = await tx
        .insert(salesReturns)
        .values({
          organizationId,
          salesInvoiceId: inv.id,
          customerId: inv.customerId,
          warehouseId,
          returnNumber,
          returnDate,
          reason: input.reason,
          subtotal: round2(subtotal),
          cgstAmount: round2(cgstTotal),
          sgstAmount: round2(sgstTotal),
          igstAmount: round2(igstTotal),
          taxAmount: round2(taxTotal),
          totalAmount: round2(grandTotal),
          status: 'completed',
          createdBy: userId,
        })
        .returning();

      for (const line of resolvedLines) {
        await tx.insert(salesReturnItems).values({
          organizationId,
          salesReturnId: ret.id,
          invoiceItemId: line.invItem.id,
          productId: line.invItem.productId,
          variantId: line.invItem.variantId,
          quantity: round4(line.qty),
          condition: line.condition,
          unitPrice: round4(line.unitPriceEffective),
          taxAmount: round2(line.lineTax),
          lineTotal: round2(line.lineTotal),
        });

        if (line.condition === 'saleable') {
          await this.inventoryService.recordMovementInTx(tx, {
            organizationId,
            productId: line.invItem.productId,
            variantId: line.invItem.variantId,
            batchId: line.invItem.batchId,
            warehouseId,
            movementType: 'customer_return',
            quantityDelta: line.qty,
            unitCost: line.invItem.costPriceSnapshot,
            referenceType: 'sales_return',
            referenceId: ret.id,
            referenceNumber: ret.returnNumber,
            remarks: `Saleable return for ${inv.invoiceNumber}: ${input.reason}`,
            userId,
          });
        }
      }

      const creditNoteNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'credit_note',
        financialYear: fy,
        prefix: 'CN',
      });

      const [cn] = await tx
        .insert(creditNotes)
        .values({
          organizationId,
          salesReturnId: ret.id,
          salesInvoiceId: inv.id,
          customerId: inv.customerId,
          creditNoteNumber,
          issueDate: returnDate,
          totalAmount: round2(grandTotal),
          appliedAmount: '0.00',
          remainingAmount: round2(grandTotal),
          status: 'issued',
          createdBy: userId,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'sales_return.created',
        entityType: 'sales_return',
        entityId: ret.id,
        metadata: {
          returnNumber,
          creditNoteNumber,
          totalAmount: round2(grandTotal),
        },
      });

      return { salesReturn: ret, creditNote: cn };
    });
  }

  async listCreditNotes(
    organizationId: string,
    query: { page: number; limit: number; status?: string; customerId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(creditNotes.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(creditNotes.status, query.status));
      }
      if (query.customerId) {
        conditions.push(eq(creditNotes.customerId, query.customerId));
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(creditNotes)
        .where(whereClause);

      const rows = await tx
        .select({
          id: creditNotes.id,
          creditNoteNumber: creditNotes.creditNoteNumber,
          issueDate: creditNotes.issueDate,
          totalAmount: creditNotes.totalAmount,
          appliedAmount: creditNotes.appliedAmount,
          remainingAmount: creditNotes.remainingAmount,
          status: creditNotes.status,
          customerId: creditNotes.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          salesInvoiceId: creditNotes.salesInvoiceId,
          salesReturnId: creditNotes.salesReturnId,
          returnNumber: salesReturns.returnNumber,
          createdAt: creditNotes.createdAt,
        })
        .from(creditNotes)
        .leftJoin(salesReturns, eq(salesReturns.id, creditNotes.salesReturnId))
        .leftJoin(customers, eq(customers.id, creditNotes.customerId))
        .where(whereClause)
        .orderBy(desc(creditNotes.issueDate), desc(creditNotes.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async applyCreditNote(
    organizationId: string,
    userId: string,
    creditNoteId: string,
    input: { salesInvoiceId: string; amount: number },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM credit_notes
        WHERE id = ${creditNoteId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);

      const [cn] = await tx
        .select()
        .from(creditNotes)
        .where(and(eq(creditNotes.id, creditNoteId), eq(creditNotes.organizationId, organizationId)))
        .limit(1);
      if (!cn) throw new NotFoundError('Credit note not found');
      if (!['issued', 'partially_applied'].includes(cn.status) || dec(cn.remainingAmount).lte(0)) {
        throw new ConflictError('Credit note has no remaining open balance');
      }

      const [inv] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, input.salesInvoiceId),
            eq(salesInvoices.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!inv) throw new NotFoundError('Sales invoice not found');
      if (!['finalized', 'partially_paid'].includes(inv.status)) {
        throw new ConflictError('Credit note can only be applied to an unpaid finalized invoice');
      }
      if (cn.customerId && inv.customerId && cn.customerId !== inv.customerId) {
        throw new BadRequestError('Credit note belongs to a different customer');
      }

      const applyAmt = dec(input.amount);
      if (applyAmt.lte(0)) throw new BadRequestError('Amount must be positive');
      if (applyAmt.gt(dec(cn.remainingAmount))) {
        throw new BadRequestError('Amount exceeds credit note remaining balance');
      }
      if (applyAmt.gt(dec(inv.balanceDue))) {
        throw new BadRequestError('Amount exceeds invoice balance due');
      }

      const newApplied = dec(cn.appliedAmount).plus(applyAmt);
      const newRemaining = dec(cn.remainingAmount).minus(applyAmt);
      const newPaid = dec(inv.paidAmount).plus(applyAmt);
      const newDue = dec(inv.balanceDue).minus(applyAmt);
      const newInvStatus = newDue.lte(0) ? 'paid' : 'partially_paid';

      const [updatedCn] = await tx
        .update(creditNotes)
        .set({
          appliedAmount: round2(newApplied),
          remainingAmount: round2(newRemaining),
          status: newRemaining.lte(0) ? 'applied' : 'partially_applied',
        })
        .where(eq(creditNotes.id, cn.id))
        .returning();

      const [updatedInv] = await tx
        .update(salesInvoices)
        .set({
          paidAmount: round2(newPaid),
          balanceDue: round2(newDue),
          status: newInvStatus,
          updatedAt: new Date(),
        })
        .where(eq(salesInvoices.id, inv.id))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'credit_note.applied',
        entityType: 'credit_note',
        entityId: cn.id,
        metadata: {
          creditNoteNumber: cn.creditNoteNumber,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          amount: round2(applyAmt),
        },
      });

      return { creditNote: updatedCn, invoice: updatedInv };
    });
  }
}
