import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  customerPriceLists,
  customers,
  organizations,
  salesOrderItems,
  salesOrders,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, round4, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { SalesService, type SalesLineInput } from '../sales/sales.service.js';

export interface CreateSalesOrderInput {
  customerId?: string | null;
  customerName?: string;
  warehouseId?: string;
  orderDate?: string;
  expectedDeliveryDate?: string;
  discountAmount?: number;
  notes?: string;
  items: SalesLineInput[];
}

export class SalesOrderService {
  private readonly salesService: SalesService;
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.salesService = new SalesService(dbProvider);
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listSalesOrders(
    organizationId: string,
    query: { page: number; limit: number; search?: string; status?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(salesOrders.organizationId, organizationId)];
      if (query.status && query.status !== 'all') {
        conditions.push(eq(salesOrders.status, query.status));
      }
      if (query.search) {
        const p = `%${query.search}%`;
        conditions.push(
          or(
            ilike(salesOrders.orderNumber, p),
            ilike(salesOrders.customerNameSnapshot, p),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(salesOrders)
        .where(whereClause);

      const rows = await tx
        .select({
          id: salesOrders.id,
          orderNumber: salesOrders.orderNumber,
          orderDate: salesOrders.orderDate,
          expectedDeliveryDate: salesOrders.expectedDeliveryDate,
          customerId: salesOrders.customerId,
          customerNameSnapshot: salesOrders.customerNameSnapshot,
          customerPhone: customers.phone,
          warehouseId: salesOrders.warehouseId,
          warehouseName: warehouses.name,
          status: salesOrders.status,
          subtotal: salesOrders.subtotal,
          discountAmount: salesOrders.discountAmount,
          taxAmount: salesOrders.taxAmount,
          grandTotal: salesOrders.grandTotal,
          createdAt: salesOrders.createdAt,
        })
        .from(salesOrders)
        .innerJoin(warehouses, eq(warehouses.id, salesOrders.warehouseId))
        .leftJoin(customers, eq(customers.id, salesOrders.customerId))
        .where(whereClause)
        .orderBy(desc(salesOrders.orderDate), desc(salesOrders.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async getSalesOrderById(organizationId: string, orderId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [order] = await tx
        .select({
          id: salesOrders.id,
          orderNumber: salesOrders.orderNumber,
          orderDate: salesOrders.orderDate,
          expectedDeliveryDate: salesOrders.expectedDeliveryDate,
          customerId: salesOrders.customerId,
          customerNameSnapshot: salesOrders.customerNameSnapshot,
          placeOfSupply: salesOrders.placeOfSupply,
          warehouseId: salesOrders.warehouseId,
          warehouseName: warehouses.name,
          status: salesOrders.status,
          subtotal: salesOrders.subtotal,
          discountAmount: salesOrders.discountAmount,
          taxAmount: salesOrders.taxAmount,
          grandTotal: salesOrders.grandTotal,
          notes: salesOrders.notes,
          quotationId: salesOrders.quotationId,
          createdAt: salesOrders.createdAt,
        })
        .from(salesOrders)
        .innerJoin(warehouses, eq(warehouses.id, salesOrders.warehouseId))
        .where(and(eq(salesOrders.id, orderId), eq(salesOrders.organizationId, organizationId)))
        .limit(1);

      if (!order) throw new NotFoundError('Sales order not found');

      const items = await tx
        .select()
        .from(salesOrderItems)
        .where(eq(salesOrderItems.salesOrderId, orderId));

      return { order, items };
    });
  }

  async createSalesOrder(organizationId: string, userId: string, input: CreateSalesOrderInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (!org) throw new NotFoundError('Organization not found');

      let customerRow: typeof customers.$inferSelect | null = null;
      let activePriceListId: string | null = null;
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

        const [pl] = await tx
          .select({ id: customerPriceLists.id })
          .from(customerPriceLists)
          .where(
            and(
              eq(customerPriceLists.organizationId, organizationId),
              eq(customerPriceLists.customerId, found.id),
              eq(customerPriceLists.isActive, true),
            ),
          )
          .limit(1);
        activePriceListId = pl?.id ?? null;
      }

      const orderDate = input.orderDate || todayIsoDate();
      const orderNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'sales_order',
        financialYear: getFinancialYear(orderDate, org.financialYearStartMonth),
        prefix: 'SO',
      });

      const warehouseId =
        input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));
      await this.inventoryService.assertWarehouseAccess(tx, organizationId, warehouseId, 'sell');
      const gstApplicable = Boolean(org.gstRegistered);
      const placeOfSupply = customerRow?.state || org.state || '';
      const isInterState = Boolean(
        gstApplicable &&
          org.state &&
          placeOfSupply &&
          org.state.trim().toLowerCase() !== placeOfSupply.trim().toLowerCase(),
      );

      const calc = await this.salesService.computeInvoiceTotals(tx, organizationId, input.items, {
        warehouseId,
        gstApplicable,
        taxInclusive: false,
        isInterState,
        extraDiscountAmount: input.discountAmount ?? 0,
        priceListId: activePriceListId,
      });

      const [order] = await tx
        .insert(salesOrders)
        .values({
          organizationId,
          customerId: customerRow?.id ?? null,
          warehouseId,
          orderNumber,
          orderDate,
          expectedDeliveryDate: input.expectedDeliveryDate || null,
          customerNameSnapshot:
            customerRow?.name || input.customerName?.trim() || 'Customer',
          placeOfSupply: placeOfSupply || null,
          status: 'confirmed',
          subtotal: calc.subtotal,
          discountAmount: calc.discountAmount,
          taxAmount: calc.taxAmount,
          grandTotal: calc.grandTotal,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      const items = await tx
        .insert(salesOrderItems)
        .values(
          calc.computedItems.map((i) => ({
            organizationId,
            salesOrderId: order.id,
            productId: i.productId,
            variantId: i.variantId,
            productNameSnapshot: i.productNameSnapshot,
            skuSnapshot: i.skuSnapshot,
            unitNameSnapshot: i.unitNameSnapshot,
            quantity: i.quantity,
            fulfilledQuantity: '0.0000',
            unitPrice: i.unitPrice,
            discountPercent: i.discountPercent,
            taxRate: i.taxRate,
            lineTotal: i.lineTotal,
          })),
        )
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'sales_order.created',
        entityType: 'sales_order',
        entityId: order.id,
        metadata: { orderNumber, grandTotal: calc.grandTotal },
      });

      return { order, items };
    });
  }

  async updateStatus(
    organizationId: string,
    userId: string,
    orderId: string,
    status: 'confirmed' | 'cancelled',
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [order] = await tx
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.id, orderId), eq(salesOrders.organizationId, organizationId)))
        .limit(1);
      if (!order) throw new NotFoundError('Sales order not found');
      if (order.status === 'fulfilled') {
        throw new ConflictError('Fulfilled sales order cannot be modified');
      }

      const [updated] = await tx
        .update(salesOrders)
        .set({ status, updatedAt: new Date() })
        .where(eq(salesOrders.id, orderId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'sales_order.status_updated',
        entityType: 'sales_order',
        entityId: orderId,
        metadata: { status },
      });

      return updated;
    });
  }

  async convertToInvoice(
    organizationId: string,
    userId: string,
    orderId: string,
    input?: {
      finalizeImmediately?: boolean;
      items?: Array<{ orderItemId: string; quantity: number }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.execute(sql`
        SELECT id FROM sales_orders
        WHERE id = ${orderId} AND organization_id = ${organizationId}
        FOR UPDATE
      `);

      const [order] = await tx
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.id, orderId), eq(salesOrders.organizationId, organizationId)))
        .limit(1);
      if (!order) throw new NotFoundError('Sales order not found');
      if (order.status === 'cancelled' || order.status === 'fulfilled') {
        throw new ConflictError(`Sales order in "${order.status}" status cannot be invoiced`);
      }

      const orderItems = await tx
        .select()
        .from(salesOrderItems)
        .where(eq(salesOrderItems.salesOrderId, orderId));

      const itemMap = new Map(orderItems.map((i) => [i.id, i]));
      const fulfillLines =
        input?.items && input.items.length > 0
          ? input.items
          : orderItems
              .map((i) => ({
                orderItemId: i.id,
                quantity: Number(dec(i.quantity).minus(dec(i.fulfilledQuantity))),
              }))
              .filter((x) => x.quantity > 0);

      if (fulfillLines.length === 0) {
        throw new BadRequestError('No remaining unfulfilled quantity on this sales order');
      }

      const invoiceItemsInput: SalesLineInput[] = [];
      for (const reqLine of fulfillLines) {
        const ordItem = itemMap.get(reqLine.orderItemId);
        if (!ordItem) {
          throw new BadRequestError(`Sales order item not found: ${reqLine.orderItemId}`);
        }
        const remaining = dec(ordItem.quantity).minus(dec(ordItem.fulfilledQuantity));
        if (dec(reqLine.quantity).lte(0) || dec(reqLine.quantity).gt(remaining)) {
          throw new BadRequestError(
            `Requested quantity (${reqLine.quantity}) exceeds remaining quantity (${remaining.toFixed(2)}) for ${ordItem.productNameSnapshot}`,
          );
        }

        const nextFulfilled = dec(ordItem.fulfilledQuantity).plus(dec(reqLine.quantity));
        await tx
          .update(salesOrderItems)
          .set({ fulfilledQuantity: round4(nextFulfilled) })
          .where(eq(salesOrderItems.id, ordItem.id));

        invoiceItemsInput.push({
          productId: ordItem.productId,
          variantId: ordItem.variantId,
          quantity: reqLine.quantity,
          unitPrice: Number(ordItem.unitPrice),
          discountPercent: Number(ordItem.discountPercent),
          taxRate: Number(ordItem.taxRate),
        });
      }

      const refreshedItems = await tx
        .select()
        .from(salesOrderItems)
        .where(eq(salesOrderItems.salesOrderId, orderId));

      const allFulfilled = refreshedItems.every((i) =>
        dec(i.fulfilledQuantity).gte(dec(i.quantity)),
      );

      await tx
        .update(salesOrders)
        .set({
          status: allFulfilled ? 'fulfilled' : 'partially_fulfilled',
          updatedAt: new Date(),
        })
        .where(eq(salesOrders.id, orderId));

      const invoiceResult = await this.salesService.createInvoiceInTx(tx, organizationId, userId, {
        customerId: order.customerId,
        walkInCustomerName: order.customerId ? undefined : order.customerNameSnapshot,
        warehouseId: order.warehouseId,
        salesOrderId: order.id,
        placeOfSupply: order.placeOfSupply ?? undefined,
        notes: order.notes ?? `Fulfilled from ${order.orderNumber}`,
        finalizeImmediately: Boolean(input?.finalizeImmediately),
        items: invoiceItemsInput,
      });

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'sales_order.invoiced',
        entityType: 'sales_order',
        entityId: order.id,
        metadata: {
          orderNumber: order.orderNumber,
          invoiceId: invoiceResult.invoice.id,
          invoiceNumber: invoiceResult.invoice.invoiceNumber,
        },
      });

      return invoiceResult;
    });
  }
}

export { round2 };
