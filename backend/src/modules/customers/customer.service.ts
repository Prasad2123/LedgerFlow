import { and, asc, desc, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import {
  creditNotes,
  customers,
  payments,
  salesInvoices,
  salesReturns,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { NotFoundError } from '../../utils/errors.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export interface CustomerInput {
  name: string;
  customerType?: string;
  phone?: string | null;
  email?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  gstin?: string | null;
  state?: string | null;
  pinCode?: string | null;
  openingBalance?: number;
  creditLimit?: number;
  paymentTerms?: string | null;
  priceListId?: string | null;
  defaultDiscountPercent?: number;
  notes?: string | null;
}

export class CustomerService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listCustomers(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: string;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(customers.organizationId, organizationId)];

      if (query.status === 'archived') {
        conditions.push(eq(customers.status, 'archived'));
      } else if (query.status !== 'all') {
        conditions.push(eq(customers.status, 'active'));
        conditions.push(isNull(customers.deletedAt));
      }

      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(customers.name, pattern),
            ilike(customers.phone, pattern),
            ilike(customers.email, pattern),
            ilike(customers.gstin, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(customers)
        .where(whereClause);

      const orderDir = query.sortOrder === 'asc' ? asc : desc;
      const orderColumn =
        query.sortBy === 'name' ? orderDir(customers.name) : orderDir(customers.createdAt);

      const rows = await tx
        .select({
          id: customers.id,
          name: customers.name,
          customerType: customers.customerType,
          phone: customers.phone,
          email: customers.email,
          billingAddress: customers.billingAddress,
          shippingAddress: customers.shippingAddress,
          gstin: customers.gstin,
          state: customers.state,
          pinCode: customers.pinCode,
          openingBalance: customers.openingBalance,
          creditLimit: customers.creditLimit,
          paymentTerms: customers.paymentTerms,
          notes: customers.notes,
          status: customers.status,
          createdAt: customers.createdAt,
          invoiceOutstanding: sql<string>`COALESCE((
            SELECT SUM(si.balance_due)
            FROM sales_invoices si
            WHERE si.organization_id = ${organizationId}
              AND si.customer_id = ${customers.id}
              AND si.status IN ('finalized', 'partially_paid')
          ), 0)`,
        })
        .from(customers)
        .where(whereClause)
        .orderBy(orderColumn)
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const enriched = rows.map((r) => ({
        ...r,
        outstandingAmount: round2(dec(r.openingBalance).plus(dec(r.invoiceOutstanding))),
      }));

      return buildPaginatedResult(enriched, count, query.page, query.limit);
    });
  }

  async getCustomerDetails(organizationId: string, customerId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [customer] = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
        .limit(1);

      if (!customer) throw new NotFoundError('Customer not found');

      const invoices = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            eq(salesInvoices.customerId, customerId),
          ),
        )
        .orderBy(desc(salesInvoices.invoiceDate), desc(salesInvoices.createdAt))
        .limit(100);

      const customerPayments = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.organizationId, organizationId), eq(payments.customerId, customerId)))
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt))
        .limit(100);

      const returns = await tx
        .select()
        .from(salesReturns)
        .where(
          and(
            eq(salesReturns.organizationId, organizationId),
            eq(salesReturns.customerId, customerId),
          ),
        )
        .orderBy(desc(salesReturns.returnDate), desc(salesReturns.createdAt))
        .limit(100);

      const customerCreditNotes = await tx
        .select()
        .from(creditNotes)
        .where(
          and(eq(creditNotes.organizationId, organizationId), eq(creditNotes.customerId, customerId)),
        )
        .orderBy(desc(creditNotes.issueDate))
        .limit(100);

      const invoiceBalanceSum = invoices
        .filter((inv) => inv.status === 'finalized' || inv.status === 'partially_paid')
        .reduce((acc, inv) => acc.plus(dec(inv.balanceDue)), dec(0));

      const openCreditSum = customerCreditNotes
        .filter((cn) => ['issued', 'partially_applied'].includes(cn.status))
        .reduce((acc, cn) => acc.plus(dec(cn.remainingAmount)), dec(0));

      const outstandingAmount = round2(dec(customer.openingBalance).plus(invoiceBalanceSum));

      // Unified ledger sorted chronologically
      const rawEntries: Array<{
        date: string;
        type: 'opening' | 'invoice' | 'payment' | 'credit_note';
        reference: string;
        debit: number;
        credit: number;
        notes: string | null;
      }> = [];

      if (Number(customer.openingBalance) !== 0) {
        rawEntries.push({
          date: customer.createdAt.toISOString().slice(0, 10),
          type: 'opening',
          reference: 'OPENING',
          debit: Number(customer.openingBalance),
          credit: 0,
          notes: 'Opening receivable balance',
        });
      }

      for (const inv of invoices) {
        if (inv.status === 'draft' || inv.status === 'cancelled') continue;
        rawEntries.push({
          date: inv.invoiceDate,
          type: 'invoice',
          reference: inv.invoiceNumber,
          debit: Number(inv.grandTotal),
          credit: 0,
          notes: inv.customerPoNumber ? `PO: ${inv.customerPoNumber}` : null,
        });
      }

      for (const pay of customerPayments) {
        rawEntries.push({
          date: pay.paymentDate,
          type: 'payment',
          reference: pay.paymentNumber,
          debit: 0,
          credit: Number(pay.amount),
          notes: pay.notes ?? pay.paymentMethod,
        });
      }

      for (const cn of customerCreditNotes) {
        rawEntries.push({
          date: cn.issueDate,
          type: 'credit_note',
          reference: cn.creditNoteNumber,
          debit: 0,
          credit: Number(cn.totalAmount),
          notes: 'Sales return credit note',
        });
      }

      rawEntries.sort((a, b) => a.date.localeCompare(b.date));
      let running = dec(0);
      const ledger = rawEntries.map((e) => {
        running = running.plus(dec(e.debit)).minus(dec(e.credit));
        return { ...e, balance: round2(running) };
      });

      return {
        customer,
        invoices,
        payments: customerPayments,
        returns,
        creditNotes: customerCreditNotes,
        openCreditBalance: round2(openCreditSum),
        outstandingAmount,
        ledger,
      };
    });
  }

  async getReceivablesAgeing(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const rows = await tx
        .select({
          invoiceId: salesInvoices.id,
          invoiceNumber: salesInvoices.invoiceNumber,
          invoiceDate: salesInvoices.invoiceDate,
          dueDate: salesInvoices.dueDate,
          customerId: salesInvoices.customerId,
          customerName: salesInvoices.customerNameSnapshot,
          grandTotal: salesInvoices.grandTotal,
          balanceDue: salesInvoices.balanceDue,
          daysOverdue: sql<number>`CASE WHEN ${salesInvoices.dueDate} IS NOT NULL THEN GREATEST((${today}::date - ${salesInvoices.dueDate}::date), 0) ELSE GREATEST((${today}::date - ${salesInvoices.invoiceDate}::date), 0) END::int`,
          isPastDue: sql<boolean>`${salesInvoices.dueDate} IS NOT NULL AND ${salesInvoices.dueDate} < ${today}`,
        })
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            sql`${salesInvoices.status} IN ('finalized', 'partially_paid')`,
            sql`${salesInvoices.balanceDue} > 0`,
          ),
        )
        .orderBy(desc(salesInvoices.dueDate), desc(salesInvoices.invoiceDate));

      const buckets = {
        current: dec(0),
        days1To30: dec(0),
        days31To60: dec(0),
        days61To90: dec(0),
        days90Plus: dec(0),
        total: dec(0),
      };

      for (const r of rows) {
        const amt = dec(r.balanceDue);
        buckets.total = buckets.total.plus(amt);
        if (!r.isPastDue || r.daysOverdue <= 0) {
          buckets.current = buckets.current.plus(amt);
        } else if (r.daysOverdue <= 30) {
          buckets.days1To30 = buckets.days1To30.plus(amt);
        } else if (r.daysOverdue <= 60) {
          buckets.days31To60 = buckets.days31To60.plus(amt);
        } else if (r.daysOverdue <= 90) {
          buckets.days61To90 = buckets.days61To90.plus(amt);
        } else {
          buckets.days90Plus = buckets.days90Plus.plus(amt);
        }
      }

      return {
        summary: {
          current: round2(buckets.current),
          days1To30: round2(buckets.days1To30),
          days31To60: round2(buckets.days31To60),
          days61To90: round2(buckets.days61To90),
          days90Plus: round2(buckets.days90Plus),
          total: round2(buckets.total),
          overdueCount: rows.filter((r) => r.isPastDue).length,
        },
        invoices: rows,
      };
    });
  }

  async createCustomer(organizationId: string, userId: string, input: CustomerInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [created] = await tx
        .insert(customers)
        .values({
          organizationId,
          name: input.name,
          customerType: input.customerType || 'retail',
          phone: input.phone || null,
          email: input.email || null,
          billingAddress: input.billingAddress || null,
          shippingAddress: input.shippingAddress || null,
          gstin: input.gstin ? input.gstin.toUpperCase() : null,
          state: input.state || null,
          pinCode: input.pinCode || null,
          openingBalance: round2(input.openingBalance ?? 0),
          creditLimit: round2(input.creditLimit ?? 0),
          paymentTerms: input.paymentTerms || 'Due on Receipt',
          notes: input.notes || null,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'customer.created',
        entityType: 'customer',
        entityId: created.id,
      });

      return created;
    });
  }

  async updateCustomer(
    organizationId: string,
    userId: string,
    customerId: string,
    input: Partial<CustomerInput>,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.customerType !== undefined) patch.customerType = input.customerType;
      if (input.phone !== undefined) patch.phone = input.phone || null;
      if (input.email !== undefined) patch.email = input.email || null;
      if (input.billingAddress !== undefined) patch.billingAddress = input.billingAddress || null;
      if (input.shippingAddress !== undefined) patch.shippingAddress = input.shippingAddress || null;
      if (input.gstin !== undefined) patch.gstin = input.gstin ? input.gstin.toUpperCase() : null;
      if (input.state !== undefined) patch.state = input.state || null;
      if (input.pinCode !== undefined) patch.pinCode = input.pinCode || null;
      if (input.openingBalance !== undefined) patch.openingBalance = round2(input.openingBalance);
      if (input.creditLimit !== undefined) patch.creditLimit = round2(input.creditLimit);
      if (input.paymentTerms !== undefined) patch.paymentTerms = input.paymentTerms || 'Due on Receipt';
      if (input.notes !== undefined) patch.notes = input.notes || null;

      const [updated] = await tx
        .update(customers)
        .set(patch)
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.organizationId, organizationId),
            ne(customers.status, 'deleted'),
          ),
        )
        .returning();

      if (!updated) throw new NotFoundError('Customer not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'customer.updated',
        entityType: 'customer',
        entityId: customerId,
      });

      return updated;
    });
  }

  async archiveCustomer(organizationId: string, userId: string, customerId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(customers)
        .set({ status: 'archived', deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.organizationId, organizationId),
            isNull(customers.deletedAt),
          ),
        )
        .returning();

      if (!updated) throw new NotFoundError('Customer not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'customer.archived',
        entityType: 'customer',
        entityId: customerId,
      });

      return updated;
    });
  }
}
