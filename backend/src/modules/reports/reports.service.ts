import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  customers,
  expenseCategories,
  expenses,
  payments,
  productBatches,
  productCategories,
  products,
  purchaseReturns,
  purchases,
  salesInvoiceItems,
  salesInvoices,
  salesReturns,
  stockBalances,
  stockMovements,
  suppliers,
  units,
  users,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export interface ReportFilter {
  page: number;
  limit: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
  warehouseId?: string;
  days?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  exportAll?: boolean;
}

export function toCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const escape = (val: string | number | boolean | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}

export class ReportsService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async salesReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(salesInvoices.organizationId, organizationId),
        isNull(salesInvoices.deletedAt),
        sql`${salesInvoices.docType} IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')`,
        sql`${salesInvoices.status} IN ('finalized', 'partially_paid', 'paid')`,
      ];
      if (f.fromDate) conditions.push(sql`${salesInvoices.invoiceDate} >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${salesInvoices.invoiceDate} <= ${f.toDate}`);
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(
          or(
            ilike(salesInvoices.invoiceNumber, pattern),
            ilike(salesInvoices.customerNameSnapshot, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [totals] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          grossRevenue: sql<string>`COALESCE(SUM(${salesInvoices.grandTotal}), 0)::numeric(14,2)`,
          netRevenueExclTax: sql<string>`COALESCE(SUM(${salesInvoices.taxableAmount}), 0)::numeric(14,2)`,
          taxCollected: sql<string>`COALESCE(SUM(${salesInvoices.taxAmount}), 0)::numeric(14,2)`,
          costOfGoodsSold: sql<string>`COALESCE(SUM(${salesInvoices.costTotal}), 0)::numeric(14,2)`,
          cashReceived: sql<string>`COALESCE(SUM(${salesInvoices.paidAmount}), 0)::numeric(14,2)`,
          outstanding: sql<string>`COALESCE(SUM(${salesInvoices.balanceDue}), 0)::numeric(14,2)`,
        })
        .from(salesInvoices)
        .where(whereClause);

      const orderDir = f.sortOrder === 'asc' ? asc : desc;
      const orderCol =
        f.sortBy === 'grandTotal'
          ? orderDir(salesInvoices.grandTotal)
          : orderDir(salesInvoices.invoiceDate);

      const q = tx
        .select()
        .from(salesInvoices)
        .where(whereClause)
        .orderBy(orderCol, desc(salesInvoices.createdAt));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      const enriched = rows.map((r) => {
        const netRev = dec(r.taxableAmount);
        const cogs = dec(r.costTotal);
        return {
          ...r,
          estimatedGrossProfit: round2(netRev.minus(cogs)),
        };
      });

      const estimatedGrossProfit = round2(
        dec(totals.netRevenueExclTax).minus(dec(totals.costOfGoodsSold)),
      );

      return {
        ...buildPaginatedResult(enriched, totals.count, f.page, f.limit),
        summary: {
          ...totals,
          estimatedGrossProfit,
          valuationNote:
            'Gross profit uses weighted average / product cost snapshots recorded at invoice finalization.',
        },
      };
    });
  }

  async productSalesReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(salesInvoices.organizationId, organizationId),
        isNull(salesInvoices.deletedAt),
        sql`${salesInvoices.docType} IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')`,
        sql`${salesInvoices.status} IN ('finalized', 'partially_paid', 'paid')`,
      ];
      if (f.fromDate) conditions.push(sql`${salesInvoices.invoiceDate} >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${salesInvoices.invoiceDate} <= ${f.toDate}`);
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(
          or(
            ilike(salesInvoiceItems.productNameSnapshot, pattern),
            ilike(salesInvoiceItems.skuSnapshot, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const rows = await tx
        .select({
          productId: salesInvoiceItems.productId,
          productName: sql<string>`MAX(${salesInvoiceItems.productNameSnapshot})`,
          sku: sql<string>`MAX(${salesInvoiceItems.skuSnapshot})`,
          quantitySold: sql<string>`COALESCE(SUM(${salesInvoiceItems.quantity}), 0)::numeric(14,2)`,
          taxableAmount: sql<string>`COALESCE(SUM(${salesInvoiceItems.taxableAmount}), 0)::numeric(14,2)`,
          taxAmount: sql<string>`COALESCE(SUM(${salesInvoiceItems.taxAmount}), 0)::numeric(14,2)`,
          revenue: sql<string>`COALESCE(SUM(${salesInvoiceItems.lineTotal}), 0)::numeric(14,2)`,
          cogs: sql<string>`COALESCE(SUM(${salesInvoiceItems.quantity} * ${salesInvoiceItems.costPriceSnapshot}), 0)::numeric(14,2)`,
        })
        .from(salesInvoiceItems)
        .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceItems.invoiceId))
        .where(whereClause)
        .groupBy(salesInvoiceItems.productId)
        .orderBy(desc(sql`SUM(${salesInvoiceItems.lineTotal})`));

      const enriched = rows.map((r) => ({
        ...r,
        grossProfit: round2(dec(r.taxableAmount).minus(dec(r.cogs))),
      }));

      const paged = f.exportAll
        ? enriched
        : enriched.slice((f.page - 1) * f.limit, f.page * f.limit);

      return buildPaginatedResult(paged, enriched.length, f.page, f.limit);
    });
  }

  async customerSalesReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(salesInvoices.organizationId, organizationId),
        isNull(salesInvoices.deletedAt),
        sql`${salesInvoices.docType} IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')`,
        sql`${salesInvoices.status} IN ('finalized', 'partially_paid', 'paid')`,
      ];
      if (f.fromDate) conditions.push(sql`${salesInvoices.invoiceDate} >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${salesInvoices.invoiceDate} <= ${f.toDate}`);
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(ilike(salesInvoices.customerNameSnapshot, pattern));
      }

      const rows = await tx
        .select({
          customerKey: sql<string>`COALESCE(${salesInvoices.customerId}::text, 'walk_in')`,
          customerName: sql<string>`MAX(${salesInvoices.customerNameSnapshot})`,
          invoiceCount: sql<number>`COUNT(*)::int`,
          taxableAmount: sql<string>`COALESCE(SUM(${salesInvoices.taxableAmount}), 0)::numeric(14,2)`,
          taxAmount: sql<string>`COALESCE(SUM(${salesInvoices.taxAmount}), 0)::numeric(14,2)`,
          totalInvoiced: sql<string>`COALESCE(SUM(${salesInvoices.grandTotal}), 0)::numeric(14,2)`,
          totalPaid: sql<string>`COALESCE(SUM(${salesInvoices.paidAmount}), 0)::numeric(14,2)`,
          balanceDue: sql<string>`COALESCE(SUM(${salesInvoices.balanceDue}), 0)::numeric(14,2)`,
        })
        .from(salesInvoices)
        .where(and(...conditions))
        .groupBy(sql`COALESCE(${salesInvoices.customerId}::text, 'walk_in')`)
        .orderBy(desc(sql`SUM(${salesInvoices.grandTotal})`));

      const paged = f.exportAll
        ? rows
        : rows.slice((f.page - 1) * f.limit, f.page * f.limit);

      return buildPaginatedResult(paged, rows.length, f.page, f.limit);
    });
  }

  async purchaseReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [
        eq(purchases.organizationId, organizationId),
        sql`${purchases.status} IN ('received', 'partially_paid', 'paid')`,
      ];
      if (f.fromDate) conditions.push(sql`${purchases.purchaseDate} >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${purchases.purchaseDate} <= ${f.toDate}`);
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(
          or(
            ilike(purchases.purchaseNumber, pattern),
            ilike(purchases.supplierNameSnapshot, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [totals] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          totalPurchases: sql<string>`COALESCE(SUM(${purchases.grandTotal}), 0)::numeric(14,2)`,
          totalTax: sql<string>`COALESCE(SUM(${purchases.taxAmount}), 0)::numeric(14,2)`,
          totalPaid: sql<string>`COALESCE(SUM(${purchases.paidAmount}), 0)::numeric(14,2)`,
          totalPayable: sql<string>`COALESCE(SUM(${purchases.balanceDue}), 0)::numeric(14,2)`,
        })
        .from(purchases)
        .where(whereClause);

      const q = tx
        .select()
        .from(purchases)
        .where(whereClause)
        .orderBy(
          f.sortOrder === 'asc' ? asc(purchases.purchaseDate) : desc(purchases.purchaseDate),
        );

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      return {
        ...buildPaginatedResult(rows, totals.count, f.page, f.limit),
        summary: totals,
      };
    });
  }

  async stockReport(organizationId: string, f: ReportFilter, lowStockOnly = false) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const stockAgg = tx
        .select({
          productId: stockBalances.productId,
          totalQty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('rep_qty'),
          weightedVal: sql<string>`COALESCE(SUM(GREATEST(${stockBalances.quantity}, 0) * CASE WHEN ${stockBalances.avgCost} > 0 THEN ${stockBalances.avgCost} ELSE 0 END), 0)`.as('rep_weighted_val'),
          avgCost: sql<string>`CASE WHEN COALESCE(SUM(${stockBalances.quantity}), 0) > 0 THEN SUM(${stockBalances.quantity} * ${stockBalances.avgCost}) / SUM(${stockBalances.quantity}) ELSE COALESCE(MAX(${stockBalances.avgCost}), 0) END`.as('rep_avg_cost'),
        })
        .from(stockBalances)
        .where(
          f.warehouseId
            ? and(
                eq(stockBalances.organizationId, organizationId),
                eq(stockBalances.warehouseId, f.warehouseId),
              )
            : eq(stockBalances.organizationId, organizationId),
        )
        .groupBy(stockBalances.productId)
        .as('stock_rep_agg');

      const conditions = [
        eq(products.organizationId, organizationId),
        isNull(products.deletedAt),
        eq(products.status, 'active'),
      ];
      if (lowStockOnly) {
        conditions.push(sql`COALESCE(${stockAgg.totalQty}, 0) <= ${products.minStockLevel}`);
      }
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(or(ilike(products.name, pattern), ilike(products.sku, pattern))!);
      }

      const whereClause = and(...conditions);

      const [totals] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          totalStockValue: sql<string>`COALESCE(SUM(CASE WHEN COALESCE(${stockAgg.weightedVal}, 0) > 0 THEN ${stockAgg.weightedVal} ELSE GREATEST(COALESCE(${stockAgg.totalQty}, 0), 0) * ${products.purchasePrice} END), 0)::numeric(14,2)`,
          totalRetailValue: sql<string>`COALESCE(SUM(GREATEST(COALESCE(${stockAgg.totalQty}, 0), 0) * COALESCE(${products.sellingPrice}, 0)), 0)::numeric(14,2)`,
        })
        .from(products)
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause);

      const q = tx
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          hsnSac: products.hsnSac,
          categoryName: productCategories.name,
          unitShortName: units.shortName,
          purchasePrice: products.purchasePrice,
          avgCost: sql<string>`CASE WHEN COALESCE(${stockAgg.avgCost}, 0) > 0 THEN ROUND(${stockAgg.avgCost}::numeric, 4) ELSE ${products.purchasePrice} END`,
          sellingPrice: products.sellingPrice,
          taxRate: products.taxRate,
          minStockLevel: products.minStockLevel,
          currentStock: sql<string>`COALESCE(${stockAgg.totalQty}, 0)`,
          stockValue: sql<string>`ROUND((CASE WHEN COALESCE(${stockAgg.weightedVal}, 0) > 0 THEN ${stockAgg.weightedVal} ELSE COALESCE(${stockAgg.totalQty}, 0) * ${products.purchasePrice} END)::numeric, 2)`,
          isLowStock: sql<boolean>`COALESCE(${stockAgg.totalQty}, 0) <= ${products.minStockLevel}`,
        })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause)
        .orderBy(f.sortOrder === 'desc' ? desc(products.name) : asc(products.name));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      return {
        ...buildPaginatedResult(rows, totals.count, f.page, f.limit),
        summary: totals,
      };
    });
  }

  async warehouseStockReport(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const rows = await tx.execute(sql`
        SELECT w.id AS warehouse_id,
               w.name AS warehouse_name,
               w.code AS warehouse_code,
               COUNT(DISTINCT CASE WHEN sb.quantity > 0 THEN sb.product_id END)::int AS sku_count,
               COALESCE(SUM(sb.quantity), 0)::numeric(14,2) AS total_units,
               COALESCE(SUM(sb.in_transit_quantity), 0)::numeric(14,2) AS in_transit_units,
               COALESCE(SUM(GREATEST(sb.quantity, 0) * CASE WHEN sb.avg_cost > 0 THEN sb.avg_cost ELSE p.purchase_price END), 0)::numeric(14,2) AS cost_valuation,
               COALESCE(SUM(GREATEST(sb.quantity, 0) * COALESCE(p.selling_price, 0)), 0)::numeric(14,2) AS retail_valuation
        FROM warehouses w
        LEFT JOIN stock_balances sb ON sb.warehouse_id = w.id AND sb.organization_id = w.organization_id
        LEFT JOIN products p ON p.id = sb.product_id
        WHERE w.organization_id = ${organizationId} AND w.is_active = true
        GROUP BY w.id, w.name, w.code
        ORDER BY w.name ASC
      `);
      return rows.rows;
    });
  }

  async deadAndSlowMovingReport(organizationId: string, days = 60) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      const cutoffDate = cutoff.toISOString().slice(0, 10);

      const rows = await tx.execute(sql`
        WITH sb_agg AS (
          SELECT product_id,
                 COALESCE(SUM(quantity), 0) AS qty,
                 COALESCE(SUM(GREATEST(quantity, 0) * CASE WHEN avg_cost > 0 THEN avg_cost ELSE 0 END), 0) AS val
          FROM stock_balances
          WHERE organization_id = ${organizationId}
          GROUP BY product_id
        ),
        sold_agg AS (
          SELECT sii.product_id,
                 COALESCE(SUM(sii.quantity), 0) AS sold_qty,
                 MAX(si.invoice_date) AS last_sold_date
          FROM sales_invoice_items sii
          INNER JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.organization_id = ${organizationId}
            AND si.status IN ('finalized', 'partially_paid', 'paid')
            AND si.invoice_date >= ${cutoffDate}
          GROUP BY sii.product_id
        )
        SELECT p.id, p.name, p.sku,
               COALESCE(sb_agg.qty, 0)::numeric(14,2) AS current_stock,
               ROUND((CASE WHEN COALESCE(sb_agg.val, 0) > 0 THEN sb_agg.val ELSE COALESCE(sb_agg.qty, 0) * p.purchase_price END)::numeric, 2) AS stock_value,
               COALESCE(sold_agg.sold_qty, 0)::numeric(14,2) AS sold_last_n_days,
               sold_agg.last_sold_date
        FROM products p
        LEFT JOIN sb_agg ON sb_agg.product_id = p.id
        LEFT JOIN sold_agg ON sold_agg.product_id = p.id
        WHERE p.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
          AND p.status = 'active'
          AND COALESCE(sb_agg.qty, 0) > 0
        ORDER BY COALESCE(sold_agg.sold_qty, 0) ASC, stock_value DESC
      `);

      const all = rows.rows as Array<{ sold_last_n_days: string; [k: string]: unknown }>;
      const deadStock = all.filter((r) => Number(r.sold_last_n_days) === 0);
      const slowMoving = all.slice(0, 25);

      return {
        windowDays: days,
        cutoffDate,
        deadStock,
        slowMoving,
      };
    });
  }

  async nearExpiryReport(organizationId: string, days = 45) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() + days);
      const cutoffStr = cutoff.toISOString().slice(0, 10);

      const rows = await tx
        .select({
          batchId: productBatches.id,
          batchNumber: productBatches.batchNumber,
          expiryDate: productBatches.expiryDate,
          quantityAvailable: productBatches.quantityAvailable,
          costPrice: productBatches.costPrice,
          stockValue: sql<string>`ROUND((${productBatches.quantityAvailable} * ${productBatches.costPrice})::numeric, 2)`,
          productId: products.id,
          productName: products.name,
          sku: products.sku,
          warehouseName: warehouses.name,
          isExpired: sql<boolean>`${productBatches.expiryDate} < ${today}`,
        })
        .from(productBatches)
        .innerJoin(products, eq(products.id, productBatches.productId))
        .innerJoin(warehouses, eq(warehouses.id, productBatches.warehouseId))
        .where(
          and(
            eq(productBatches.organizationId, organizationId),
            sql`${productBatches.quantityAvailable} > 0`,
            sql`${productBatches.expiryDate} IS NOT NULL AND ${productBatches.expiryDate} <= ${cutoffStr}`,
          ),
        )
        .orderBy(asc(productBatches.expiryDate));

      return rows;
    });
  }

  async taxSummaryReport(
    organizationId: string,
    query: { fromDate?: string; toDate?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const fromDate = query.fromDate || `${today.slice(0, 7)}-01`;
      const toDate = query.toDate || today;

      const salesSummaryRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS taxable_sales,
          COALESCE(SUM(cgst_amount), 0)::numeric(14,2) AS cgst_output,
          COALESCE(SUM(sgst_amount), 0)::numeric(14,2) AS sgst_output,
          COALESCE(SUM(igst_amount), 0)::numeric(14,2) AS igst_output,
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS total_output_tax,
          COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total_invoiced
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
      `);

      const exemptRes = await tx.execute(sql`
        SELECT COALESCE(SUM(sii.taxable_amount), 0)::numeric(14,2) AS exempt_sales
        FROM sales_invoice_items sii
        INNER JOIN sales_invoices si ON si.id = sii.invoice_id
        WHERE sii.organization_id = ${organizationId}
          AND si.deleted_at IS NULL
          AND si.doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND si.status IN ('finalized', 'partially_paid', 'paid')
          AND si.invoice_date >= ${fromDate}
          AND si.invoice_date <= ${toDate}
          AND (sii.is_tax_exempt = true OR sii.tax_rate = 0)
      `);

      const creditNoteTaxRes = await tx.execute(sql`
        SELECT COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS reversed_output_tax,
               COALESCE(SUM(total_amount), 0)::numeric(14,2) AS total_sales_returns
        FROM sales_returns
        WHERE organization_id = ${organizationId}
          AND status = 'completed'
          AND return_date >= ${fromDate}
          AND return_date <= ${toDate}
      `);

      const purchaseTaxRes = await tx.execute(sql`
        SELECT COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS total_input_tax,
               COALESCE(SUM(subtotal - discount_amount), 0)::numeric(14,2) AS taxable_purchases
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date >= ${fromDate}
          AND purchase_date <= ${toDate}
      `);

      const debitNoteTaxRes = await tx.execute(sql`
        SELECT COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS reversed_input_tax
        FROM purchase_returns
        WHERE organization_id = ${organizationId}
          AND status = 'completed'
          AND return_date >= ${fromDate}
          AND return_date <= ${toDate}
      `);

      const slabRes = await tx.execute(sql`
        SELECT sii.tax_rate::numeric(7,2) AS tax_rate,
               sii.is_tax_exempt,
               COALESCE(SUM(sii.taxable_amount), 0)::numeric(14,2) AS taxable_amount,
               COALESCE(SUM(sii.cgst_amount), 0)::numeric(14,2) AS cgst_amount,
               COALESCE(SUM(sii.sgst_amount), 0)::numeric(14,2) AS sgst_amount,
               COALESCE(SUM(sii.igst_amount), 0)::numeric(14,2) AS igst_amount,
               COALESCE(SUM(sii.tax_amount), 0)::numeric(14,2) AS total_tax
        FROM sales_invoice_items sii
        INNER JOIN sales_invoices si ON si.id = sii.invoice_id
        WHERE sii.organization_id = ${organizationId}
          AND si.deleted_at IS NULL
          AND si.doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND si.status IN ('finalized', 'partially_paid', 'paid')
          AND si.invoice_date >= ${fromDate}
          AND si.invoice_date <= ${toDate}
        GROUP BY sii.tax_rate, sii.is_tax_exempt
        ORDER BY sii.tax_rate ASC
      `);

      const s = salesSummaryRes.rows[0] as Record<string, string>;
      const cn = creditNoteTaxRes.rows[0] as Record<string, string>;
      const pu = purchaseTaxRes.rows[0] as Record<string, string>;
      const dn = debitNoteTaxRes.rows[0] as Record<string, string>;
      const ex = exemptRes.rows[0] as Record<string, string>;

      const netOutputTax = dec(s.total_output_tax).minus(dec(cn.reversed_output_tax));
      const netInputTax = dec(pu.total_input_tax).minus(dec(dn.reversed_input_tax));
      const netGstPayable = netOutputTax.minus(netInputTax);

      return {
        dateRange: { fromDate, toDate },
        summary: {
          taxableSales: s.taxable_sales,
          exemptSales: ex.exempt_sales,
          cgstOutput: s.cgst_output,
          sgstOutput: s.sgst_output,
          igstOutput: s.igst_output,
          grossOutputTax: s.total_output_tax,
          creditNoteTaxReversed: cn.reversed_output_tax,
          netOutputTax: round2(netOutputTax),
          taxablePurchases: pu.taxable_purchases,
          grossInputTax: pu.total_input_tax,
          debitNoteTaxReversed: dn.reversed_input_tax,
          netInputTax: round2(netInputTax),
          estimatedNetGstLiability: round2(netGstPayable),
        },
        byRate: slabRes.rows,
      };
    });
  }

  async profitLossReport(
    organizationId: string,
    query: { fromDate?: string; toDate?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const fromDate = query.fromDate || `${today.slice(0, 7)}-01`;
      const toDate = query.toDate || today;

      const salesRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(grand_total), 0)::numeric(14,2) AS gross_sales_incl_tax,
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS net_sales_excl_tax,
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS output_tax,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs,
          COALESCE(SUM(paid_amount), 0)::numeric(14,2) AS invoice_collections
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
      `);

      const returnsRes = await tx.execute(sql`
        SELECT COALESCE(SUM(subtotal), 0)::numeric(14,2) AS returns_excl_tax
        FROM sales_returns
        WHERE organization_id = ${organizationId}
          AND status = 'completed'
          AND return_date >= ${fromDate}
          AND return_date <= ${toDate}
      `);

      const expRes = await tx.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses_total,
               COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0)::numeric(14,2) AS expenses_paid
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND status != 'cancelled'
          AND expense_date >= ${fromDate}
          AND expense_date <= ${toDate}
      `);

      const expCatRes = await tx
        .select({
          categoryName: expenseCategories.name,
          total: sql<string>`COALESCE(SUM(${expenses.amount}), 0)::numeric(14,2)`,
        })
        .from(expenses)
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
        .where(
          and(
            eq(expenses.organizationId, organizationId),
            sql`${expenses.status} != 'cancelled'`,
            sql`${expenses.expenseDate} >= ${fromDate}`,
            sql`${expenses.expenseDate} <= ${toDate}`,
          ),
        )
        .groupBy(expenseCategories.name)
        .orderBy(desc(sql`SUM(${expenses.amount})`));

      const cashRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN direction = 'incoming' THEN amount ELSE 0 END), 0)::numeric(14,2) AS cash_received,
          COALESCE(SUM(CASE WHEN direction = 'outgoing' THEN amount ELSE 0 END), 0)::numeric(14,2) AS cash_paid_suppliers
        FROM payments
        WHERE organization_id = ${organizationId}
          AND payment_date >= ${fromDate}
          AND payment_date <= ${toDate}
      `);

      const s = salesRes.rows[0] as Record<string, string>;
      const r = returnsRes.rows[0] as Record<string, string>;
      const e = expRes.rows[0] as Record<string, string>;
      const c = cashRes.rows[0] as Record<string, string>;

      const netRevenueAfterReturns = dec(s.net_sales_excl_tax).minus(dec(r.returns_excl_tax));
      const grossProfit = netRevenueAfterReturns.minus(dec(s.cogs));
      const estimatedNetOperatingResult = grossProfit.minus(dec(e.expenses_total));

      return {
        dateRange: { fromDate, toDate },
        summary: {
          grossSalesInclTax: s.gross_sales_incl_tax,
          netSalesExclTax: s.net_sales_excl_tax,
          salesReturnsExclTax: r.returns_excl_tax,
          netRevenueAfterReturns: round2(netRevenueAfterReturns),
          costOfGoodsSold: s.cogs,
          grossProfit: round2(grossProfit),
          operatingExpenses: e.expenses_total,
          estimatedNetOperatingResult: round2(estimatedNetOperatingResult),
          cashReceived: c.cash_received,
          cashPaidSuppliers: c.cash_paid_suppliers,
          expensesPaid: e.expenses_paid,
          outputTaxCollected: s.output_tax,
          disclaimer:
            'Estimated operating result = Net revenue (excl. tax & returns) minus COGS (weighted avg cost snapshot) minus recorded operating expenses.',
        },
        expenseBreakdown: expCatRes,
      };
    });
  }

  async customerOutstandingReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(customers.organizationId, organizationId), isNull(customers.deletedAt)];
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(or(ilike(customers.name, pattern), ilike(customers.phone, pattern))!);
      }
      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(customers)
        .where(whereClause);

      const q = tx
        .select({
          id: customers.id,
          name: customers.name,
          phone: customers.phone,
          email: customers.email,
          creditLimit: customers.creditLimit,
          openingBalance: customers.openingBalance,
          invoicedTotal: sql<string>`COALESCE((SELECT SUM(si.grand_total) FROM sales_invoices si WHERE si.customer_id = ${customers.id} AND si.organization_id = ${organizationId} AND si.status IN ('finalized','partially_paid','paid')), 0)::numeric(14,2)`,
          paidTotal: sql<string>`COALESCE((SELECT SUM(si.paid_amount) FROM sales_invoices si WHERE si.customer_id = ${customers.id} AND si.organization_id = ${organizationId} AND si.status IN ('finalized','partially_paid','paid')), 0)::numeric(14,2)`,
          invoiceDue: sql<string>`COALESCE((SELECT SUM(si.balance_due) FROM sales_invoices si WHERE si.customer_id = ${customers.id} AND si.organization_id = ${organizationId} AND si.status IN ('finalized','partially_paid')), 0)::numeric(14,2)`,
        })
        .from(customers)
        .where(whereClause)
        .orderBy(asc(customers.name));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      const enriched = rows.map((r) => ({
        ...r,
        totalOutstanding: round2(dec(r.openingBalance).plus(dec(r.invoiceDue))),
      }));

      return buildPaginatedResult(enriched, count, f.page, f.limit);
    });
  }

  async supplierOutstandingReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(suppliers.organizationId, organizationId), isNull(suppliers.deletedAt)];
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(or(ilike(suppliers.name, pattern), ilike(suppliers.phone, pattern))!);
      }
      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(suppliers)
        .where(whereClause);

      const q = tx
        .select({
          id: suppliers.id,
          name: suppliers.name,
          phone: suppliers.phone,
          email: suppliers.email,
          openingBalance: suppliers.openingBalance,
          purchasedTotal: sql<string>`COALESCE((SELECT SUM(p.grand_total) FROM purchases p WHERE p.supplier_id = ${suppliers.id} AND p.organization_id = ${organizationId} AND p.status IN ('received','partially_paid','paid')), 0)::numeric(14,2)`,
          paidTotal: sql<string>`COALESCE((SELECT SUM(p.paid_amount) FROM purchases p WHERE p.supplier_id = ${suppliers.id} AND p.organization_id = ${organizationId} AND p.status IN ('received','partially_paid','paid')), 0)::numeric(14,2)`,
          purchaseDue: sql<string>`COALESCE((SELECT SUM(p.balance_due) FROM purchases p WHERE p.supplier_id = ${suppliers.id} AND p.organization_id = ${organizationId} AND p.status IN ('received','partially_paid')), 0)::numeric(14,2)`,
        })
        .from(suppliers)
        .where(whereClause)
        .orderBy(asc(suppliers.name));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      const enriched = rows.map((r) => ({
        ...r,
        totalOutstanding: round2(dec(r.openingBalance).plus(dec(r.purchaseDue))),
      }));

      return buildPaginatedResult(enriched, count, f.page, f.limit);
    });
  }

  async paymentReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(payments.organizationId, organizationId)];
      if (f.fromDate) conditions.push(sql`${payments.paymentDate} >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${payments.paymentDate} <= ${f.toDate}`);
      if (f.search) {
        const pattern = `%${f.search}%`;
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

      const [totals] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          incomingTotal: sql<string>`COALESCE(SUM(CASE WHEN ${payments.direction} = 'incoming' THEN ${payments.amount} ELSE 0 END), 0)::numeric(14,2)`,
          outgoingTotal: sql<string>`COALESCE(SUM(CASE WHEN ${payments.direction} = 'outgoing' THEN ${payments.amount} ELSE 0 END), 0)::numeric(14,2)`,
        })
        .from(payments)
        .leftJoin(customers, eq(customers.id, payments.customerId))
        .leftJoin(suppliers, eq(suppliers.id, payments.supplierId))
        .where(whereClause);

      const q = tx
        .select({
          id: payments.id,
          paymentNumber: payments.paymentNumber,
          direction: payments.direction,
          partyType: payments.partyType,
          partyName: sql<string>`COALESCE(${customers.name}, ${suppliers.name}, 'Walk-in')`,
          paymentDate: payments.paymentDate,
          amount: payments.amount,
          paymentMethod: payments.paymentMethod,
          referenceNumber: payments.referenceNumber,
          notes: payments.notes,
        })
        .from(payments)
        .leftJoin(customers, eq(customers.id, payments.customerId))
        .leftJoin(suppliers, eq(suppliers.id, payments.supplierId))
        .where(whereClause)
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      return {
        ...buildPaginatedResult(rows, totals.count, f.page, f.limit),
        summary: totals,
      };
    });
  }

  async stockMovementsReport(organizationId: string, f: ReportFilter) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(stockMovements.organizationId, organizationId)];
      if (f.fromDate) conditions.push(sql`${stockMovements.createdAt}::date >= ${f.fromDate}`);
      if (f.toDate) conditions.push(sql`${stockMovements.createdAt}::date <= ${f.toDate}`);
      if (f.warehouseId) conditions.push(eq(stockMovements.warehouseId, f.warehouseId));
      if (f.search) {
        const pattern = `%${f.search}%`;
        conditions.push(
          or(
            ilike(products.name, pattern),
            ilike(products.sku, pattern),
            ilike(stockMovements.referenceNumber, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockMovements)
        .innerJoin(products, eq(products.id, stockMovements.productId))
        .where(whereClause);

      const q = tx
        .select({
          id: stockMovements.id,
          productName: products.name,
          sku: products.sku,
          warehouseName: warehouses.name,
          movementType: stockMovements.movementType,
          quantityChange: stockMovements.quantityChange,
          previousBalance: stockMovements.previousBalance,
          newBalance: stockMovements.newBalance,
          unitCostSnapshot: stockMovements.unitCostSnapshot,
          referenceNumber: stockMovements.referenceNumber,
          remarks: stockMovements.remarks,
          createdByName: users.fullName,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(products, eq(products.id, stockMovements.productId))
        .innerJoin(warehouses, eq(warehouses.id, stockMovements.warehouseId))
        .innerJoin(users, eq(users.id, stockMovements.createdBy))
        .where(whereClause)
        .orderBy(desc(stockMovements.createdAt));

      const rows = f.exportAll
        ? await q
        : await q.limit(f.limit).offset((f.page - 1) * f.limit);

      return buildPaginatedResult(rows, count, f.page, f.limit);
    });
  }
}

export { salesReturns, purchaseReturns };
