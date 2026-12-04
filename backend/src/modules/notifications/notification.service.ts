import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import {
  notifications,
  productBatches,
  products,
  purchases,
  salesInvoices,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { NotFoundError } from '../../utils/errors.js';
import { todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export class NotificationService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listNotifications(
    organizationId: string,
    userId: string,
    query: { page: number; limit: number; unreadOnly?: boolean; type?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(notifications.organizationId, organizationId),
        or(isNull(notifications.userId), eq(notifications.userId, userId))!,
      ];
      if (query.unreadOnly) {
        conditions.push(eq(notifications.isRead, false));
      }
      if (query.type && query.type !== 'all') {
        conditions.push(eq(notifications.eventType, query.type));
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(whereClause);

      const [{ unreadCount }] = await tx
        .select({ unreadCount: sql<number>`count(*)::int` })
        .from(notifications)
        .where(
          and(
            eq(notifications.organizationId, organizationId),
            or(isNull(notifications.userId), eq(notifications.userId, userId))!,
            eq(notifications.isRead, false),
          ),
        );

      const rows = await tx
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        ...buildPaginatedResult(rows, count, query.page, query.limit),
        unreadCount,
      };
    });
  }

  async markAsRead(organizationId: string, userId: string, notificationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(notifications)
        .set({ isRead: true, readAt: new Date() })
        .where(
          and(
            eq(notifications.id, notificationId),
            eq(notifications.organizationId, organizationId),
            or(isNull(notifications.userId), eq(notifications.userId, userId))!,
          ),
        )
        .returning();

      if (!updated) throw new NotFoundError('Notification not found');
      return updated;
    });
  }

  async markAllAsRead(organizationId: string, userId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx
        .update(notifications)
        .set({ isRead: true, readAt: new Date() })
        .where(
          and(
            eq(notifications.organizationId, organizationId),
            or(isNull(notifications.userId), eq(notifications.userId, userId))!,
            eq(notifications.isRead, false),
          ),
        );

      return { markedAllRead: true };
    });
  }

  async refreshOperationalAlerts(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() + 30);
      const cutoffStr = cutoffDate.toISOString().slice(0, 10);

      let generated = 0;

      const overdueInvoices = await tx
        .select({
          id: salesInvoices.id,
          invoiceNumber: salesInvoices.invoiceNumber,
          customerName: salesInvoices.customerNameSnapshot,
          balanceDue: salesInvoices.balanceDue,
          dueDate: salesInvoices.dueDate,
        })
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            sql`${salesInvoices.status} IN ('finalized', 'partially_paid')`,
            sql`${salesInvoices.dueDate} IS NOT NULL AND ${salesInvoices.dueDate} < ${today}`,
            sql`${salesInvoices.balanceDue} > 0`,
          ),
        )
        .limit(20);

      for (const inv of overdueInvoices) {
        const dedupeKey = `overdue_receivable:${inv.id}`;
        const exists = await tx
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.organizationId, organizationId),
              eq(notifications.dedupeKey, dedupeKey),
              eq(notifications.isRead, false),
            ),
          )
          .limit(1);
        if (exists.length === 0) {
          await tx.insert(notifications).values({
            organizationId,
            eventType: 'overdue_receivable',
            dedupeKey,
            title: `Overdue invoice: ${inv.invoiceNumber}`,
            message: `${inv.customerName} owes ${inv.balanceDue} (due ${inv.dueDate})`,
            entityType: 'sales_invoice',
            entityId: inv.id,
          });
          generated += 1;
        }
      }

      const overduePurchases = await tx
        .select({
          id: purchases.id,
          purchaseNumber: purchases.purchaseNumber,
          supplierName: purchases.supplierNameSnapshot,
          balanceDue: purchases.balanceDue,
          dueDate: purchases.dueDate,
        })
        .from(purchases)
        .where(
          and(
            eq(purchases.organizationId, organizationId),
            sql`${purchases.status} IN ('received', 'partially_paid')`,
            sql`${purchases.dueDate} IS NOT NULL AND ${purchases.dueDate} < ${today}`,
            sql`${purchases.balanceDue} > 0`,
          ),
        )
        .limit(20);

      for (const pur of overduePurchases) {
        const dedupeKey = `overdue_payable:${pur.id}`;
        const exists = await tx
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.organizationId, organizationId),
              eq(notifications.dedupeKey, dedupeKey),
              eq(notifications.isRead, false),
            ),
          )
          .limit(1);
        if (exists.length === 0) {
          await tx.insert(notifications).values({
            organizationId,
            eventType: 'overdue_payable',
            dedupeKey,
            title: `Overdue supplier bill: ${pur.purchaseNumber}`,
            message: `${pur.supplierName} balance ${pur.balanceDue} was due ${pur.dueDate}`,
            entityType: 'purchase',
            entityId: pur.id,
          });
          generated += 1;
        }
      }

      const expiringBatches = await tx
        .select({
          id: productBatches.id,
          batchNumber: productBatches.batchNumber,
          expiryDate: productBatches.expiryDate,
          quantityAvailable: productBatches.quantityAvailable,
          productId: productBatches.productId,
          productName: products.name,
        })
        .from(productBatches)
        .innerJoin(products, eq(products.id, productBatches.productId))
        .where(
          and(
            eq(productBatches.organizationId, organizationId),
            sql`${productBatches.quantityAvailable} > 0`,
            sql`${productBatches.expiryDate} IS NOT NULL AND ${productBatches.expiryDate} <= ${cutoffStr}`,
          ),
        )
        .limit(20);

      for (const batch of expiringBatches) {
        const isExpired = Boolean(batch.expiryDate && batch.expiryDate < today);
        const eventType = isExpired ? 'expired_batch' : 'near_expiry';
        const dedupeKey = `${eventType}:${batch.id}`;
        const exists = await tx
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.organizationId, organizationId),
              eq(notifications.dedupeKey, dedupeKey),
              eq(notifications.isRead, false),
            ),
          )
          .limit(1);
        if (exists.length === 0) {
          await tx.insert(notifications).values({
            organizationId,
            eventType,
            dedupeKey,
            title: isExpired
              ? `Expired batch: ${batch.productName}`
              : `Near-expiry batch: ${batch.productName}`,
            message: `Batch ${batch.batchNumber} (${batch.quantityAvailable} units) ${isExpired ? 'expired' : 'expires'} on ${batch.expiryDate}`,
            entityType: 'product_batch',
            entityId: batch.id,
          });
          generated += 1;
        }
      }

      return { generated };
    });
  }
}
