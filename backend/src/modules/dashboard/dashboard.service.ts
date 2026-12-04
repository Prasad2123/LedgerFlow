import { sql } from 'drizzle-orm';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'prev_month'
  | 'current_fy'
  | 'custom';

export function resolveDateRange(params?: {
  preset?: DatePreset;
  fromDate?: string;
  toDate?: string;
  fyStartMonth?: number;
}): { fromDate: string; toDate: string } {
  const today = todayIsoDate();
  if (params?.fromDate && params?.toDate) {
    return { fromDate: params.fromDate, toDate: params.toDate };
  }

  const now = new Date(`${today}T00:00:00Z`);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  switch (params?.preset) {
    case 'today':
      return { fromDate: today, toDate: today };
    case 'yesterday': {
      const y = new Date(now.getTime() - 86400000);
      return { fromDate: fmt(y), toDate: fmt(y) };
    }
    case 'last_7_days': {
      const f = new Date(now.getTime() - 6 * 86400000);
      return { fromDate: fmt(f), toDate: today };
    }
    case 'last_30_days': {
      const f = new Date(now.getTime() - 29 * 86400000);
      return { fromDate: fmt(f), toDate: today };
    }
    case 'prev_month': {
      const firstThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const lastPrevMonth = new Date(firstThisMonth.getTime() - 86400000);
      const firstPrevMonth = new Date(
        Date.UTC(lastPrevMonth.getUTCFullYear(), lastPrevMonth.getUTCMonth(), 1),
      );
      return { fromDate: fmt(firstPrevMonth), toDate: fmt(lastPrevMonth) };
    }
    case 'current_fy': {
      const fyMonth = params?.fyStartMonth ?? 4;
      const year = now.getUTCMonth() + 1 >= fyMonth ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
      const fyStart = new Date(Date.UTC(year, fyMonth - 1, 1));
      return { fromDate: fmt(fyStart), toDate: today };
    }
    case 'this_month':
    default:
      return {
        fromDate: params?.fromDate || `${today.slice(0, 7)}-01`,
        toDate: params?.toDate || today,
      };
  }
}

export interface DashboardScope {
  canViewFinancials: boolean;
  canViewSales: boolean;
  canViewPurchases: boolean;
  canViewExpenses: boolean;
  canViewApprovals: boolean;
  canViewCustomers: boolean;
  canViewSuppliers: boolean;
}

const FULL_SCOPE: DashboardScope = {
  canViewFinancials: true,
  canViewSales: true,
  canViewPurchases: true,
  canViewExpenses: true,
  canViewApprovals: true,
  canViewCustomers: true,
  canViewSuppliers: true,
};

export class DashboardService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async getSummary(
    organizationId: string,
    params?: { preset?: DatePreset; fromDate?: string; toDate?: string },
    scope: DashboardScope = FULL_SCOPE,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const orgRes = await tx.execute(sql`
        SELECT financial_year_start_month FROM organizations WHERE id = ${organizationId} LIMIT 1
      `);
      const fyStartMonth = Number(
        (orgRes.rows[0] as { financial_year_start_month?: number } | undefined)
          ?.financial_year_start_month ?? 4,
      );
      const { fromDate: rangeFrom, toDate: rangeTo } = resolveDateRange({
        ...params,
        fyStartMonth,
      });

      const metricsRes = await tx.execute(sql`
        SELECT
          COALESCE((SELECT SUM(grand_total) FROM sales_invoices WHERE organization_id = ${organizationId} AND invoice_date = ${today} AND status IN ('finalized', 'partially_paid', 'paid')), 0)::numeric(14,2) AS today_sales,
          COALESCE((SELECT SUM(grand_total) FROM sales_invoices WHERE organization_id = ${organizationId} AND invoice_date >= ${rangeFrom} AND invoice_date <= ${rangeTo} AND status IN ('finalized', 'partially_paid', 'paid')), 0)::numeric(14,2) AS range_sales,
          COALESCE((SELECT SUM(taxable_amount) FROM sales_invoices WHERE organization_id = ${organizationId} AND invoice_date >= ${rangeFrom} AND invoice_date <= ${rangeTo} AND status IN ('finalized', 'partially_paid', 'paid')), 0)::numeric(14,2) AS net_revenue,
          COALESCE((SELECT SUM(cost_total) FROM sales_invoices WHERE organization_id = ${organizationId} AND invoice_date >= ${rangeFrom} AND invoice_date <= ${rangeTo} AND status IN ('finalized', 'partially_paid', 'paid')), 0)::numeric(14,2) AS cogs,
          COALESCE((SELECT SUM(paid_amount) FROM sales_invoices WHERE organization_id = ${organizationId} AND invoice_date >= ${rangeFrom} AND invoice_date <= ${rangeTo} AND status IN ('finalized', 'partially_paid', 'paid')), 0)::numeric(14,2) AS collected,
          COALESCE((SELECT SUM(grand_total) FROM purchases WHERE organization_id = ${organizationId} AND purchase_date = ${today} AND status IN ('received', 'partially_paid', 'paid')), 0)::numeric(14,2) AS today_purchases,
          COALESCE((SELECT SUM(grand_total) FROM purchases WHERE organization_id = ${organizationId} AND purchase_date >= ${rangeFrom} AND purchase_date <= ${rangeTo} AND status IN ('received', 'partially_paid', 'paid')), 0)::numeric(14,2) AS range_purchases,
          COALESCE((SELECT SUM(amount) FROM expenses WHERE organization_id = ${organizationId} AND expense_date >= ${rangeFrom} AND expense_date <= ${rangeTo} AND status != 'cancelled'), 0)::numeric(14,2) AS range_expenses,
          (SELECT COUNT(*)::int FROM products WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND status = 'active') AS total_products,
          (SELECT COUNT(*)::int FROM customers WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND status = 'active') AS total_customers,
          (SELECT COUNT(*)::int FROM suppliers WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND status = 'active') AS total_suppliers,
          (SELECT COUNT(*)::int FROM approval_requests WHERE organization_id = ${organizationId} AND status = 'pending') AS pending_approvals,
          (SELECT COUNT(*)::int FROM sales_invoices WHERE organization_id = ${organizationId} AND status IN ('finalized', 'partially_paid') AND due_date IS NOT NULL AND due_date < ${today} AND balance_due > 0) AS overdue_receivables,
          (SELECT COUNT(*)::int FROM product_batches WHERE organization_id = ${organizationId} AND quantity_available > 0 AND expiry_date IS NOT NULL AND expiry_date <= (${today}::date + INTERVAL '30 days')::date) AS near_expiry_count,
          (
            COALESCE((SELECT SUM(opening_balance) FROM customers WHERE organization_id = ${organizationId} AND deleted_at IS NULL), 0)
            + COALESCE((SELECT SUM(balance_due) FROM sales_invoices WHERE organization_id = ${organizationId} AND status IN ('finalized', 'partially_paid')), 0)
          )::numeric(14,2) AS outstanding_receivables,
          (
            COALESCE((SELECT SUM(opening_balance) FROM suppliers WHERE organization_id = ${organizationId} AND deleted_at IS NULL), 0)
            + COALESCE((SELECT SUM(balance_due) FROM purchases WHERE organization_id = ${organizationId} AND status IN ('received', 'partially_paid')), 0)
          )::numeric(14,2) AS outstanding_payables
      `);

      const stockRes = await tx.execute(sql`
        WITH sb_agg AS (
          SELECT
            product_id,
            COALESCE(SUM(quantity), 0) AS qty,
            COALESCE(SUM(GREATEST(quantity, 0) * CASE WHEN avg_cost > 0 THEN avg_cost ELSE 0 END), 0) AS weighted_val
          FROM stock_balances
          WHERE organization_id = ${organizationId}
          GROUP BY product_id
        )
        SELECT
          COALESCE(SUM(
            CASE
              WHEN COALESCE(sb_agg.weighted_val, 0) > 0 THEN sb_agg.weighted_val
              ELSE GREATEST(COALESCE(sb_agg.qty, 0), 0) * p.purchase_price
            END
          ), 0)::numeric(14,2) AS stock_value,
          COUNT(*) FILTER (WHERE COALESCE(sb_agg.qty, 0) <= p.min_stock_level)::int AS low_stock_count,
          COUNT(*) FILTER (WHERE COALESCE(sb_agg.qty, 0) <= 0)::int AS out_of_stock_count
        FROM products p
        LEFT JOIN sb_agg ON sb_agg.product_id = p.id
        WHERE p.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
          AND p.status = 'active'
      `);

      const metrics = metricsRes.rows[0] as Record<string, string | number>;
      const stock = stockRes.rows[0] as {
        stock_value: string;
        low_stock_count: number;
        out_of_stock_count: number;
      };
      const rangeExpenses = String(metrics.range_expenses);
      const grossProfit = dec(metrics.net_revenue).minus(dec(metrics.cogs));
      const estimatedOperatingProfit = grossProfit.minus(dec(rangeExpenses));

      return {
        todaySales: scope.canViewSales ? String(metrics.today_sales) : null,
        monthlySales: scope.canViewSales ? String(metrics.range_sales) : null,
        monthlyCollected: scope.canViewSales ? String(metrics.collected) : null,
        rangeNetRevenue: scope.canViewFinancials ? String(metrics.net_revenue) : null,
        rangeCogs: scope.canViewFinancials ? String(metrics.cogs) : null,
        grossProfit: scope.canViewFinancials ? round2(grossProfit) : null,
        rangeExpenses: scope.canViewExpenses ? rangeExpenses : null,
        estimatedOperatingProfit: scope.canViewFinancials ? round2(estimatedOperatingProfit) : null,
        todayPurchases: scope.canViewPurchases ? String(metrics.today_purchases) : null,
        rangePurchases: scope.canViewPurchases ? String(metrics.range_purchases) : null,
        totalProducts: Number(metrics.total_products),
        totalCustomers: scope.canViewCustomers ? Number(metrics.total_customers) : 0,
        totalSuppliers: scope.canViewSuppliers ? Number(metrics.total_suppliers) : 0,
        currentStockValue: scope.canViewFinancials ? String(stock.stock_value) : null,
        lowStockProducts: Number(stock.low_stock_count),
        outOfStockCount: Number(stock.out_of_stock_count),
        nearExpiryCount: Number(metrics.near_expiry_count),
        pendingApprovalsCount: scope.canViewApprovals ? Number(metrics.pending_approvals) : 0,
        overdueReceivablesCount: scope.canViewSales ? Number(metrics.overdue_receivables) : 0,
        outstandingReceivables: scope.canViewSales ? String(metrics.outstanding_receivables) : null,
        outstandingPayables: scope.canViewPurchases ? String(metrics.outstanding_payables) : null,
        dateRange: { fromDate: rangeFrom, toDate: rangeTo },
        scope,
      };
    });
  }

  async getRecentActivity(
    organizationId: string,
    params?: { preset?: DatePreset; fromDate?: string; toDate?: string },
    scope: DashboardScope = FULL_SCOPE,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = todayIsoDate();
      const { fromDate: rangeFrom, toDate: rangeTo } = resolveDateRange(params);

      const recentSales = await tx.execute(sql`
        SELECT id, invoice_number, customer_name_snapshot, invoice_date, grand_total, paid_amount, balance_due, status
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND invoice_date >= ${rangeFrom}
          AND invoice_date <= ${rangeTo}
        ORDER BY invoice_date DESC, created_at DESC
        LIMIT 6
      `);

      const recentPurchases = await tx.execute(sql`
        SELECT id, purchase_number, supplier_name_snapshot, purchase_date, grand_total, paid_amount, balance_due, status
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND purchase_date >= ${rangeFrom}
          AND purchase_date <= ${rangeTo}
        ORDER BY purchase_date DESC, created_at DESC
        LIMIT 6
      `);

      const lowStockList = await tx.execute(sql`
        WITH sb_agg AS (
          SELECT product_id, COALESCE(SUM(quantity), 0) AS qty
          FROM stock_balances
          WHERE organization_id = ${organizationId}
          GROUP BY product_id
        )
        SELECT p.id, p.name, p.sku, u.short_name AS unit_short_name,
               COALESCE(sb_agg.qty, 0)::numeric(14,2) AS current_stock,
               p.min_stock_level::numeric(14,2) AS min_stock_level
        FROM products p
        INNER JOIN units u ON u.id = p.unit_id
        LEFT JOIN sb_agg ON sb_agg.product_id = p.id
        WHERE p.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
          AND p.status = 'active'
          AND COALESCE(sb_agg.qty, 0) <= p.min_stock_level
        ORDER BY COALESCE(sb_agg.qty, 0) ASC, p.name ASC
        LIMIT 8
      `);

      const topSellingProducts = await tx.execute(sql`
        SELECT sii.product_id,
               MAX(sii.product_name_snapshot) AS product_name,
               MAX(sii.sku_snapshot) AS sku,
               SUM(sii.quantity)::numeric(14,2) AS total_quantity,
               SUM(sii.line_total)::numeric(14,2) AS total_revenue
        FROM sales_invoice_items sii
        INNER JOIN sales_invoices si ON si.id = sii.invoice_id
        WHERE sii.organization_id = ${organizationId}
          AND si.status IN ('finalized', 'partially_paid', 'paid')
          AND si.invoice_date >= ${rangeFrom}
          AND si.invoice_date <= ${rangeTo}
        GROUP BY sii.product_id
        ORDER BY SUM(sii.line_total) DESC
        LIMIT 6
      `);

      const pendingApprovals = await tx.execute(sql`
        SELECT ar.id, ar.entity_type, ar.entity_id, ar.reference_number, ar.requested_action,
               ar.reason, ar.submitted_at, u.full_name AS requested_by_name
        FROM approval_requests ar
        INNER JOIN users u ON u.id = ar.requested_by
        WHERE ar.organization_id = ${organizationId}
          AND ar.status = 'pending'
        ORDER BY ar.submitted_at DESC
        LIMIT 6
      `);

      const nearExpiryBatches = await tx.execute(sql`
        SELECT pb.id, pb.batch_number, pb.expiry_date, pb.quantity_available,
               p.name AS product_name, p.sku, w.name AS warehouse_name
        FROM product_batches pb
        INNER JOIN products p ON p.id = pb.product_id
        INNER JOIN warehouses w ON w.id = pb.warehouse_id
        WHERE pb.organization_id = ${organizationId}
          AND pb.quantity_available > 0
          AND pb.expiry_date IS NOT NULL
          AND pb.expiry_date <= (${today}::date + INTERVAL '30 days')::date
        ORDER BY pb.expiry_date ASC
        LIMIT 6
      `);

      const overdueInvoices = await tx.execute(sql`
        SELECT id, invoice_number, customer_name_snapshot, due_date, balance_due
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND status IN ('finalized', 'partially_paid')
          AND due_date IS NOT NULL
          AND due_date < ${today}
          AND balance_due > 0
        ORDER BY due_date ASC
        LIMIT 6
      `);

      const recentActivities = await tx.execute(sql`
        SELECT al.id, al.action, al.entity_type, al.entity_id, al.metadata, al.created_at,
               u.full_name AS actor_name
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.user_id
        WHERE al.organization_id = ${organizationId}
        ORDER BY al.created_at DESC
        LIMIT 10
      `);

      return {
        recentSales: scope.canViewSales ? recentSales.rows : [],
        recentPurchases: scope.canViewPurchases ? recentPurchases.rows : [],
        lowStockList: lowStockList.rows,
        topSellingProducts: scope.canViewFinancials ? topSellingProducts.rows : [],
        pendingApprovals: scope.canViewApprovals ? pendingApprovals.rows : [],
        nearExpiryBatches: nearExpiryBatches.rows,
        overdueInvoices: scope.canViewSales ? overdueInvoices.rows : [],
        recentActivities: scope.canViewFinancials ? recentActivities.rows : [],
      };
    });
  }

  async getCharts(
    organizationId: string,
    params?: { preset?: DatePreset; fromDate?: string; toDate?: string },
    scope: DashboardScope = FULL_SCOPE,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const today = new Date();
      const defaultFrom = new Date(today.getTime() - 13 * 86400000).toISOString().slice(0, 10);
      const { fromDate, toDate } = params?.preset || (params?.fromDate && params?.toDate)
        ? resolveDateRange(params)
        : { fromDate: params?.fromDate || defaultFrom, toDate: params?.toDate || today.toISOString().slice(0, 10) };

      const salesTrend = await tx.execute(sql`
        SELECT invoice_date::text AS date,
               COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total,
               COALESCE(SUM(taxable_amount - cost_total), 0)::numeric(14,2) AS profit,
               COUNT(*)::int AS count
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
        GROUP BY invoice_date
        ORDER BY invoice_date ASC
      `);

      const purchaseTrend = await tx.execute(sql`
        SELECT purchase_date::text AS date,
               COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total,
               COUNT(*)::int AS count
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date >= ${fromDate}
          AND purchase_date <= ${toDate}
        GROUP BY purchase_date
        ORDER BY purchase_date ASC
      `);

      const expenseTrend = await tx.execute(sql`
        SELECT expense_date::text AS date,
               COALESCE(SUM(amount), 0)::numeric(14,2) AS total
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND status != 'cancelled'
          AND expense_date >= ${fromDate}
          AND expense_date <= ${toDate}
        GROUP BY expense_date
        ORDER BY expense_date ASC
      `);

      const categoryBreakdown = await tx.execute(sql`
        SELECT COALESCE(pc.name, 'Uncategorized') AS category_name,
               COALESCE(SUM(sii.line_total), 0)::numeric(14,2) AS revenue
        FROM sales_invoice_items sii
        INNER JOIN sales_invoices si ON si.id = sii.invoice_id
        INNER JOIN products p ON p.id = sii.product_id
        LEFT JOIN product_categories pc ON pc.id = p.category_id
        WHERE sii.organization_id = ${organizationId}
          AND si.status IN ('finalized', 'partially_paid', 'paid')
          AND si.invoice_date >= ${fromDate}
          AND si.invoice_date <= ${toDate}
        GROUP BY COALESCE(pc.name, 'Uncategorized')
        ORDER BY revenue DESC
        LIMIT 8
      `);

      const paymentCollection = await tx.execute(sql`
        SELECT payment_method,
               COALESCE(SUM(amount), 0)::numeric(14,2) AS total,
               COUNT(*)::int AS count
        FROM payments
        WHERE organization_id = ${organizationId}
          AND direction = 'incoming'
          AND payment_date >= ${fromDate}
          AND payment_date <= ${toDate}
        GROUP BY payment_method
        ORDER BY total DESC
      `);

      const filteredSalesTrend = scope.canViewSales
        ? salesTrend.rows.map((row: Record<string, unknown>) =>
            scope.canViewFinancials ? row : { ...row, profit: null },
          )
        : [];

      return {
        fromDate,
        toDate,
        salesTrend: filteredSalesTrend,
        purchaseTrend: scope.canViewPurchases ? purchaseTrend.rows : [],
        expenseTrend: scope.canViewExpenses ? expenseTrend.rows : [],
        categoryBreakdown: scope.canViewFinancials ? categoryBreakdown.rows : [],
        paymentCollection: scope.canViewSales ? paymentCollection.rows : [],
      };
    });
  }

  async globalSearch(
    organizationId: string,
    q: string,
    scope: DashboardScope = FULL_SCOPE,
  ) {
    const trimmed = q.trim();
    if (!trimmed) {
      return { products: [], customers: [], suppliers: [], invoices: [], purchases: [] };
    }
    const pattern = `%${trimmed}%`;

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [prods, custs, sups, invs, purs] = await Promise.all([
        tx.execute(sql`
          SELECT id, name, sku, barcode, selling_price
          FROM products
          WHERE organization_id = ${organizationId} AND deleted_at IS NULL
            AND (name ILIKE ${pattern} OR sku ILIKE ${pattern} OR barcode ILIKE ${pattern})
          LIMIT 5
        `),
        tx.execute(sql`
          SELECT id, name, phone, email
          FROM customers
          WHERE organization_id = ${organizationId} AND deleted_at IS NULL
            AND (name ILIKE ${pattern} OR phone ILIKE ${pattern} OR email ILIKE ${pattern})
          LIMIT 5
        `),
        tx.execute(sql`
          SELECT id, name, phone, email
          FROM suppliers
          WHERE organization_id = ${organizationId} AND deleted_at IS NULL
            AND (name ILIKE ${pattern} OR phone ILIKE ${pattern})
          LIMIT 5
        `),
        tx.execute(sql`
          SELECT id, invoice_number, customer_name_snapshot, grand_total, status
          FROM sales_invoices
          WHERE organization_id = ${organizationId}
            AND (invoice_number ILIKE ${pattern} OR customer_name_snapshot ILIKE ${pattern})
          ORDER BY created_at DESC
          LIMIT 5
        `),
        tx.execute(sql`
          SELECT id, purchase_number, supplier_name_snapshot, grand_total, status
          FROM purchases
          WHERE organization_id = ${organizationId}
            AND (purchase_number ILIKE ${pattern} OR supplier_name_snapshot ILIKE ${pattern})
          ORDER BY created_at DESC
          LIMIT 5
        `),
      ]);

      return {
        products: prods.rows,
        customers: scope.canViewCustomers ? custs.rows : [],
        suppliers: scope.canViewSuppliers ? sups.rows : [],
        invoices: scope.canViewSales ? invs.rows : [],
        purchases: scope.canViewPurchases ? purs.rows : [],
      };
    });
  }
}
