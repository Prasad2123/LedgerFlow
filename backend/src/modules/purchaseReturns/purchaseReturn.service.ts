import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  debitNotes,
  organizations,
  purchaseItems,
  purchaseReturnItems,
  purchaseReturns,
  purchases,
  suppliers,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';

export interface CreatePurchaseReturnInput {
  purchaseId: string;
  warehouseId?: string;
  returnDate?: string;
  reason: string;
  items: Array<{
    purchaseItemId: string;
    quantity: number;
  }>;
}

export class PurchaseReturnService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listPurchaseReturns(
    organizationId: string,
    query: { page: number; limit: number; search?: string; supplierId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(purchaseReturns.organizationId, organizationId)];
      if (query.supplierId) conditions.push(eq(purchaseReturns.supplierId, query.supplierId));
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(purchaseReturns.returnNumber, p),
            ilike(purchases.purchaseNumber, p),
            ilike(suppliers.name, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseReturns)
        .innerJoin(purchases, eq(purchases.id, purchaseReturns.purchaseId))
        .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
        .where(whereClause);

      const rows = await tx
        .select({
          id: purchaseReturns.id,
          returnNumber: purchaseReturns.returnNumber,
          returnDate: purchaseReturns.returnDate,
          purchaseId: purchaseReturns.purchaseId,
          purchaseNumber: purchases.purchaseNumber,
          supplierId: purchaseReturns.supplierId,
          supplierName: suppliers.name,
          reason: purchaseReturns.reason,
          subtotal: purchaseReturns.subtotal,
          taxAmount: purchaseReturns.taxAmount,
          totalAmount: purchaseReturns.totalAmount,
          status: purchaseReturns.status,
          createdAt: purchaseReturns.createdAt,
        })
        .from(purchaseReturns)
        .innerJoin(purchases, eq(purchases.id, purchaseReturns.purchaseId))
        .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
        .where(whereClause)
        .orderBy(desc(purchaseReturns.returnDate), desc(purchaseReturns.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getPurchaseReturnById(organizationId: string, returnId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [ret] = await tx
        .select({
          id: purchaseReturns.id,
          returnNumber: purchaseReturns.returnNumber,
          returnDate: purchaseReturns.returnDate,
          purchaseId: purchaseReturns.purchaseId,
          purchaseNumber: purchases.purchaseNumber,
          supplierId: purchaseReturns.supplierId,
          supplierName: suppliers.name,
          warehouseId: purchaseReturns.warehouseId,
          reason: purchaseReturns.reason,
          subtotal: purchaseReturns.subtotal,
          taxAmount: purchaseReturns.taxAmount,
          totalAmount: purchaseReturns.totalAmount,
          status: purchaseReturns.status,
          createdAt: purchaseReturns.createdAt,
        })
        .from(purchaseReturns)
        .innerJoin(purchases, eq(purchases.id, purchaseReturns.purchaseId))
        .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
        .where(and(eq(purchaseReturns.id, returnId), eq(purchaseReturns.organizationId, organizationId)))
        .limit(1);

      if (!ret) throw new NotFoundError('Purchase return not found');

      const items = await tx
        .select({
          id: purchaseReturnItems.id,
          purchaseItemId: purchaseReturnItems.purchaseItemId,
          productId: purchaseReturnItems.productId,
          variantId: purchaseReturnItems.variantId,
          productName: purchaseItems.productNameSnapshot,
          sku: purchaseItems.skuSnapshot,
          quantity: purchaseReturnItems.quantity,
          unitCost: purchaseReturnItems.unitCost,
          taxAmount: purchaseReturnItems.taxAmount,
          lineTotal: purchaseReturnItems.lineTotal,
        })
        .from(purchaseReturnItems)
        .innerJoin(purchaseItems, eq(purchaseItems.id, purchaseReturnItems.purchaseItemId))
        .where(eq(purchaseReturnItems.purchaseReturnId, returnId));

      const [debitNote] = await tx
        .select()
        .from(debitNotes)
        .where(eq(debitNotes.purchaseReturnId, returnId))
        .limit(1);

      return { purchaseReturn: ret, items, debitNote: debitNote ?? null };
    });
  }

  async createPurchaseReturn(
    organizationId: string,
    userId: string,
    input: CreatePurchaseReturnInput,
  ) {
    if (!input.items.length) {
      throw new BadRequestError('At least one return item is required');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const [pur] = await tx
        .select()
        .from(purchases)
        .where(and(eq(purchases.id, input.purchaseId), eq(purchases.organizationId, organizationId)))
        .limit(1);
      if (!pur) throw new NotFoundError('Purchase record not found');
      if (pur.status === 'draft' || pur.status === 'cancelled') {
        throw new ConflictError(`Cannot return items on a "${pur.status}" purchase`);
      }

      const purItems = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, pur.id));
      const purItemMap = new Map(purItems.map((i) => [i.id, i]));

      const prevReturned = await tx
        .select({
          purchaseItemId: purchaseReturnItems.purchaseItemId,
          returnedQty: sql<string>`COALESCE(SUM(${purchaseReturnItems.quantity}), 0)`,
        })
        .from(purchaseReturnItems)
        .innerJoin(purchaseReturns, eq(purchaseReturns.id, purchaseReturnItems.purchaseReturnId))
        .where(
          and(
            eq(purchaseReturns.purchaseId, pur.id),
            eq(purchaseReturns.status, 'completed'),
          ),
        )
        .groupBy(purchaseReturnItems.purchaseItemId);
      const returnedMap = new Map(prevReturned.map((r) => [r.purchaseItemId, dec(r.returnedQty)]));

      const warehouseId = input.warehouseId || pur.warehouseId;
      const returnDate = input.returnDate || todayIsoDate();
      const fy = getFinancialYear(returnDate, org?.fyStart ?? 4);

      let subtotal = dec(0);
      let taxTotal = dec(0);
      let grandTotal = dec(0);

      const resolved = [];
      for (const reqLine of input.items) {
        const purItem = purItemMap.get(reqLine.purchaseItemId);
        if (!purItem) {
          throw new BadRequestError(`Purchase item not found: ${reqLine.purchaseItemId}`);
        }
        const already = returnedMap.get(purItem.id) ?? dec(0);
        const eligible = dec(purItem.quantity).minus(already);
        const qty = dec(reqLine.quantity);

        if (qty.lte(0) || qty.gt(eligible)) {
          throw new BadRequestError(
            `Return quantity (${qty.toFixed(2)}) exceeds eligible returnable quantity (${eligible.toFixed(2)}) for ${purItem.productNameSnapshot}`,
          );
        }

        const ratio = qty.div(dec(purItem.quantity));
        const lineSubtotal = dec(purItem.lineTotal).minus(dec(purItem.taxAmount)).mul(ratio);
        const lineTax = dec(purItem.taxAmount).mul(ratio);
        const lineTotal = dec(purItem.lineTotal).mul(ratio);

        subtotal = subtotal.plus(lineSubtotal);
        taxTotal = taxTotal.plus(lineTax);
        grandTotal = grandTotal.plus(lineTotal);

        resolved.push({
          purItem,
          qty,
          unitCostEffective: lineSubtotal.div(qty),
          lineTax,
          lineTotal,
        });
      }

      const returnNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'purchase_return',
        financialYear: fy,
        prefix: 'PRN',
      });

      const [ret] = await tx
        .insert(purchaseReturns)
        .values({
          organizationId,
          purchaseId: pur.id,
          supplierId: pur.supplierId,
          warehouseId,
          returnNumber,
          returnDate,
          reason: input.reason,
          subtotal: round2(subtotal),
          taxAmount: round2(taxTotal),
          totalAmount: round2(grandTotal),
          status: 'completed',
          createdBy: userId,
        })
        .returning();

      for (const line of resolved) {
        await tx.insert(purchaseReturnItems).values({
          organizationId,
          purchaseReturnId: ret.id,
          purchaseItemId: line.purItem.id,
          productId: line.purItem.productId,
          variantId: line.purItem.variantId,
          quantity: round4(line.qty),
          unitCost: round4(line.unitCostEffective),
          taxAmount: round2(line.lineTax),
          lineTotal: round2(line.lineTotal),
        });

        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId: line.purItem.productId,
          variantId: line.purItem.variantId,
          batchId: line.purItem.batchId,
          warehouseId,
          movementType: 'purchase_return',
          quantityDelta: line.qty.negated(),
          unitCost: line.purItem.unitCost,
          referenceType: 'purchase_return',
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          remarks: `Returned to supplier against ${pur.purchaseNumber}: ${input.reason}`,
          userId,
        });
      }

      const debitNoteNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'debit_note',
        financialYear: fy,
        prefix: 'DN',
      });

      const [dn] = await tx
        .insert(debitNotes)
        .values({
          organizationId,
          purchaseReturnId: ret.id,
          purchaseId: pur.id,
          supplierId: pur.supplierId,
          debitNoteNumber,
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
        action: 'purchase_return.created',
        entityType: 'purchase_return',
        entityId: ret.id,
        metadata: { returnNumber, debitNoteNumber, totalAmount: round2(grandTotal) },
      });

      return { purchaseReturn: ret, debitNote: dn };
    });
  }

  async listDebitNotes(
    organizationId: string,
    query: { page: number; limit: number; status?: string; supplierId?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(debitNotes.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(debitNotes.status, query.status));
      }
      if (query.supplierId) {
        conditions.push(eq(debitNotes.supplierId, query.supplierId));
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(debitNotes)
        .where(whereClause);

      const rows = await tx
        .select({
          id: debitNotes.id,
          debitNoteNumber: debitNotes.debitNoteNumber,
          issueDate: debitNotes.issueDate,
          totalAmount: debitNotes.totalAmount,
          appliedAmount: debitNotes.appliedAmount,
          remainingAmount: debitNotes.remainingAmount,
          status: debitNotes.status,
          purchaseId: debitNotes.purchaseId,
          supplierId: debitNotes.supplierId,
          supplierName: suppliers.name,
          purchaseReturnId: debitNotes.purchaseReturnId,
          returnNumber: purchaseReturns.returnNumber,
          createdAt: debitNotes.createdAt,
        })
        .from(debitNotes)
        .innerJoin(suppliers, eq(suppliers.id, debitNotes.supplierId))
        .leftJoin(purchaseReturns, eq(purchaseReturns.id, debitNotes.purchaseReturnId))
        .where(whereClause)
        .orderBy(desc(debitNotes.issueDate), desc(debitNotes.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async applyDebitNote(
    organizationId: string,
    userId: string,
    debitNoteId: string,
    input: { purchaseId: string; amount: number },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM debit_notes
        WHERE id = ${debitNoteId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);

      const [dn] = await tx
        .select()
        .from(debitNotes)
        .where(and(eq(debitNotes.id, debitNoteId), eq(debitNotes.organizationId, organizationId)))
        .limit(1);
      if (!dn) throw new NotFoundError('Debit note not found');
      if (!['issued', 'partially_applied'].includes(dn.status) || dec(dn.remainingAmount).lte(0)) {
        throw new ConflictError('Debit note has no remaining open balance');
      }

      const [pur] = await tx
        .select()
        .from(purchases)
        .where(and(eq(purchases.id, input.purchaseId), eq(purchases.organizationId, organizationId)))
        .limit(1);
      if (!pur) throw new NotFoundError('Purchase bill not found');
      if (pur.supplierId !== dn.supplierId) {
        throw new BadRequestError('Debit note belongs to a different supplier');
      }
      if (!['received', 'partially_paid'].includes(pur.status)) {
        throw new ConflictError('Debit note can only be applied to an unpaid received purchase bill');
      }

      const applyAmt = dec(input.amount);
      if (applyAmt.lte(0)) throw new BadRequestError('Amount must be positive');
      if (applyAmt.gt(dec(dn.remainingAmount))) {
        throw new BadRequestError('Amount exceeds debit note remaining balance');
      }
      if (applyAmt.gt(dec(pur.balanceDue))) {
        throw new BadRequestError('Amount exceeds purchase bill balance due');
      }

      const newApplied = dec(dn.appliedAmount).plus(applyAmt);
      const newRemaining = dec(dn.remainingAmount).minus(applyAmt);
      const newPaid = dec(pur.paidAmount).plus(applyAmt);
      const newDue = dec(pur.balanceDue).minus(applyAmt);

      const [updatedDn] = await tx
        .update(debitNotes)
        .set({
          appliedAmount: round2(newApplied),
          remainingAmount: round2(newRemaining),
          status: newRemaining.lte(0) ? 'applied' : 'partially_applied',
        })
        .where(eq(debitNotes.id, dn.id))
        .returning();

      const [updatedPur] = await tx
        .update(purchases)
        .set({
          paidAmount: round2(newPaid),
          balanceDue: round2(newDue),
          status: newDue.lte(0) ? 'paid' : 'partially_paid',
          updatedAt: new Date(),
        })
        .where(eq(purchases.id, pur.id))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'debit_note.applied',
        entityType: 'debit_note',
        entityId: dn.id,
        metadata: {
          debitNoteNumber: dn.debitNoteNumber,
          purchaseId: pur.id,
          purchaseNumber: pur.purchaseNumber,
          amount: round2(applyAmt),
        },
      });

      return { debitNote: updatedDn, purchase: updatedPur };
    });
  }
}
