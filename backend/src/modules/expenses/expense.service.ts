import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  approvalRequests,
  expenseCategories,
  expenses,
  organizations,
  users,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { getFinancialYear, round2, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { DEFAULT_EXPENSE_CATEGORIES } from '../organizations/constants.js';

export interface CreateExpenseInput {
  categoryId: string;
  expenseDate?: string;
  vendorName?: string;
  title: string;
  amount: number;
  paymentMethod?: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other';
  referenceNumber?: string;
  status?: 'draft' | 'approved' | 'paid';
  submitForApproval?: boolean;
}

export class ExpenseService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listCategories(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const existing = await tx
        .select()
        .from(expenseCategories)
        .where(
          and(
            eq(expenseCategories.organizationId, organizationId),
            eq(expenseCategories.isActive, true),
          ),
        )
        .orderBy(asc(expenseCategories.name));

      if (existing.length > 0) return existing;

      await tx
        .insert(expenseCategories)
        .values(
          DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
            organizationId,
            name,
            isSystem: true,
          })),
        )
        .onConflictDoNothing();

      return tx
        .select()
        .from(expenseCategories)
        .where(
          and(
            eq(expenseCategories.organizationId, organizationId),
            eq(expenseCategories.isActive, true),
          ),
        )
        .orderBy(asc(expenseCategories.name));
    });
  }

  async createCategory(organizationId: string, userId: string, input: { name: string }) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const dup = await tx
        .select({ id: expenseCategories.id })
        .from(expenseCategories)
        .where(
          and(
            eq(expenseCategories.organizationId, organizationId),
            sql`LOWER(${expenseCategories.name}) = LOWER(${input.name})`,
          ),
        )
        .limit(1);
      if (dup.length > 0) {
        throw new ConflictError(`Expense category "${input.name}" already exists`);
      }

      const [created] = await tx
        .insert(expenseCategories)
        .values({
          organizationId,
          name: input.name,
          isSystem: false,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'expense_category.created',
        entityType: 'expense_category',
        entityId: created.id,
      });

      return created;
    });
  }

  async listExpenses(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: string;
      categoryId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(expenses.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(expenses.status, query.status));
      }
      if (query.categoryId) conditions.push(eq(expenses.categoryId, query.categoryId));
      if (query.fromDate) conditions.push(sql`${expenses.expenseDate} >= ${query.fromDate}`);
      if (query.toDate) conditions.push(sql`${expenses.expenseDate} <= ${query.toDate}`);
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(expenses.expenseNumber, p),
            ilike(expenses.description, p),
            ilike(expenses.vendorPayee, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(expenses)
        .where(whereClause);

      const rows = await tx
        .select({
          id: expenses.id,
          expenseNumber: expenses.expenseNumber,
          expenseDate: expenses.expenseDate,
          categoryId: expenses.categoryId,
          categoryName: expenseCategories.name,
          vendorName: expenses.vendorPayee,
          title: expenses.description,
          amount: expenses.amount,
          totalAmount: expenses.amount,
          paymentMethod: expenses.paymentMethod,
          referenceNumber: expenses.referenceNumber,
          status: expenses.status,
          approvedAt: expenses.approvedAt,
          createdByName: users.fullName,
          createdAt: expenses.createdAt,
        })
        .from(expenses)
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
        .innerJoin(users, eq(users.id, expenses.createdBy))
        .where(whereClause)
        .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getExpenseSummary(
    organizationId: string,
    query: { fromDate?: string; toDate?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(expenses.organizationId, organizationId),
        sql`${expenses.status} != 'cancelled'`,
      ];
      if (query.fromDate) conditions.push(sql`${expenses.expenseDate} >= ${query.fromDate}`);
      if (query.toDate) conditions.push(sql`${expenses.expenseDate} <= ${query.toDate}`);

      const byCategory = await tx
        .select({
          categoryId: expenseCategories.id,
          categoryName: expenseCategories.name,
          totalAmount: sql<string>`COALESCE(SUM(${expenses.amount}), 0)`,
          paidAmount: sql<string>`COALESCE(SUM(CASE WHEN ${expenses.status} = 'paid' THEN ${expenses.amount} ELSE 0 END), 0)`,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(expenses)
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
        .where(and(...conditions))
        .groupBy(expenseCategories.id, expenseCategories.name)
        .orderBy(desc(sql`SUM(${expenses.amount})`));

      const totalAmount = byCategory.reduce((acc, c) => acc + Number(c.totalAmount), 0);
      const totalPaid = byCategory.reduce((acc, c) => acc + Number(c.paidAmount), 0);

      return {
        totalAmount: round2(totalAmount),
        totalPaid: round2(totalPaid),
        byCategory,
      };
    });
  }

  async createExpense(organizationId: string, userId: string, input: CreateExpenseInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [cat] = await tx
        .select()
        .from(expenseCategories)
        .where(
          and(
            eq(expenseCategories.id, input.categoryId),
            eq(expenseCategories.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!cat) throw new BadRequestError('Invalid expense category');

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const expenseDate = input.expenseDate || todayIsoDate();
      const expenseNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'expense',
        financialYear: getFinancialYear(expenseDate, org?.fyStart ?? 4),
        prefix: 'EXP',
      });

      const amt = Number(input.amount);
      const status = input.submitForApproval ? 'pending_approval' : (input.status ?? 'paid');

      const [created] = await tx
        .insert(expenses)
        .values({
          organizationId,
          categoryId: cat.id,
          expenseNumber,
          expenseDate,
          vendorPayee: input.vendorName || null,
          description: input.title,
          amount: round2(amt),
          paymentMethod: input.paymentMethod || 'bank_transfer',
          referenceNumber: input.referenceNumber || null,
          status,
          approvedBy: status === 'approved' || status === 'paid' ? userId : null,
          approvedAt: status === 'approved' || status === 'paid' ? new Date() : null,
          createdBy: userId,
        })
        .returning();

      if (input.submitForApproval) {
        await tx.insert(approvalRequests).values({
          organizationId,
          entityType: 'expense',
          entityId: created.id,
          referenceNumber: created.expenseNumber,
          requestedAction: 'approve_expense',
          requestedBy: userId,
          status: 'pending',
          reason: `Expense approval requested: ${input.title} (${round2(amt)})`,
          metadata: { expenseId: created.id, expenseNumber, amount: round2(amt) },
        });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'expense.created',
        entityType: 'expense',
        entityId: created.id,
        metadata: { expenseNumber, amount: round2(amt), status },
      });

      return created;
    });
  }

  async approveExpense(organizationId: string, userId: string, expenseId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [exp] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.organizationId, organizationId)))
        .limit(1);
      if (!exp) throw new NotFoundError('Expense not found');
      if (exp.status !== 'draft' && exp.status !== 'pending_approval') {
        throw new ConflictError(`Expense is already "${exp.status}"`);
      }

      const [updated] = await tx
        .update(expenses)
        .set({ status: 'approved', approvedBy: userId, approvedAt: new Date(), updatedAt: new Date() })
        .where(eq(expenses.id, expenseId))
        .returning();

      await tx
        .update(approvalRequests)
        .set({
          status: 'approved',
          approverId: userId,
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(approvalRequests.organizationId, organizationId),
            eq(approvalRequests.entityType, 'expense'),
            eq(approvalRequests.entityId, expenseId),
            eq(approvalRequests.status, 'pending'),
          ),
        );

      return updated;
    });
  }

  async payExpense(
    organizationId: string,
    userId: string,
    expenseId: string,
    input?: {
      paymentMethod?: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other';
      referenceNumber?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [exp] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.organizationId, organizationId)))
        .limit(1);
      if (!exp) throw new NotFoundError('Expense not found');
      if (exp.status === 'cancelled' || exp.status === 'paid') {
        throw new ConflictError(`Expense is already "${exp.status}"`);
      }

      const [updated] = await tx
        .update(expenses)
        .set({
          status: 'paid',
          paymentMethod: input?.paymentMethod ?? exp.paymentMethod,
          referenceNumber: input?.referenceNumber ?? exp.referenceNumber,
          approvedBy: exp.approvedBy ?? userId,
          approvedAt: exp.approvedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(expenses.id, expenseId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'expense.paid',
        entityType: 'expense',
        entityId: expenseId,
      });

      return updated;
    });
  }

  async cancelExpense(organizationId: string, userId: string, expenseId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [exp] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.organizationId, organizationId)))
        .limit(1);
      if (!exp) throw new NotFoundError('Expense not found');
      if (exp.status === 'cancelled') throw new ConflictError('Expense is already cancelled');

      const [updated] = await tx
        .update(expenses)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(expenses.id, expenseId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'expense.cancelled',
        entityType: 'expense',
        entityId: expenseId,
      });

      return updated;
    });
  }
}
