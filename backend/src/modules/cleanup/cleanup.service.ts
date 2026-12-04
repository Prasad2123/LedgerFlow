import { and, eq, isNull, sql } from 'drizzle-orm';
import { customers, products, suppliers } from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';

export type CleanupEntityType = 'products' | 'customers' | 'suppliers';

export class CleanupService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async findDuplicates(organizationId: string, type: CleanupEntityType) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (type === 'products') {
        const rows = await tx
          .select({
            id: products.id,
            name: products.name,
            sku: products.sku,
            sellingPrice: products.sellingPrice,
            status: products.status,
          })
          .from(products)
          .where(and(eq(products.organizationId, organizationId), isNull(products.deletedAt)))
          .limit(500);

        const groups = new Map<string, typeof rows>();
        for (const r of rows) {
          const key = r.name.trim().toLowerCase().replace(/\s+/g, ' ');
          const list = groups.get(key) ?? [];
          list.push(r);
          groups.set(key, list);
        }
        return {
          records: rows,
          suggestedGroups: Array.from(groups.values()).filter((g) => g.length > 1),
        };
      }

      if (type === 'customers') {
        const rows = await tx
          .select({
            id: customers.id,
            name: customers.name,
            phone: customers.phone,
            gstin: customers.gstin,
            status: customers.status,
          })
          .from(customers)
          .where(and(eq(customers.organizationId, organizationId), isNull(customers.deletedAt)))
          .limit(500);

        const groups = new Map<string, typeof rows>();
        for (const r of rows) {
          const key = r.gstin?.trim()
            ? r.gstin.trim().toUpperCase()
            : r.name.trim().toLowerCase().replace(/\s+/g, ' ');
          const list = groups.get(key) ?? [];
          list.push(r);
          groups.set(key, list);
        }
        return {
          records: rows,
          suggestedGroups: Array.from(groups.values()).filter((g) => g.length > 1),
        };
      }

      const rows = await tx
        .select({
          id: suppliers.id,
          name: suppliers.name,
          phone: suppliers.phone,
          gstin: suppliers.gstin,
          status: suppliers.status,
        })
        .from(suppliers)
        .where(and(eq(suppliers.organizationId, organizationId), isNull(suppliers.deletedAt)))
        .limit(500);

      const groups = new Map<string, typeof rows>();
      for (const r of rows) {
        const key = r.gstin?.trim()
          ? r.gstin.trim().toUpperCase()
          : r.name.trim().toLowerCase().replace(/\s+/g, ' ');
        const list = groups.get(key) ?? [];
        list.push(r);
        groups.set(key, list);
      }
      return {
        records: rows,
        suggestedGroups: Array.from(groups.values()).filter((g) => g.length > 1),
      };
    });
  }

  async mergeRecords(
    organizationId: string,
    userId: string,
    type: CleanupEntityType,
    sourceId: string,
    targetId: string,
  ) {
    if (sourceId === targetId) {
      throw new BadRequestError('Duplicate source and target records must be different');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (type === 'products') {
        const [src] = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, sourceId), eq(products.organizationId, organizationId), isNull(products.deletedAt)))
          .limit(1);
        const [tgt] = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, targetId), eq(products.organizationId, organizationId), isNull(products.deletedAt)))
          .limit(1);
        if (!src || !tgt) throw new NotFoundError('Both source and target products must exist');

        // Merge warehouse stock balances cleanly before reassigning historical records
        await tx.execute(sql`
          INSERT INTO stock_balances (organization_id, product_id, warehouse_id, quantity, avg_cost, in_transit_quantity)
          SELECT organization_id, ${targetId}::uuid, warehouse_id, quantity, avg_cost, in_transit_quantity
          FROM stock_balances
          WHERE organization_id = ${organizationId} AND product_id = ${sourceId} AND variant_id IS NULL
          ON CONFLICT (organization_id, product_id, warehouse_id) WHERE variant_id IS NULL
          DO UPDATE SET
            quantity = stock_balances.quantity + EXCLUDED.quantity,
            in_transit_quantity = stock_balances.in_transit_quantity + EXCLUDED.in_transit_quantity,
            updated_at = NOW()
        `);
        await tx.execute(sql`DELETE FROM stock_balances WHERE organization_id = ${organizationId} AND product_id = ${sourceId}`);

        const productRefTables = [
          'sales_invoice_items',
          'purchase_items',
          'stock_movements',
          'quotation_items',
          'sales_order_items',
          'sales_return_items',
          'purchase_order_items',
          'goods_receipt_items',
          'purchase_return_items',
          'stock_transfer_items',
          'stock_count_items',
          'product_variants',
          'product_batches',
          'customer_price_list_items',
        ];
        for (const tbl of productRefTables) {
          await tx.execute(
            sql`UPDATE ${sql.raw(tbl)} SET product_id = ${targetId}::uuid WHERE organization_id = ${organizationId} AND product_id = ${sourceId}`,
          );
        }

        await tx
          .update(products)
          .set({ status: 'archived', deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(products.id, sourceId), eq(products.organizationId, organizationId)));
      } else if (type === 'customers') {
        const [src] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.id, sourceId), eq(customers.organizationId, organizationId), isNull(customers.deletedAt)))
          .limit(1);
        const [tgt] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.id, targetId), eq(customers.organizationId, organizationId), isNull(customers.deletedAt)))
          .limit(1);
        if (!src || !tgt) throw new NotFoundError('Both source and target customers must exist');

        const customerRefTables = [
          'sales_invoices',
          'quotations',
          'sales_orders',
          'sales_returns',
          'credit_notes',
          'payments',
          'customer_price_lists',
          'recurring_schedules',
          'tds_entries',
          'job_work_orders',
          'journal_voucher_lines',
        ];
        for (const tbl of customerRefTables) {
          await tx.execute(
            sql`UPDATE ${sql.raw(tbl)} SET customer_id = ${targetId}::uuid WHERE organization_id = ${organizationId} AND customer_id = ${sourceId}`,
          );
        }

        await tx
          .update(customers)
          .set({ status: 'archived', deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(customers.id, sourceId), eq(customers.organizationId, organizationId)));
      } else {
        const [src] = await tx
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, sourceId), eq(suppliers.organizationId, organizationId), isNull(suppliers.deletedAt)))
          .limit(1);
        const [tgt] = await tx
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, targetId), eq(suppliers.organizationId, organizationId), isNull(suppliers.deletedAt)))
          .limit(1);
        if (!src || !tgt) throw new NotFoundError('Both source and target suppliers must exist');

        const supplierRefTables = [
          'purchases',
          'purchase_orders',
          'goods_receipts',
          'purchase_returns',
          'debit_notes',
          'payments',
          'tds_entries',
          'job_work_orders',
          'journal_voucher_lines',
        ];
        for (const tbl of supplierRefTables) {
          await tx.execute(
            sql`UPDATE ${sql.raw(tbl)} SET supplier_id = ${targetId}::uuid WHERE organization_id = ${organizationId} AND supplier_id = ${sourceId}`,
          );
        }

        await tx
          .update(suppliers)
          .set({ status: 'archived', deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(suppliers.id, sourceId), eq(suppliers.organizationId, organizationId)));
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: `cleanup.merged_${type}`,
        entityType: type,
        entityId: targetId,
        metadata: { sourceId, targetId },
      });

      return { merged: true, type, sourceId, targetId };
    });
  }
}
