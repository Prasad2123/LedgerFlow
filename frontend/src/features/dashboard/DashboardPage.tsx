import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckSquare,
  FilePlus2,
  IndianRupee,
  Package,
  Plus,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, PageHeader, StatCard, StatusBadge } from '../../components/ui/Card';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';

type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'prev_month'
  | 'current_fy'
  | 'custom';

interface DashboardSummary {
  todaySales: string;
  monthlySales: string;
  monthlyCollected: string;
  rangeNetRevenue: string;
  rangeCogs: string;
  grossProfit: string;
  rangeExpenses: string;
  estimatedOperatingProfit: string;
  todayPurchases: string;
  rangePurchases: string;
  totalProducts: number;
  totalCustomers: number;
  totalSuppliers: number;
  currentStockValue: string;
  lowStockProducts: number;
  outOfStockCount: number;
  nearExpiryCount: number;
  pendingApprovalsCount: number;
  overdueReceivablesCount: number;
  outstandingReceivables: string;
  outstandingPayables: string;
  dateRange: { fromDate: string; toDate: string };
}

interface RecentActivityData {
  recentSales: Array<{
    id: string;
    invoice_number: string;
    customer_name_snapshot: string;
    invoice_date: string;
    grand_total: string;
    status: string;
  }>;
  recentPurchases: Array<{
    id: string;
    purchase_number: string;
    supplier_name_snapshot: string;
    purchase_date: string;
    grand_total: string;
    status: string;
  }>;
  lowStockList: Array<{
    id: string;
    name: string;
    sku: string;
    unit_short_name: string;
    current_stock: string;
    min_stock_level: string;
  }>;
  topSellingProducts: Array<{
    product_id: string;
    product_name: string;
    sku: string;
    total_quantity: string;
    total_revenue: string;
  }>;
  pendingApprovals: Array<{
    id: string;
    entity_type: string;
    entity_id: string;
    reference_number: string | null;
    reason: string | null;
    requested_by_name: string;
  }>;
  nearExpiryBatches: Array<{
    id: string;
    batch_number: string;
    expiry_date: string;
    quantity_available: string;
    product_name: string;
    warehouse_name: string;
  }>;
  overdueInvoices: Array<{
    id: string;
    invoice_number: string;
    customer_name_snapshot: string;
    due_date: string;
    balance_due: string;
  }>;
}

interface ChartsResponse {
  fromDate: string;
  toDate: string;
  salesTrend: Array<{ date: string; total: string; profit: string; count: number }>;
  purchaseTrend: Array<{ date: string; total: string; count: number }>;
  expenseTrend: Array<{ date: string; total: string }>;
  categoryBreakdown: Array<{ category_name: string; revenue: string }>;
  paymentCollection: Array<{ payment_method: string; total: string; count: number }>;
}

const PRESETS: Array<{ value: DatePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'prev_month', label: 'Previous Month' },
  { value: 'current_fy', label: 'Current FY' },
  { value: 'custom', label: 'Custom' },
];

export function DashboardPage() {
  const { activeOrg, hasPermission } = useAuth();
  const currency = activeOrg?.currency || 'INR';

  const [preset, setPreset] = useState<DatePreset>('this_month');
  const today = new Date().toISOString().slice(0, 10);
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [txTab, setTxTab] = useState<'sales' | 'purchases'>('sales');

  const queryParams =
    preset === 'custom'
      ? `fromDate=${fromDate}&toDate=${toDate}`
      : `preset=${preset}`;

  const summaryQ = useQuery({
    queryKey: ['dashboard-summary', activeOrg?.organizationId, preset, fromDate, toDate],
    queryFn: () => apiClient.get<DashboardSummary>(`/dashboard/summary?${queryParams}`),
  });

  const activityQ = useQuery({
    queryKey: ['dashboard-activity', activeOrg?.organizationId, preset, fromDate, toDate],
    queryFn: () => apiClient.get<RecentActivityData>(`/dashboard/recent-activity?${queryParams}`),
  });

  const chartsQ = useQuery({
    queryKey: ['dashboard-charts', activeOrg?.organizationId, preset, fromDate, toDate],
    queryFn: () => apiClient.get<ChartsResponse>(`/dashboard/sales-chart?${queryParams}`),
  });

  const isOwner = Boolean(activeOrg?.isOwner);
  const canViewFinancials = isOwner || hasPermission('reports:view');
  const canViewSales = isOwner || hasPermission('sales:view') || hasPermission('reports:view');
  const canViewPurchases = isOwner || hasPermission('purchases:manage') || hasPermission('reports:view');
  const canViewExpenses = isOwner || hasPermission('expenses:manage') || hasPermission('reports:view');
  const canViewApprovals = isOwner || hasPermission('approvals:manage');

  const s = summaryQ.data;
  const act = activityQ.data;
  const charts = chartsQ.data;

  // Merge date series for grouped SVG chart
  const dateMap = new Map<string, { date: string; sales: number; purchases: number; expenses: number }>();
  for (const pt of charts?.salesTrend ?? []) {
    dateMap.set(pt.date, {
      date: pt.date,
      sales: Number(pt.total),
      purchases: 0,
      expenses: 0,
    });
  }
  for (const pt of charts?.purchaseTrend ?? []) {
    const existing = dateMap.get(pt.date) ?? { date: pt.date, sales: 0, purchases: 0, expenses: 0 };
    existing.purchases = Number(pt.total);
    dateMap.set(pt.date, existing);
  }
  for (const pt of charts?.expenseTrend ?? []) {
    const existing = dateMap.get(pt.date) ?? { date: pt.date, sales: 0, purchases: 0, expenses: 0 };
    existing.expenses = Number(pt.total);
    dateMap.set(pt.date, existing);
  }
  const mergedSeries = Array.from(dateMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14);

  const maxTrendVal = Math.max(
    ...mergedSeries.flatMap((d) => [d.sales, d.purchases, d.expenses]),
    1,
  );

  const catBreakdown = charts?.categoryBreakdown ?? [];
  const maxCatVal = Math.max(...catBreakdown.map((c) => Number(c.revenue)), 1);

  return (
    <div className="space-y-5">
      <PageHeader
        title={canViewFinancials ? 'Business Operations' : 'Employee Workspace'}
        subtitle={
          activeOrg
            ? `${activeOrg.organizationName} • ${s ? `${formatDate(s.dateRange.fromDate)} – ${formatDate(s.dateRange.toDate)}` : 'Overview'}`
            : 'Operational overview'
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-40">
              <Select
                size="sm"
                searchable={false}
                aria-label="Date preset"
                value={preset}
                onChange={(e) => setPreset(e.target.value as DatePreset)}
              >
                {PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
            {preset === 'custom' && (
              <>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-xs text-ink"
                />
                <span className="text-xs text-ink-secondary">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-xs text-ink"
                />
              </>
            )}
          </div>
        }
      />

      {/* Quick Actions Bar */}
      <div className="flex flex-wrap gap-2">
        {hasPermission('sales:create') && (
          <Link
            to="/sales/new"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-brand text-brand-on text-xs font-medium hover:bg-brand-hover transition-colors"
          >
            <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Create Invoice
          </Link>
        )}
        {hasPermission('purchases:manage') && (
          <Link
            to="/purchases/new"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line-strong bg-surface text-ink text-xs font-medium hover:bg-surface-subtle transition-colors"
          >
            <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.75} />
            Purchase Bill
          </Link>
        )}
        {hasPermission('products:create') && (
          <Link
            to="/inventory/products"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line-strong bg-surface text-ink text-xs font-medium hover:bg-surface-subtle transition-colors"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Add Product
          </Link>
        )}
        {hasPermission('expenses:manage') && (
          <Link
            to="/finance/expenses"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line-strong bg-surface text-ink text-xs font-medium hover:bg-surface-subtle transition-colors"
          >
            <Receipt className="h-3.5 w-3.5" strokeWidth={1.75} />
            Log Expense
          </Link>
        )}
        {hasPermission('payments:manage') && (
          <Link
            to="/payments"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line-strong bg-surface text-ink text-xs font-medium hover:bg-surface-subtle transition-colors"
          >
            <Wallet className="h-3.5 w-3.5" strokeWidth={1.75} />
            Record Payment
          </Link>
        )}
      </div>

      {/* Permission-Scoped KPI Summary Cards */}
      {summaryQ.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: canViewFinancials ? 6 : 3 }).map((_, i) => (
            <Card key={i} className="p-4 h-24 bg-surface-subtle" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {canViewSales && (
            <StatCard
              label="Period Sales Revenue"
              value={formatCurrency(s?.monthlySales ?? 0, currency)}
              subtext={`Today: ${formatCurrency(s?.todaySales ?? 0, currency)}`}
              icon={TrendingUp}
            />
          )}
          {canViewSales && (
            <StatCard
              label="Cash Collections Received"
              value={formatCurrency(s?.monthlyCollected ?? 0, currency)}
              subtext={
                canViewPurchases
                  ? `Purchases: ${formatCurrency(s?.rangePurchases ?? 0, currency)}`
                  : 'Authorized billing collections'
              }
              icon={IndianRupee}
              tone="success"
            />
          )}
          {canViewFinancials && (
            <StatCard
              label="Est. Gross Profit"
              value={formatCurrency(s?.grossProfit ?? 0, currency)}
              subtext={`Net after expenses: ${formatCurrency(s?.estimatedOperatingProfit ?? 0, currency)}`}
              icon={ArrowUpRight}
              tone={Number(s?.grossProfit ?? 0) >= 0 ? 'success' : 'error'}
            />
          )}
          <StatCard
            label={canViewFinancials ? 'Inventory Stock Value' : 'Active Inventory Catalog'}
            value={
              canViewFinancials
                ? formatCurrency(s?.currentStockValue ?? 0, currency)
                : `${s?.totalProducts ?? 0} Active Items`
            }
            subtext={`${s?.totalProducts ?? 0} active products • ${s?.lowStockProducts ?? 0} low stock`}
            icon={Package}
            tone={(s?.lowStockProducts ?? 0) > 0 ? 'warning' : 'default'}
          />
          {canViewSales && (
            <StatCard
              label="Receivables & Overdue"
              value={formatCurrency(s?.outstandingReceivables ?? 0, currency)}
              subtext={`${s?.overdueReceivablesCount ?? 0} overdue invoices • ${s?.totalCustomers ?? 0} customers`}
              icon={ArrowDownLeft}
              tone={(s?.overdueReceivablesCount ?? 0) > 0 ? 'warning' : 'default'}
            />
          )}
          {(canViewPurchases || canViewExpenses) && (
            <StatCard
              label={canViewExpenses ? 'Payables & Period Expenses' : 'Payables & Purchases'}
              value={
                canViewPurchases
                  ? formatCurrency(s?.outstandingPayables ?? 0, currency)
                  : formatCurrency(s?.rangeExpenses ?? 0, currency)
              }
              subtext={
                canViewExpenses
                  ? `Expenses: ${formatCurrency(s?.rangeExpenses ?? 0, currency)} • ${s?.pendingApprovalsCount ?? 0} approvals`
                  : `Period purchases: ${formatCurrency(s?.rangePurchases ?? 0, currency)}`
              }
              icon={Receipt}
            />
          )}
        </div>
      )}

      {/* Charts Section (shown only when user has financial/operational chart permissions) */}
      {(canViewSales || canViewFinancials || canViewPurchases || canViewExpenses) && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {canViewFinancials ? 'Sales, Purchases & Expenses Trend' : 'Activity Trend'}
              </h2>
              <p className="text-xs text-ink-secondary">Daily movement over active period</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-ink-secondary">
              {canViewSales && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--color-chart-primary)]" />
                  Sales
                </span>
              )}
              {canViewPurchases && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--color-chart-secondary)]" />
                  Purchases
                </span>
              )}
              {canViewExpenses && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--color-chart-tertiary)]" />
                  Expenses
                </span>
              )}
            </div>
          </div>

          {mergedSeries.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-ink-secondary border border-dashed border-line rounded-md">
              No sales, purchases, or expenses recorded in this date range.
            </div>
          ) : (
            <div className="h-56 overflow-x-auto">
              <div className="min-w-[440px] h-full flex items-end gap-2 pt-4 pb-6 px-1 border-b border-line relative">
                {mergedSeries.map((pt) => {
                  const sPct = Math.max((pt.sales / maxTrendVal) * 100, pt.sales > 0 ? 4 : 0);
                  const pPct = Math.max(
                    (pt.purchases / maxTrendVal) * 100,
                    pt.purchases > 0 ? 4 : 0,
                  );
                  const ePct = Math.max(
                    (pt.expenses / maxTrendVal) * 100,
                    pt.expenses > 0 ? 4 : 0,
                  );
                  return (
                    <div
                      key={pt.date}
                      className="flex-1 h-full flex flex-col items-center justify-end gap-1 group"
                      title={`${pt.date}: Sales ${formatCurrency(pt.sales, currency)} | Purchases ${formatCurrency(pt.purchases, currency)} | Expenses ${formatCurrency(pt.expenses, currency)}`}
                    >
                      <div className="w-full flex items-end justify-center gap-0.5 flex-1">
                        <div
                          className="w-2.5 sm:w-3 rounded-t-sm transition-all bg-[var(--color-chart-primary)]"
                          style={{ height: `${sPct}%` }}
                        />
                        <div
                          className="w-2.5 sm:w-3 rounded-t-sm transition-all bg-[var(--color-chart-secondary)]"
                          style={{ height: `${pPct}%` }}
                        />
                        <div
                          className="w-2.5 sm:w-3 rounded-t-sm transition-all bg-[var(--color-chart-tertiary)]"
                          style={{ height: `${ePct}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-ink-muted whitespace-nowrap">
                        {pt.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-5 flex flex-col justify-between gap-4">
          {canViewFinancials && (
            <div>
              <h2 className="text-sm font-semibold text-ink mb-1">Revenue by Category</h2>
              <p className="text-xs text-ink-secondary mb-3">Top product categories in range</p>
              {catBreakdown.length === 0 ? (
                <p className="text-xs text-ink-secondary py-6 text-center">No category sales yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {catBreakdown.slice(0, 5).map((cat) => {
                    const pct = Math.max((Number(cat.revenue) / maxCatVal) * 100, 4);
                    return (
                      <div key={cat.category_name}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-medium text-ink truncate pr-2">
                            {cat.category_name}
                          </span>
                          <span className="text-ink-secondary shrink-0">
                            {formatCurrency(cat.revenue, currency)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-surface-subtle overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--color-chart-primary)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {canViewSales && (
            <div className={canViewFinancials ? 'pt-3 border-t border-line' : ''}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary mb-2">
                Payment Collections Mix
              </h3>
              {(charts?.paymentCollection ?? []).length === 0 ? (
                <p className="text-xs text-ink-muted">No incoming payments in range.</p>
              ) : (
                <div className="space-y-1.5">
                  {charts?.paymentCollection.map((pm) => (
                    <div key={pm.payment_method} className="flex items-center justify-between text-xs">
                      <span className="capitalize text-ink-secondary">
                        {pm.payment_method.replace(/_/g, ' ')} ({pm.count})
                      </span>
                      <span className="font-medium text-ink">
                        {formatCurrency(pm.total, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
      )}

      {/* Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Panel 1: Recent Invoices & Purchases */}
        {(canViewSales || canViewPurchases) && (
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3 gap-2">
            <div className="flex items-center gap-2">
              {canViewSales && (
                <button
                  type="button"
                  onClick={() => setTxTab('sales')}
                  className={`px-2.5 py-1 rounded text-xs font-medium border ${
                    txTab === 'sales'
                      ? 'bg-brand text-brand-on border-brand'
                      : 'bg-surface text-ink-secondary border-line'
                  }`}
                >
                  Recent Invoices
                </button>
              )}
              {canViewPurchases && (
                <button
                  type="button"
                  onClick={() => setTxTab('purchases')}
                  className={`px-2.5 py-1 rounded text-xs font-medium border ${
                    (!canViewSales || txTab === 'purchases')
                      ? 'bg-brand text-brand-on border-brand'
                      : 'bg-surface text-ink-secondary border-line'
                  }`}
                >
                  Recent Purchases
                </button>
              )}
            </div>
            <Link
              to={(canViewSales && txTab === 'sales') ? '/sales/invoices' : '/purchases'}
              className="text-xs font-medium text-brand hover:underline"
            >
              View all
            </Link>
          </div>

          {(canViewSales && txTab === 'sales') ? (
            (act?.recentSales ?? []).length === 0 ? (
              <p className="text-xs text-ink-secondary py-6 text-center">No invoices in period.</p>
            ) : (
              <div className="divide-y divide-line">
                {act?.recentSales.map((inv) => (
                  <Link
                    key={inv.id}
                    to={`/sales/invoices/${inv.id}`}
                    className="py-2.5 flex items-center justify-between hover:bg-surface-subtle/60 px-2 rounded -mx-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">
                        {inv.invoice_number} | {inv.customer_name_snapshot}
                      </p>
                      <p className="text-xs text-ink-secondary">{formatDate(inv.invoice_date)}</p>
                    </div>
                    <div className="text-right shrink-0 ml-3">
                      <p className="text-sm font-semibold text-ink">
                        {formatCurrency(inv.grand_total, currency)}
                      </p>
                      <StatusBadge status={inv.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )
          ) : (act?.recentPurchases ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">No purchases in period.</p>
          ) : (
            <div className="divide-y divide-line">
              {act?.recentPurchases.map((pur) => (
                <Link
                  key={pur.id}
                  to={`/purchases/${pur.id}`}
                  className="py-2.5 flex items-center justify-between hover:bg-surface-subtle/60 px-2 rounded -mx-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">
                      {pur.purchase_number} | {pur.supplier_name_snapshot}
                    </p>
                    <p className="text-xs text-ink-secondary">{formatDate(pur.purchase_date)}</p>
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <p className="text-sm font-semibold text-ink">
                      {formatCurrency(pur.grand_total, currency)}
                    </p>
                    <StatusBadge status={pur.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
        )}

        {/* Panel 2: Low Stock & Expiry Alerts */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-status-warningText" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-ink">Stock &amp; Expiry Alerts</h2>
            </div>
            <Link to="/inventory/stock" className="text-xs font-medium text-brand hover:underline">
              Stock overview
            </Link>
          </div>
          {(act?.lowStockList ?? []).length === 0 && (act?.nearExpiryBatches ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">
              All products are above minimum stock levels and no batches expire within 30 days.
            </p>
          ) : (
            <div className="space-y-3">
              {(act?.lowStockList ?? []).slice(0, 5).map((item) => (
                <Link
                  key={item.id}
                  to={`/inventory/products/${item.id}`}
                  className="flex items-center justify-between text-xs py-1 hover:underline"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">{item.name}</p>
                    <p className="text-ink-muted">SKU: {item.sku}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-semibold text-status-errorText">
                      {formatNumber(item.current_stock)} {item.unit_short_name}
                    </span>
                    <span className="block text-[11px] text-ink-muted">
                      Min: {formatNumber(item.min_stock_level)}
                    </span>
                  </div>
                </Link>
              ))}
              {(act?.nearExpiryBatches ?? []).slice(0, 3).map((b) => (
                <Link
                  key={b.id}
                  to="/inventory/batches"
                  className="flex items-center justify-between text-xs py-1 px-2 rounded bg-status-warningBg/50 text-status-warningText"
                >
                  <span className="truncate font-medium">
                    <CalendarClock className="h-3 w-3 inline mr-1" />
                    {b.product_name} (Batch {b.batch_number})
                  </span>
                  <span className="shrink-0 ml-2">Exp {formatDate(b.expiry_date)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        {/* Panel 3: Pending Approvals & Overdue Receivables */}
        {(canViewApprovals || canViewSales) && (
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-brand" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-ink">Approvals &amp; Overdue Dues</h2>
            </div>
            {canViewApprovals && (
              <Link to="/approvals" className="text-xs font-medium text-brand hover:underline">
                Approvals queue
              </Link>
            )}
          </div>
          {(act?.pendingApprovals ?? []).length === 0 && (act?.overdueInvoices ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">
              No pending approvals or overdue receivables.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {canViewApprovals &&
                act?.pendingApprovals.map((ap) => (
                <Link
                  key={ap.id}
                  to="/approvals"
                  className="p-2.5 rounded border border-line bg-surface-subtle flex items-center justify-between hover:border-brand"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">
                      {ap.reference_number || ap.entity_type} | {ap.requested_by_name}
                    </p>
                    <p className="text-ink-secondary truncate">{ap.reason}</p>
                  </div>
                  <StatusBadge status="pending" />
                </Link>
              ))}
              {canViewSales &&
                act?.overdueInvoices.map((inv) => (
                <Link
                  key={inv.id}
                  to={`/sales/invoices/${inv.id}`}
                  className="py-1.5 flex items-center justify-between border-b border-line last:border-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">
                      {inv.invoice_number} | {inv.customer_name_snapshot}
                    </p>
                    <p className="text-status-errorText">Due {formatDate(inv.due_date)}</p>
                  </div>
                  <span className="font-semibold text-ink shrink-0">
                    {formatCurrency(inv.balance_due, currency)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>
        )}

        {/* Panel 4: Top Selling Products */}
        {canViewFinancials && (
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-ink">Top Selling Products</h2>
            <Link to="/reports/sales" className="text-xs font-medium text-brand hover:underline">
              Product report
            </Link>
          </div>
          {(act?.topSellingProducts ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">No sales recorded in period.</p>
          ) : (
            <div className="divide-y divide-line">
              {act?.topSellingProducts.map((p) => (
                <Link
                  key={p.product_id}
                  to={`/inventory/products/${p.product_id}`}
                  className="py-2 flex items-center justify-between text-xs hover:bg-surface-subtle/60 px-2 rounded -mx-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{p.product_name}</p>
                    <p className="text-ink-muted">
                      SKU: {p.sku} • {formatNumber(p.total_quantity)} sold
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-ink shrink-0 ml-3">
                    {formatCurrency(p.total_revenue, currency)}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>
        )}
      </div>
    </div>
  );
}
