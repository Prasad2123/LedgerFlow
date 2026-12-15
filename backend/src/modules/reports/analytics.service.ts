import { sql } from 'drizzle-orm';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';

export type AnalyticsRange = '7d' | '30d' | '90d' | 'fy' | 'custom';

export interface SmartDecision {
  id: string;
  severity: 'high' | 'medium' | 'positive';
  category: string;
  title: string;
  insight: string;
  suggestedAction: string;
  actionRoute: string;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  const a = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.max(1, Math.round((b - a) / (1000 * 60 * 60 * 24)) + 1);
}

function getIndianFyStart(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const fyYear = month >= 4 ? year : year - 1;
  return `${fyYear}-04-01`;
}

function resolveDateWindows(
  range: AnalyticsRange,
  startDate?: string,
  endDate?: string,
): { fromDate: string; toDate: string; prevFromDate: string; prevToDate: string; daySpan: number } {
  const today = todayIsoDate();
  let toDate = endDate || today;
  let fromDate: string;

  if (range === 'custom' && startDate && endDate) {
    fromDate = startDate;
    toDate = endDate;
  } else if (range === '7d') {
    fromDate = addDaysIso(toDate, -6);
  } else if (range === '90d') {
    fromDate = addDaysIso(toDate, -89);
  } else if (range === 'fy') {
    fromDate = getIndianFyStart(toDate);
  } else {
    fromDate = addDaysIso(toDate, -29);
  }

  const daySpan = diffDaysInclusive(fromDate, toDate);
  const prevToDate = addDaysIso(fromDate, -1);
  const prevFromDate = addDaysIso(prevToDate, -(daySpan - 1));

  return { fromDate, toDate, prevFromDate, prevToDate, daySpan };
}

function pctChange(curr: number, prev: number): number {
  if (Math.abs(prev) < 0.01) {
    return curr > 0 ? 100 : 0;
  }
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(1));
}

function formatInrShort(n: number): string {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export class AnalyticsService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async getBusinessAnalytics(
    organizationId: string,
    query: { range?: AnalyticsRange; startDate?: string; endDate?: string },
  ) {
    const range = query.range || '30d';
    const { fromDate, toDate, prevFromDate, prevToDate, daySpan } = resolveDateWindows(
      range,
      query.startDate,
      query.endDate,
    );

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      // 1. Current vs previous revenue, COGS, GST & collections
      const currSalesRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS revenue,
          COALESCE(SUM(grand_total), 0)::numeric(14,2) AS gross_revenue,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs,
          COALESCE(SUM(cgst_amount), 0)::numeric(14,2) AS cgst,
          COALESCE(SUM(sgst_amount), 0)::numeric(14,2) AS sgst,
          COALESCE(SUM(igst_amount), 0)::numeric(14,2) AS igst,
          COALESCE(SUM(CASE WHEN gst_applicable = true AND tax_amount > 0 THEN taxable_amount ELSE 0 END), 0)::numeric(14,2) AS gst_sales,
          COALESCE(SUM(CASE WHEN gst_applicable = false OR tax_amount = 0 THEN taxable_amount ELSE 0 END), 0)::numeric(14,2) AS non_gst_sales
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
      `);

      const prevSalesRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS revenue,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${prevFromDate}
          AND invoice_date <= ${prevToDate}
      `);

      // 2. Purchases current vs previous
      const currPurRes = await tx.execute(sql`
        SELECT COALESCE(SUM(grand_total), 0)::numeric(14,2) AS purchases
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date >= ${fromDate}
          AND purchase_date <= ${toDate}
      `);
      const prevPurRes = await tx.execute(sql`
        SELECT COALESCE(SUM(grand_total), 0)::numeric(14,2) AS purchases
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date >= ${prevFromDate}
          AND purchase_date <= ${prevToDate}
      `);

      // 3. Operating Expenses current vs previous + by category
      const currExpRes = await tx.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status != 'cancelled'
          AND expense_date >= ${fromDate}
          AND expense_date <= ${toDate}
      `);
      const prevExpRes = await tx.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status != 'cancelled'
          AND expense_date >= ${prevFromDate}
          AND expense_date <= ${prevToDate}
      `);

      const expCatRes = await tx.execute(sql`
        SELECT
          ec.name AS category,
          COALESCE(SUM(e.amount), 0)::numeric(14,2) AS amount
        FROM expenses e
        INNER JOIN expense_categories ec ON ec.id = e.category_id
        WHERE e.organization_id = ${organizationId}
          AND e.deleted_at IS NULL
          AND e.status != 'cancelled'
          AND e.expense_date >= ${fromDate}
          AND e.expense_date <= ${toDate}
        GROUP BY ec.name
        ORDER BY SUM(e.amount) DESC
      `);

      const prevExpCatRes = await tx.execute(sql`
        SELECT
          ec.name AS category,
          COALESCE(SUM(e.amount), 0)::numeric(14,2) AS amount
        FROM expenses e
        INNER JOIN expense_categories ec ON ec.id = e.category_id
        WHERE e.organization_id = ${organizationId}
          AND e.deleted_at IS NULL
          AND e.status != 'cancelled'
          AND e.expense_date >= ${prevFromDate}
          AND e.expense_date <= ${prevToDate}
        GROUP BY ec.name
      `);

      // 4. Receivables & Inventory Valuation + Ageing buckets
      const arRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(balance_due), 0)::numeric(14,2) AS total_ar,
          COALESCE(SUM(CASE WHEN (${toDate}::date - COALESCE(due_date, invoice_date)) <= 30 THEN balance_due ELSE 0 END), 0)::numeric(14,2) AS bucket_current,
          COALESCE(SUM(CASE WHEN (${toDate}::date - COALESCE(due_date, invoice_date)) BETWEEN 31 AND 60 THEN balance_due ELSE 0 END), 0)::numeric(14,2) AS bucket_30,
          COALESCE(SUM(CASE WHEN (${toDate}::date - COALESCE(due_date, invoice_date)) BETWEEN 61 AND 90 THEN balance_due ELSE 0 END), 0)::numeric(14,2) AS bucket_60,
          COALESCE(SUM(CASE WHEN (${toDate}::date - COALESCE(due_date, invoice_date)) > 90 THEN balance_due ELSE 0 END), 0)::numeric(14,2) AS bucket_90_plus,
          COALESCE(COUNT(*) FILTER (WHERE (${toDate}::date - COALESCE(due_date, invoice_date)) > 30), 0)::int AS overdue_30_count
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid')
          AND balance_due > 0
      `);

      const invValRes = await tx.execute(sql`
        SELECT COALESCE(SUM(sb.quantity * GREATEST(sb.avg_cost, p.purchase_price)), 0)::numeric(14,2) AS stock_value
        FROM stock_balances sb
        INNER JOIN products p ON p.id = sb.product_id
        WHERE sb.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
      `);

      const stockCatRes = await tx.execute(sql`
        SELECT
          COALESCE(pc.name, 'Uncategorized') AS category,
          COALESCE(SUM(sb.quantity * GREATEST(sb.avg_cost, p.purchase_price)), 0)::numeric(14,2) AS stock_value,
          COUNT(DISTINCT p.id)::int AS sku_count
        FROM stock_balances sb
        INNER JOIN products p ON p.id = sb.product_id
        LEFT JOIN product_categories pc ON pc.id = p.category_id
        WHERE sb.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
        GROUP BY COALESCE(pc.name, 'Uncategorized')
        ORDER BY SUM(sb.quantity * GREATEST(sb.avg_cost, p.purchase_price)) DESC
        LIMIT 8
      `);

      // 5. Time-series trend
      const fmtLiteral = sql.raw(daySpan <= 45 ? "'YYYY-MM-DD'" : "'YYYY-MM'");
      const salesTrendRes = await tx.execute(sql`
        SELECT
          TO_CHAR(invoice_date, ${fmtLiteral}) AS period,
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS revenue,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
        GROUP BY 1
        ORDER BY 1 ASC
      `);

      const expTrendRes = await tx.execute(sql`
        SELECT
          TO_CHAR(expense_date, ${fmtLiteral}) AS period,
          COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status != 'cancelled'
          AND expense_date >= ${fromDate}
          AND expense_date <= ${toDate}
        GROUP BY 1
      `);

      const collTrendRes = await tx.execute(sql`
        SELECT
          TO_CHAR(payment_date, ${fmtLiteral}) AS period,
          COALESCE(SUM(amount), 0)::numeric(14,2) AS collections
        FROM payments
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND direction = 'incoming'
          AND payment_date >= ${fromDate}
          AND payment_date <= ${toDate}
        GROUP BY 1
      `);

      // 6. Top 5 products + Slow-moving / Low stock signals
      const topProdRes = await tx.execute(sql`
        SELECT
          p.id AS product_id,
          p.name AS name,
          p.sku AS sku,
          COALESCE(SUM(sii.quantity), 0)::numeric(14,2) AS units_sold,
          COALESCE(SUM(sii.taxable_amount), 0)::numeric(14,2) AS revenue
        FROM sales_invoice_items sii
        INNER JOIN sales_invoices si ON si.id = sii.invoice_id
        INNER JOIN products p ON p.id = sii.product_id
        WHERE sii.organization_id = ${organizationId}
          AND si.deleted_at IS NULL
          AND si.doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND si.status IN ('finalized', 'partially_paid', 'paid')
          AND si.invoice_date >= ${fromDate}
          AND si.invoice_date <= ${toDate}
        GROUP BY p.id, p.name, p.sku
        ORDER BY SUM(sii.taxable_amount) DESC
        LIMIT 5
      `);

      const prodStockPerfRes = await tx.execute(sql`
        WITH stock_agg AS (
          SELECT
            p.id,
            p.name,
            p.sku,
            p.min_stock_level,
            COALESCE(SUM(sb.quantity), 0)::numeric(14,2) AS stock,
            COALESCE(SUM(sb.quantity * GREATEST(sb.avg_cost, p.purchase_price)), 0)::numeric(14,2) AS stock_value
          FROM products p
          LEFT JOIN stock_balances sb ON sb.product_id = p.id AND sb.organization_id = p.organization_id
          WHERE p.organization_id = ${organizationId}
            AND p.deleted_at IS NULL
            AND p.status = 'active'
          GROUP BY p.id, p.name, p.sku, p.min_stock_level
        ),
        sold_agg AS (
          SELECT
            sii.product_id,
            COALESCE(SUM(sii.quantity), 0)::numeric(14,2) AS units_sold
          FROM sales_invoice_items sii
          INNER JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.organization_id = ${organizationId}
            AND si.deleted_at IS NULL
            AND si.status IN ('finalized', 'partially_paid', 'paid')
            AND si.invoice_date >= ${fromDate}
            AND si.invoice_date <= ${toDate}
          GROUP BY sii.product_id
        )
        SELECT
          st.id AS product_id,
          st.name,
          st.sku,
          st.min_stock_level,
          st.stock,
          st.stock_value,
          COALESCE(sa.units_sold, 0)::numeric(14,2) AS units_sold
        FROM stock_agg st
        LEFT JOIN sold_agg sa ON sa.product_id = st.id
        ORDER BY st.stock_value DESC
        LIMIT 100
      `);

      const cs = currSalesRes.rows[0] as Record<string, string>;
      const ps = prevSalesRes.rows[0] as Record<string, string>;
      const cp = currPurRes.rows[0] as Record<string, string>;
      const pp = prevPurRes.rows[0] as Record<string, string>;
      const ce = currExpRes.rows[0] as Record<string, string>;
      const pe = prevExpRes.rows[0] as Record<string, string>;
      const ar = arRes.rows[0] as Record<string, string>;
      const iv = invValRes.rows[0] as Record<string, string>;

      const totalRevenue = Number(cs.revenue);
      const prevRevenue = Number(ps.revenue);
      const currCogs = Number(cs.cogs);
      const prevCogs = Number(ps.cogs);
      const totalPurchases = Number(cp.purchases);
      const prevPurchases = Number(pp.purchases);
      const totalExpenses = Number(ce.expenses);
      const prevExpenses = Number(pe.expenses);

      const netProfit = Number(dec(totalRevenue).minus(currCogs).minus(totalExpenses).toFixed(2));
      const prevNetProfit = Number(dec(prevRevenue).minus(prevCogs).minus(prevExpenses).toFixed(2));
      const profitMarginPct = totalRevenue > 0 ? Number(((netProfit / totalRevenue) * 100).toFixed(1)) : 0;
      const prevProfitMarginPct = prevRevenue > 0 ? Number(((prevNetProfit / prevRevenue) * 100).toFixed(1)) : 0;

      // Merge trend buckets
      const periodSet = new Set<string>();
      const salesMap = new Map<string, { revenue: number; cogs: number }>();
      for (const r of salesTrendRes.rows) {
        const key = String(r.period);
        periodSet.add(key);
        salesMap.set(key, { revenue: Number(r.revenue), cogs: Number(r.cogs) });
      }
      const expMap = new Map<string, number>();
      for (const r of expTrendRes.rows) {
        const key = String(r.period);
        periodSet.add(key);
        expMap.set(key, Number(r.expenses));
      }
      const collMap = new Map<string, number>();
      for (const r of collTrendRes.rows) {
        const key = String(r.period);
        periodSet.add(key);
        collMap.set(key, Number(r.collections));
      }

      const trend = Array.from(periodSet)
        .sort((a, b) => a.localeCompare(b))
        .map((period) => {
          const sItem = salesMap.get(period) ?? { revenue: 0, cogs: 0 };
          const expAmt = expMap.get(period) ?? 0;
          return {
            period,
            revenue: Number(sItem.revenue.toFixed(2)),
            expenses: Number(expAmt.toFixed(2)),
            netProfit: Number((sItem.revenue - sItem.cogs - expAmt).toFixed(2)),
            collections: Number((collMap.get(period) ?? 0).toFixed(2)),
          };
        });

      const expenseByCategory = expCatRes.rows.map((r) => {
        const amount = Number(r.amount);
        return {
          category: String(r.category),
          amount,
          percentage: totalExpenses > 0 ? Number(((amount / totalExpenses) * 100).toFixed(1)) : 0,
        };
      });

      const slowMovingProducts = prodStockPerfRes.rows
        .filter((r) => Number(r.stock) > 0)
        .sort((a, b) => Number(a.units_sold) - Number(b.units_sold) || Number(b.stock_value) - Number(a.stock_value))
        .slice(0, 5)
        .map((r) => ({
          productId: String(r.product_id),
          name: String(r.name),
          sku: String(r.sku),
          stock: Number(r.stock),
          stockValue: Number(r.stock_value),
          unitsSold: Number(r.units_sold),
        }));

      const topProducts = topProdRes.rows.map((r) => ({
        productId: String(r.product_id),
        name: String(r.name),
        sku: String(r.sku),
        unitsSold: Number(r.units_sold),
        revenue: Number(r.revenue),
      }));

      // ---------- RULE-BASED SMART DECISIONS ENGINE ----------
      const decisions: SmartDecision[] = [];

      const lowStockItem = prodStockPerfRes.rows.find(
        (r) =>
          (Number(r.min_stock_level) > 0 && Number(r.stock) <= Number(r.min_stock_level)) ||
          (Number(r.stock) <= 5 && Number(r.units_sold) > 0),
      );
      if (lowStockItem) {
        decisions.push({
          id: 'low-stock-reorder',
          severity: 'high',
          category: 'Inventory Risk',
          title: 'Low Stock Alert',
          insight: `Reorder ${String(lowStockItem.name)}: only ${Number(lowStockItem.stock)} units left, and current sales pace will deplete stock soon.`,
          suggestedAction: 'Create Purchase Order',
          actionRoute: '/purchases/orders',
        });
      }

      const overdue30PlusAmt = Number(ar.bucket_30) + Number(ar.bucket_60) + Number(ar.bucket_90_plus);
      const overdueCount = Number(ar.overdue_30_count);
      if (overdue30PlusAmt > 0) {
        decisions.push({
          id: 'overdue-receivables',
          severity: 'high',
          category: 'Cash Flow',
          title: 'Overdue Customer Dues',
          insight: `Follow up on ${formatInrShort(overdue30PlusAmt)} overdue across ${overdueCount} invoice${overdueCount === 1 ? '' : 's'} to improve cash flow.`,
          suggestedAction: 'Review Ageing Dues',
          actionRoute: '/finance/ageing',
        });
      }

      const deadHighValue = slowMovingProducts.find((p) => p.unitsSold === 0 && p.stockValue > 0);
      if (deadHighValue) {
        decisions.push({
          id: 'dead-stock-clearance',
          severity: 'medium',
          category: 'Stock Optimization',
          title: 'Slow-Moving Inventory',
          insight: `Consider a discount or bundle for ${deadHighValue.name} (${formatInrShort(deadHighValue.stockValue)} tied up in stock).`,
          suggestedAction: 'Inspect Catalog Item',
          actionRoute: '/inventory/products',
        });
      }

      const topExpCat = expenseByCategory[0];
      const prevExpCatMap = new Map(prevExpCatRes.rows.map((r) => [String(r.category), Number(r.amount)]));
      if (
        (totalRevenue > 0 && totalExpenses / totalRevenue > 0.35) ||
        profitMarginPct < prevProfitMarginPct - 5
      ) {
        const prevCatAmt = topExpCat ? prevExpCatMap.get(topExpCat.category) ?? 0 : 0;
        const catJumpPct = topExpCat ? pctChange(topExpCat.amount, prevCatAmt) : pctChange(totalExpenses, prevExpenses);
        const catName = topExpCat?.category ?? 'Operating';
        decisions.push({
          id: 'expense-margin-watch',
          severity: 'medium',
          category: 'Cost Control',
          title: 'Expense Ratio & Margin Watch',
          insight:
            catJumpPct > 0
              ? `Your ${catName} expense rose by ${catJumpPct}%; review recurring costs.`
              : `Operating expenses stand at ${formatInrShort(totalExpenses)}; review recurring costs to protect margin.`,
          suggestedAction: 'Audit Expenses',
          actionRoute: '/finance/expenses',
        });
      }

      if (topProducts[0] && totalRevenue > 0) {
        const topSharePct = Number(((topProducts[0].revenue / totalRevenue) * 100).toFixed(1));
        decisions.push({
          id: 'top-performer-opportunity',
          severity: 'positive',
          category: 'Growth Signal',
          title: 'Top Revenue Driver',
          insight: `${topProducts[0].name} drives ${topSharePct}% of your revenue. Keep buffer stock ready.`,
          suggestedAction: 'View Top Invoices',
          actionRoute: '/sales/invoices',
        });
      }

      return {
        dateRange: { range, fromDate, toDate, prevFromDate, prevToDate },
        kpis: {
          totalRevenue: round2(totalRevenue),
          grossRevenue: round2(Number(cs.gross_revenue)),
          totalPurchases: round2(totalPurchases),
          totalExpenses: round2(totalExpenses),
          netProfit: round2(netProfit),
          profitMarginPct,
          receivables: round2(Number(ar.total_ar)),
          inventoryValuation: round2(Number(iv.stock_value)),
          revenueChangePct: pctChange(totalRevenue, prevRevenue),
          purchasesChangePct: pctChange(totalPurchases, prevPurchases),
          expensesChangePct: pctChange(totalExpenses, prevExpenses),
          netProfitChangePct: pctChange(netProfit, prevNetProfit),
          profitMarginDeltaPct: Number((profitMarginPct - prevProfitMarginPct).toFixed(1)),
        },
        trend,
        topProducts,
        slowMovingProducts,
        expenseByCategory,
        gstSplit: {
          gstSales: Number(cs.gst_sales),
          nonGstSales: Number(cs.non_gst_sales),
          cgst: Number(cs.cgst),
          sgst: Number(cs.sgst),
          igst: Number(cs.igst),
        },
        receivablesAgeing: {
          current: Number(ar.bucket_current),
          days30: Number(ar.bucket_30),
          days60: Number(ar.bucket_60),
          days90Plus: Number(ar.bucket_90_plus),
        },
        stockByCategory: stockCatRes.rows.map((r) => ({
          category: String(r.category),
          stockValue: Number(r.stock_value),
          skuCount: Number(r.sku_count),
        })),
        decisions,
      };
    });
  }
}
