import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  debitNotes,
  payments,
  purchaseReturns,
  purchases,
  suppliers,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { NotFoundError } from '../../utils/errors.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export interface SupplierInput {
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  gstin?: string | null;
  state?: string | null;
  pinCode?: string | null;
  openingBalance?: number;
  creditLimit?: number;
  paymentTerms?: string | null;
  notes?: string | null;
}

export class SupplierService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listSuppliers(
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
      const conditions = [eq(suppliers.organizationId, organizationId)];

      if (query.status === 'archived') {
        conditions.push(eq(suppliers.status, 'archived'));
      } else if (query.status !== 'all') {
        conditions.push(eq(suppliers.status, 'active'));
        conditions.push(isNull(suppliers.deletedAt));
      }

      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(suppliers.name, pattern),
            ilike(suppliers.contactPerson, pattern),
            ilike(suppliers.phone, pattern),
            ilike(suppliers.gstin, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(suppliers)
        .where(whereClause);

      const orderDir = query.sortOrder === 'asc' ? asc : desc;
      const orderColumn =
        query.sortBy === 'name' ? orderDir(suppliers.name) : orderDir(suppliers.createdAt);

      const rows = await tx
        .select({
          id: suppliers.id,
          name: suppliers.name,
          contactPerson: suppliers.contactPerson,
          phone: suppliers.phone,
          email: suppliers.email,
          address: suppliers.address,
          gstin: suppliers.gstin,
          state: suppliers.state,
          pinCode: suppliers.pinCode,
          openingBalance: suppliers.openingBalance,
          creditLimit: suppliers.creditLimit,
          paymentTerms: suppliers.paymentTerms,
          notes: suppliers.notes,
          status: suppliers.status,
          createdAt: suppliers.createdAt,
          purchaseOutstanding: sql<string>`COALESCE((
            SELECT SUM(p.balance_due)
            FROM purchases p
            WHERE p.organization_id = ${organizationId}
              AND p.supplier_id = ${suppliers.id}
              AND p.status IN ('received', 'partially_paid')
          ), 0)`,
        })
        .from(suppliers)
        .where(whereClause)
        .orderBy(orderColumn)
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const enriched = rows.map((r) => ({
        ...r,
        outstandingAmount: round2(dec(r.openingBalance).plus(dec(r.purchaseOutstanding))),
      }));

      return buildPaginatedResult(enriched, count, query.page, query.limit);
    });
  }

  async getSupplierDetails(organizationId: string, supplierId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [supplier] = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, organizationId)))
        .limit(1);

      if (!supplier) throw new NotFoundError('Supplier not found');

      const supplierPurchases = await tx
        .select()
        .from(purchases)
        .where(
          and(eq(purchases.organizationId, organizationId), eq(purchases.supplierId, supplierId)),
        )
        .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt))
        .limit(100);

      const supplierPayments = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.organizationId, organizationId), eq(payments.supplierId, supplierId)))
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt))
        .limit(100);

      const returns = await tx
        .select()
        .from(purchaseReturns)
        .where(
          and(
            eq(purchaseReturns.organizationId, organizationId),
            eq(purchaseReturns.supplierId, supplierId),
          ),
        )
        .orderBy(desc(purchaseReturns.returnDate), desc(purchaseReturns.createdAt))
        .limit(100);

      const supplierDebitNotes = await tx
        .select()
        .from(debitNotes)
        .where(
          and(eq(debitNotes.organizationId, organizationId), eq(debitNotes.supplierId, supplierId)),
        )
        .orderBy(desc(debitNotes.issueDate))
        .limit(100);

      const purchaseBalanceSum = supplierPurchases
        .filter((p) => p.status === 'received' || p.status === 'partially_paid')
        .reduce((acc, p) => acc.plus(dec(p.balanceDue)), dec(0));

      const openDebitSum = supplierDebitNotes
        .filter((dn) => ['issued', 'partially_applied'].includes(dn.status))
        .reduce((acc, dn) => acc.plus(dec(dn.remainingAmount)), dec(0));

      const outstandingAmount = round2(dec(supplier.openingBalance).plus(purchaseBalanceSum));

      const rawEntries: Array<{
        date: string;
        type: 'opening' | 'purchase' | 'payment' | 'debit_note';
        reference: string;
        credit: number;
        debit: number;
        notes: string | null;
      }> = [];

      if (Number(supplier.openingBalance) !== 0) {
        rawEntries.push({
          date: supplier.createdAt.toISOString().slice(0, 10),
          type: 'opening',
          reference: 'OPENING',
          credit: Number(supplier.openingBalance),
          debit: 0,
          notes: 'Opening payable balance',
        });
      }

      for (const pur of supplierPurchases) {
        if (pur.status === 'draft' || pur.status === 'cancelled') continue;
        rawEntries.push({
          date: pur.purchaseDate,
          type: 'purchase',
          reference: pur.purchaseNumber,
          credit: Number(pur.grandTotal),
          debit: 0,
          notes: pur.supplierInvoiceNumber ? `Bill: ${pur.supplierInvoiceNumber}` : null,
        });
      }

      for (const pay of supplierPayments) {
        rawEntries.push({
          date: pay.paymentDate,
          type: 'payment',
          reference: pay.paymentNumber,
          credit: 0,
          debit: Number(pay.amount),
          notes: pay.notes ?? pay.paymentMethod,
        });
      }

      for (const dn of supplierDebitNotes) {
        rawEntries.push({
          date: dn.issueDate,
          type: 'debit_note',
          reference: dn.debitNoteNumber,
          credit: 0,
          debit: Number(dn.totalAmount),
          notes: 'Purchase return debit note',
        });
      }

      rawEntries.sort((a, b) => a.date.localeCompare(b.date));
      let running = dec(0);
      const ledger = rawEntries.map((e) => {
        running = running.plus(dec(e.credit)).minus(dec(e.debit));
        return { ...e, balance: round2(running) };
      });

      return {
        supplier,
        purchases: supplierPurchases,
        payments: supplierPayments,
        returns,
        debitNotes: supplierDebitNotes,
        openDebitBalance: round2(openDebitSum),
        outstandingAmount,
        ledger,
      };
    });
  }

  async getPayablesAgeing(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const rows = await tx
        .select({
          purchaseId: purchases.id,
          purchaseNumber: purchases.purchaseNumber,
          purchaseDate: purchases.purchaseDate,
          dueDate: purchases.dueDate,
          supplierId: purchases.supplierId,
          supplierName: purchases.supplierNameSnapshot,
          grandTotal: purchases.grandTotal,
          balanceDue: purchases.balanceDue,
          daysOverdue: sql<number>`CASE WHEN ${purchases.dueDate} IS NOT NULL THEN GREATEST((${today}::date - ${purchases.dueDate}::date), 0) ELSE GREATEST((${today}::date - ${purchases.purchaseDate}::date), 0) END::int`,
          isPastDue: sql<boolean>`${purchases.dueDate} IS NOT NULL AND ${purchases.dueDate} < ${today}`,
        })
        .from(purchases)
        .where(
          and(
            eq(purchases.organizationId, organizationId),
            sql`${purchases.status} IN ('received', 'partially_paid')`,
            sql`${purchases.balanceDue} > 0`,
          ),
        )
        .orderBy(desc(purchases.dueDate), desc(purchases.purchaseDate));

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
        purchases: rows,
      };
    });
  }

  async createSupplier(organizationId: string, userId: string, input: SupplierInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [created] = await tx
        .insert(suppliers)
        .values({
          organizationId,
          name: input.name,
          contactPerson: input.contactPerson || null,
          phone: input.phone || null,
          email: input.email || null,
          address: input.address || null,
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
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: created.id,
      });

      return created;
    });
  }

  async updateSupplier(
    organizationId: string,
    userId: string,
    supplierId: string,
    input: Partial<SupplierInput>,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.contactPerson !== undefined) patch.contactPerson = input.contactPerson || null;
      if (input.phone !== undefined) patch.phone = input.phone || null;
      if (input.email !== undefined) patch.email = input.email || null;
      if (input.address !== undefined) patch.address = input.address || null;
      if (input.gstin !== undefined) patch.gstin = input.gstin ? input.gstin.toUpperCase() : null;
      if (input.state !== undefined) patch.state = input.state || null;
      if (input.pinCode !== undefined) patch.pinCode = input.pinCode || null;
      if (input.openingBalance !== undefined) patch.openingBalance = round2(input.openingBalance);
      if (input.creditLimit !== undefined) patch.creditLimit = round2(input.creditLimit);
      if (input.paymentTerms !== undefined) patch.paymentTerms = input.paymentTerms || 'Due on Receipt';
      if (input.notes !== undefined) patch.notes = input.notes || null;

      const [updated] = await tx
        .update(suppliers)
        .set(patch)
        .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, organizationId)))
        .returning();

      if (!updated) throw new NotFoundError('Supplier not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'supplier.updated',
        entityType: 'supplier',
        entityId: supplierId,
      });

      return updated;
    });
  }

  async archiveSupplier(organizationId: string, userId: string, supplierId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(suppliers)
        .set({ status: 'archived', deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(suppliers.id, supplierId),
            eq(suppliers.organizationId, organizationId),
            isNull(suppliers.deletedAt),
          ),
        )
        .returning();

      if (!updated) throw new NotFoundError('Supplier not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'supplier.archived',
        entityType: 'supplier',
        entityId: supplierId,
      });

      return updated;
    });
  }
}
