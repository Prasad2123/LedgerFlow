import { and, desc, eq, sql } from 'drizzle-orm';
import {
  approvalRequests,
  expenses,
  notifications,
  purchaseOrders,
  stockCounts,
  users,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { StockCountService } from '../stockCounts/stockCount.service.js';

export class ApprovalService {
  private readonly stockCountService: StockCountService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.stockCountService = new StockCountService(dbProvider);
  }

  async listApprovals(
    organizationId: string,
    query: { page: number; limit: number; status?: string; requestType?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(approvalRequests.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(approvalRequests.status, query.status));
      }
      if (query.requestType && query.requestType !== 'all') {
        conditions.push(eq(approvalRequests.entityType, query.requestType));
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(approvalRequests)
        .where(whereClause);

      const rows = await tx
        .select({
          id: approvalRequests.id,
          requestType: approvalRequests.entityType,
          entityType: approvalRequests.entityType,
          entityId: approvalRequests.entityId,
          entityNumber: approvalRequests.referenceNumber,
          requestedAction: approvalRequests.requestedAction,
          requestedBy: approvalRequests.requestedBy,
          requestedByName: users.fullName,
          status: approvalRequests.status,
          reason: approvalRequests.reason,
          payload: approvalRequests.metadata,
          reviewedBy: approvalRequests.approverId,
          reviewNotes: approvalRequests.decisionNotes,
          reviewedAt: approvalRequests.decidedAt,
          createdAt: approvalRequests.submittedAt,
        })
        .from(approvalRequests)
        .innerJoin(users, eq(users.id, approvalRequests.requestedBy))
        .where(whereClause)
        .orderBy(desc(approvalRequests.submittedAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async approveRequest(
    organizationId: string,
    reviewerUserId: string,
    approvalId: string,
    reviewNotes?: string,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM approval_requests
        WHERE id = ${approvalId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);

      const [reqRow] = await tx
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.id, approvalId),
            eq(approvalRequests.organizationId, organizationId),
          ),
        )
        .limit(1);

      if (!reqRow) throw new NotFoundError('Approval request not found');
      if (reqRow.status !== 'pending') {
        throw new ConflictError(`Approval request is already "${reqRow.status}"`);
      }

      if (reqRow.entityType === 'stock_count') {
        await this.stockCountService.applyCountInTx(
          tx,
          organizationId,
          reviewerUserId,
          reqRow.entityId,
        );
      } else if (reqRow.entityType === 'purchase_order') {
        await tx
          .update(purchaseOrders)
          .set({ status: 'approved', updatedAt: new Date() })
          .where(
            and(
              eq(purchaseOrders.id, reqRow.entityId),
              eq(purchaseOrders.organizationId, organizationId),
              eq(purchaseOrders.status, 'pending_approval'),
            ),
          );
      } else if (reqRow.entityType === 'expense') {
        await tx
          .update(expenses)
          .set({ status: 'approved', approvedBy: reviewerUserId, approvedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(expenses.id, reqRow.entityId),
              eq(expenses.organizationId, organizationId),
            ),
          );
      }

      const [updated] = await tx
        .update(approvalRequests)
        .set({
          status: 'approved',
          approverId: reviewerUserId,
          decisionNotes: reviewNotes || null,
          decidedAt: new Date(),
        })
        .where(eq(approvalRequests.id, approvalId))
        .returning();

      await tx.insert(notifications).values({
        organizationId,
        userId: reqRow.requestedBy,
        eventType: 'approval_decision',
        title: `Request approved: ${reqRow.referenceNumber || reqRow.entityType}`,
        message: `Your ${reqRow.entityType.replace('_', ' ')} request was approved.${reviewNotes ? ` Note: ${reviewNotes}` : ''}`,
        entityType: reqRow.entityType,
        entityId: reqRow.entityId,
      });

      await writeAuditLog(tx, {
        organizationId,
        userId: reviewerUserId,
        action: 'approval.approved',
        entityType: 'approval_request',
        entityId: approvalId,
        metadata: { entityType: reqRow.entityType, targetEntityId: reqRow.entityId },
      });

      return updated;
    });
  }

  async rejectRequest(
    organizationId: string,
    reviewerUserId: string,
    approvalId: string,
    reviewNotes?: string,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [reqRow] = await tx
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.id, approvalId),
            eq(approvalRequests.organizationId, organizationId),
          ),
        )
        .limit(1);

      if (!reqRow) throw new NotFoundError('Approval request not found');
      if (reqRow.status !== 'pending') {
        throw new ConflictError(`Approval request is already "${reqRow.status}"`);
      }

      if (reqRow.entityType === 'stock_count') {
        await tx
          .update(stockCounts)
          .set({ status: 'rejected', updatedAt: new Date() })
          .where(eq(stockCounts.id, reqRow.entityId));
      } else if (reqRow.entityType === 'purchase_order') {
        await tx
          .update(purchaseOrders)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(
            and(
              eq(purchaseOrders.id, reqRow.entityId),
              eq(purchaseOrders.status, 'pending_approval'),
            ),
          );
      } else if (reqRow.entityType === 'expense') {
        await tx
          .update(expenses)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(eq(expenses.id, reqRow.entityId));
      }

      const [updated] = await tx
        .update(approvalRequests)
        .set({
          status: 'rejected',
          approverId: reviewerUserId,
          decisionNotes: reviewNotes || 'Rejected',
          decidedAt: new Date(),
        })
        .where(eq(approvalRequests.id, approvalId))
        .returning();

      await tx.insert(notifications).values({
        organizationId,
        userId: reqRow.requestedBy,
        eventType: 'approval_decision',
        title: `Request rejected: ${reqRow.referenceNumber || reqRow.entityType}`,
        message: `Your ${reqRow.entityType.replace('_', ' ')} request was rejected.${reviewNotes ? ` Reason: ${reviewNotes}` : ''}`,
        entityType: reqRow.entityType,
        entityId: reqRow.entityId,
      });

      await writeAuditLog(tx, {
        organizationId,
        userId: reviewerUserId,
        action: 'approval.rejected',
        entityType: 'approval_request',
        entityId: approvalId,
        metadata: { entityType: reqRow.entityType, targetEntityId: reqRow.entityId },
      });

      return updated;
    });
  }
}
