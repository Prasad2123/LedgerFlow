import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  approvalRequests,
  organizations,
  purchaseOrderItems,
  purchaseOrders,
  suppliers,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { getFinancialYear, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService, type PurchaseLineInput } from '../purchases/purchase.service.js';

export interface CreatePurchaseOrderInput {
  supplierId: string;
  warehouseId?: string;
  orderDate?: string;
  expectedDate?: string;
  discountAmount?: number;
  notes?: string;
  submitForApproval?: boolean;
  items: PurchaseLineInput[];
}

export class PurchaseOrderService {
  private readonly purchaseService: PurchaseService;
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.purchaseService = new PurchaseService(dbProvider);
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listPurchaseOrders(
    organizationId: string,
    query: { page: number; limit: number; search?: string; status?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(purchaseOrders.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(purchaseOrders.status, query.status));
      }
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(purchaseOrders.poNumber, p),
            ilike(purchaseOrders.supplierNameSnapshot, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseOrders)
        .where(whereClause);

      const rows = await tx
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          orderDate: purchaseOrders.orderDate,
          expectedDate: purchaseOrders.expectedDate,
          supplierId: purchaseOrders.supplierId,
          supplierNameSnapshot: purchaseOrders.supplierNameSnapshot,
          warehouseId: purchaseOrders.warehouseId,
          warehouseName: warehouses.name,
          status: purchaseOrders.status,
          subtotal: purchaseOrders.subtotal,
          discountAmount: purchaseOrders.discountAmount,
          taxAmount: purchaseOrders.taxAmount,
          grandTotal: purchaseOrders.grandTotal,
          createdAt: purchaseOrders.createdAt,
        })
        .from(purchaseOrders)
        .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
        .where(whereClause)
        .orderBy(desc(purchaseOrders.orderDate), desc(purchaseOrders.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getPurchaseOrderById(organizationId: string, poId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [po] = await tx
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          orderDate: purchaseOrders.orderDate,
          expectedDate: purchaseOrders.expectedDate,
          supplierId: purchaseOrders.supplierId,
          supplierNameSnapshot: purchaseOrders.supplierNameSnapshot,
          warehouseId: purchaseOrders.warehouseId,
          warehouseName: warehouses.name,
          status: purchaseOrders.status,
          subtotal: purchaseOrders.subtotal,
          discountAmount: purchaseOrders.discountAmount,
          taxAmount: purchaseOrders.taxAmount,
          grandTotal: purchaseOrders.grandTotal,
          notes: purchaseOrders.notes,
          createdAt: purchaseOrders.createdAt,
        })
        .from(purchaseOrders)
        .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
        .where(and(eq(purchaseOrders.id, poId), eq(purchaseOrders.organizationId, organizationId)))
        .limit(1);

      if (!po) throw new NotFoundError('Purchase order not found');

      const items = await tx
        .select()
        .from(purchaseOrderItems)
        .where(eq(purchaseOrderItems.purchaseOrderId, poId));

      return { purchaseOrder: po, items };
    });
  }

  async createPurchaseOrder(
    organizationId: string,
    userId: string,
    input: CreatePurchaseOrderInput,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [supplier] = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, organizationId)))
        .limit(1);
      if (!supplier) throw new NotFoundError('Supplier not found');

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const orderDate = input.orderDate || todayIsoDate();
      const poNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'purchase_order',
        financialYear: getFinancialYear(orderDate, org?.fyStart ?? 4),
        prefix: 'PO',
      });

      const warehouseId =
        input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));

      const calc = await this.purchaseService.computePurchaseLines(
        tx,
        organizationId,
        warehouseId,
        input.items,
        { headerDiscount: input.discountAmount ?? 0 },
      );

      const initialStatus = input.submitForApproval ? 'pending_approval' : 'ordered';

      const [po] = await tx
        .insert(purchaseOrders)
        .values({
          organizationId,
          supplierId: supplier.id,
          warehouseId,
          poNumber,
          orderDate,
          expectedDate: input.expectedDate || null,
          supplierNameSnapshot: supplier.name,
          status: initialStatus,
          subtotal: calc.subtotal,
          discountAmount: calc.discountAmount,
          taxAmount: calc.taxAmount,
          grandTotal: calc.grandTotal,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      const items = await tx
        .insert(purchaseOrderItems)
        .values(
          calc.computedItems.map((i) => ({
            organizationId,
            purchaseOrderId: po.id,
            productId: i.productId,
            variantId: i.variantId,
            productNameSnapshot: i.productNameSnapshot,
            skuSnapshot: i.skuSnapshot,
            unitNameSnapshot: i.unitNameSnapshot,
            orderedQuantity: i.quantity,
            receivedQuantity: '0.0000',
            unitCost: i.unitCost,
            taxRate: i.taxRate,
            taxAmount: i.taxAmount,
            lineTotal: i.lineTotal,
          })),
        )
        .returning();

      if (input.submitForApproval) {
        await tx.insert(approvalRequests).values({
          organizationId,
          entityType: 'purchase_order',
          entityId: po.id,
          referenceNumber: po.poNumber,
          requestedAction: 'approve_purchase_order',
          requestedBy: userId,
          status: 'pending',
          reason: `Purchase order approval requested (${poNumber}, total: ${calc.grandTotal})`,
          metadata: { poId: po.id, poNumber, grandTotal: calc.grandTotal },
        });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'purchase_order.created',
        entityType: 'purchase_order',
        entityId: po.id,
        metadata: { poNumber, grandTotal: calc.grandTotal, status: initialStatus },
      });

      return { purchaseOrder: po, items };
    });
  }

  async updateStatus(
    organizationId: string,
    userId: string,
    poId: string,
    status: 'approved' | 'ordered' | 'cancelled',
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, poId), eq(purchaseOrders.organizationId, organizationId)))
        .limit(1);
      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.status === 'received' || po.status === 'cancelled') {
        throw new ConflictError(`Purchase order is already ${po.status}`);
      }

      const [updated] = await tx
        .update(purchaseOrders)
        .set({ status, updatedAt: new Date() })
        .where(eq(purchaseOrders.id, poId))
        .returning();

      if (status === 'approved' || status === 'ordered') {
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
              eq(approvalRequests.entityType, 'purchase_order'),
              eq(approvalRequests.entityId, poId),
              eq(approvalRequests.status, 'pending'),
            ),
          );
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'purchase_order.status_updated',
        entityType: 'purchase_order',
        entityId: poId,
        metadata: { status },
      });

      return updated;
    });
  }
}
