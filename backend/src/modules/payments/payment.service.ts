import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  customers,
  organizations,
  paymentAllocations,
  payments,
  purchasePayments,
  purchases,
  salesInvoices,
  suppliers,
  tdsEntries,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { findIdempotentResponse, saveIdempotentResponse } from '../../utils/idempotency.js';
import { dec, getFinancialYear, round2, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';
import { nextSequentialNumber } from '../../utils/sequences.js';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'other';

export interface RecordPaymentInput {
  partyType: 'customer' | 'supplier';
  isRefund?: boolean;
  customerId?: string;
  supplierId?: string;
  salesInvoiceId?: string;
  purchaseId?: string;
  bankAccountId?: string | null;
  paymentDate?: string;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  notes?: string;
  idempotencyKey?: string;
}

export class PaymentService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listPayments(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      direction?: 'incoming' | 'outgoing';
      paymentMethod?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(payments.organizationId, organizationId), isNull(payments.deletedAt)];
      if (query.direction) conditions.push(eq(payments.direction, query.direction));
      if (query.paymentMethod) conditions.push(eq(payments.paymentMethod, query.paymentMethod));
      if (query.fromDate) conditions.push(sql`${payments.paymentDate} >= ${query.fromDate}`);
      if (query.toDate) conditions.push(sql`${payments.paymentDate} <= ${query.toDate}`);
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(payments.paymentNumber, pattern),
            ilike(payments.referenceNumber, pattern),
            ilike(customers.name, pattern),
            ilike(suppliers.name, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(payments)
        .leftJoin(customers, eq(customers.id, payments.customerId))
        .leftJoin(suppliers, eq(suppliers.id, payments.supplierId))
        .where(whereClause);

      const rows = await tx
        .select({
          id: payments.id,
          paymentNumber: payments.paymentNumber,
          direction: payments.direction,
          partyType: payments.partyType,
          customerId: payments.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          supplierId: payments.supplierId,
          supplierName: suppliers.name,
          paymentDate: payments.paymentDate,
          amount: payments.amount,
          paymentMethod: payments.paymentMethod,
          referenceNumber: payments.referenceNumber,
          notes: payments.notes,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .leftJoin(customers, eq(customers.id, payments.customerId))
        .leftJoin(suppliers, eq(suppliers.id, payments.supplierId))
        .where(whereClause)
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async recordPaymentInTx(
    tx: AppDb,
    organizationId: string,
    userId: string,
    input: RecordPaymentInput,
  ) {
    const amountDec = dec(input.amount);
    if (amountDec.lte(0)) {
      throw new BadRequestError('Payment amount must be greater than zero');
    }

    const paymentDate = input.paymentDate || todayIsoDate();
    await assertNotPeriodLocked(tx, organizationId, paymentDate);

    const [org] = await tx
      .select({ fyStart: organizations.financialYearStartMonth })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const fy = getFinancialYear(paymentDate, org?.fyStart ?? 4);
    const paymentNumber = await nextSequentialNumber(tx, {
      organizationId,
      sequenceType: 'payment',
      financialYear: fy,
      prefix: input.isRefund ? 'REF' : 'PAY',
    });

    const isRefund = Boolean(input.isRefund);

    if (input.partyType === 'customer') {
      let customerId = input.customerId ?? null;

      if (input.salesInvoiceId && !isRefund) {
        const lockedInvRes = await tx.execute(sql`
          SELECT id, customer_id, status, grand_total, paid_amount, balance_due, invoice_number
          FROM sales_invoices
          WHERE id = ${input.salesInvoiceId}
            AND organization_id = ${organizationId}
          FOR UPDATE
        `);
        const inv = lockedInvRes.rows[0] as
          | {
              id: string;
              customer_id: string | null;
              status: string;
              grand_total: string;
              paid_amount: string;
              balance_due: string;
              invoice_number: string;
            }
          | undefined;

        if (!inv) throw new NotFoundError('Sales invoice not found');
        if (inv.status === 'draft' || inv.status === 'cancelled') {
          throw new ConflictError(`Cannot record payment against a ${inv.status} invoice`);
        }

        const currentDue = dec(inv.balance_due);
        if (amountDec.gt(currentDue)) {
          throw new BadRequestError(
            `Payment amount (${round2(amountDec)}) exceeds invoice balance due (${round2(currentDue)})`,
          );
        }

        if (!customerId && inv.customer_id) {
          customerId = inv.customer_id;
        }

        const [payment] = await tx
          .insert(payments)
          .values({
            organizationId,
            paymentNumber,
            direction: 'incoming',
            partyType: 'customer',
            customerId,
            bankAccountId: input.bankAccountId ?? null,
            paymentDate,
            amount: round2(amountDec),
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber || null,
            notes: input.notes || null,
            createdBy: userId,
          })
          .returning();

        await tx.insert(paymentAllocations).values({
          organizationId,
          paymentId: payment.id,
          salesInvoiceId: inv.id,
          allocatedAmount: round2(amountDec),
        });

        const newPaid = dec(inv.paid_amount).plus(amountDec);
        const newDue = dec(inv.grand_total).minus(newPaid);
        const newStatus = newDue.lte(0) ? 'paid' : 'partially_paid';

        await tx
          .update(salesInvoices)
          .set({
            paidAmount: round2(newPaid),
            balanceDue: round2(newDue.lt(0) ? 0 : newDue),
            status: newStatus,
            updatedAt: new Date(),
          })
          .where(eq(salesInvoices.id, inv.id));

        await writeAuditLog(tx, {
          organizationId,
          userId,
          action: 'payment.recorded',
          entityType: 'payment',
          entityId: payment.id,
          metadata: {
            paymentNumber,
            salesInvoiceId: inv.id,
            invoiceNumber: inv.invoice_number,
            amount: round2(amountDec),
          },
        });

        return payment;
      }

      if (!customerId) {
        throw new BadRequestError('Customer or sales invoice is required');
      }

      const [cust] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
        .limit(1);
      if (!cust) throw new NotFoundError('Customer not found');

      const [payment] = await tx
        .insert(payments)
        .values({
          organizationId,
          paymentNumber,
          direction: isRefund ? 'outgoing' : 'incoming',
          partyType: 'customer',
          customerId,
          bankAccountId: input.bankAccountId ?? null,
          paymentDate,
          amount: round2(amountDec),
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber || null,
          notes: input.notes || (isRefund ? 'Customer refund issued' : null),
          createdBy: userId,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: isRefund ? 'payment.customer_refund' : 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        metadata: { paymentNumber, customerId, amount: round2(amountDec), isRefund },
      });

      return payment;
    }

    // Supplier outgoing payout or incoming refund
    let supplierId = input.supplierId ?? null;
    if (input.purchaseId && !isRefund) {
      const lockedPurRes = await tx.execute(sql`
        SELECT id, supplier_id, status, grand_total, paid_amount, balance_due, purchase_number
        FROM purchases
        WHERE id = ${input.purchaseId}
          AND organization_id = ${organizationId}
        FOR UPDATE
      `);
      const pur = lockedPurRes.rows[0] as
        | {
            id: string;
            supplier_id: string;
            status: string;
            grand_total: string;
            paid_amount: string;
            balance_due: string;
            purchase_number: string;
          }
        | undefined;

      if (!pur) throw new NotFoundError('Purchase record not found');
      if (pur.status === 'draft' || pur.status === 'cancelled') {
        throw new ConflictError(`Cannot record payment against a ${pur.status} purchase`);
      }

      const currentDue = dec(pur.balance_due);
      if (amountDec.gt(currentDue)) {
        throw new BadRequestError(
          `Payment amount (${round2(amountDec)}) exceeds purchase balance due (${round2(currentDue)})`,
        );
      }

      supplierId = supplierId ?? pur.supplier_id;

      const [payment] = await tx
        .insert(payments)
        .values({
          organizationId,
          paymentNumber,
          direction: 'outgoing',
          partyType: 'supplier',
          supplierId,
          bankAccountId: input.bankAccountId ?? null,
          paymentDate,
          amount: round2(amountDec),
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber || null,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      await tx.insert(paymentAllocations).values({
        organizationId,
        paymentId: payment.id,
        purchaseId: pur.id,
        allocatedAmount: round2(amountDec),
      });

      await tx.insert(purchasePayments).values({
        organizationId,
        purchaseId: pur.id,
        paymentId: payment.id,
        amount: round2(amountDec),
      });

      const newPaid = dec(pur.paid_amount).plus(amountDec);
      const newDue = dec(pur.grand_total).minus(newPaid);
      const newStatus = newDue.lte(0) ? 'paid' : 'partially_paid';

      await tx
        .update(purchases)
        .set({
          paidAmount: round2(newPaid),
          balanceDue: round2(newDue.lt(0) ? 0 : newDue),
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(purchases.id, pur.id));

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        metadata: {
          paymentNumber,
          purchaseId: pur.id,
          purchaseNumber: pur.purchase_number,
          amount: round2(amountDec),
        },
      });

      return payment;
    }

    if (!supplierId) {
      throw new BadRequestError('Supplier or purchase is required');
    }

    const [sup] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, organizationId)))
      .limit(1);
    if (!sup) throw new NotFoundError('Supplier not found');

    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId,
        paymentNumber,
        direction: isRefund ? 'incoming' : 'outgoing',
        partyType: 'supplier',
        supplierId,
        bankAccountId: input.bankAccountId ?? null,
        paymentDate,
        amount: round2(amountDec),
        paymentMethod: input.paymentMethod,
        referenceNumber: input.referenceNumber || null,
        notes: input.notes || (isRefund ? 'Supplier refund received' : null),
        createdBy: userId,
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId,
      userId,
      action: isRefund ? 'payment.supplier_refund' : 'payment.recorded',
      entityType: 'payment',
      entityId: payment.id,
      metadata: { paymentNumber, supplierId, amount: round2(amountDec), isRefund },
    });

    return payment;
  }

  async listTdsEntries(organizationId: string, direction?: 'receivable' | 'payable') {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const cond = [eq(tdsEntries.organizationId, organizationId), isNull(tdsEntries.deletedAt)];
      if (direction) cond.push(eq(tdsEntries.direction, direction));
      return tx
        .select({
          entry: tdsEntries,
          customerName: customers.name,
          supplierName: suppliers.name,
        })
        .from(tdsEntries)
        .leftJoin(customers, eq(customers.id, tdsEntries.customerId))
        .leftJoin(suppliers, eq(suppliers.id, tdsEntries.supplierId))
        .where(and(...cond))
        .orderBy(desc(tdsEntries.entryDate), desc(tdsEntries.createdAt));
    });
  }

  async createTdsEntry(
    organizationId: string,
    userId: string,
    input: {
      direction: 'receivable' | 'payable';
      customerId?: string;
      supplierId?: string;
      salesInvoiceId?: string;
      purchaseId?: string;
      entryDate?: string;
      sectionCode: string;
      ratePercent: number;
      baseAmount: number;
      tdsAmount?: number;
      certificateNumber?: string;
      notes?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const entryDate = input.entryDate || todayIsoDate();
      await assertNotPeriodLocked(tx, organizationId, entryDate);

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const fy = getFinancialYear(entryDate, org?.fyStart ?? 4);
      const entryNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'tds',
        financialYear: fy,
        prefix: 'TDS',
      });

      const computedTds =
        input.tdsAmount !== undefined
          ? round2(input.tdsAmount)
          : round2(dec(input.baseAmount).mul(dec(input.ratePercent)).div(100));

      const [created] = await tx
        .insert(tdsEntries)
        .values({
          organizationId,
          entryNumber,
          direction: input.direction,
          customerId: input.customerId ?? null,
          supplierId: input.supplierId ?? null,
          salesInvoiceId: input.salesInvoiceId ?? null,
          purchaseId: input.purchaseId ?? null,
          entryDate,
          sectionCode: input.sectionCode,
          ratePercent: String(input.ratePercent),
          baseAmount: round2(input.baseAmount),
          tdsAmount: computedTds,
          certificateNumber: input.certificateNumber || null,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      return created;
    });
  }

  async createPayment(organizationId: string, userId: string, input: RecordPaymentInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const cached = await findIdempotentResponse(
          tx,
          organizationId,
          'payments:create',
          input.idempotencyKey,
        );
        if (cached) {
          return { payment: cached.body, deduplicated: true };
        }
      }

      const payment = await this.recordPaymentInTx(tx, organizationId, userId, input);

      if (input.idempotencyKey) {
        await saveIdempotentResponse(
          tx,
          organizationId,
          'payments:create',
          input.idempotencyKey,
          201,
          payment,
        );
      }

      return { payment, deduplicated: false };
    });
  }
}
