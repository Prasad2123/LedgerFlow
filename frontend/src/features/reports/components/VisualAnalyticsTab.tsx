import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  IndianRupee,
  Lightbulb,
  PackageCheck,
  Receipt,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import {
  CHART_COLORS,
  ChartCard,
  ENTERPRISE_CHART_PALETTE,
  EnterpriseChartTooltip,
  formatInrTooltip,
} from '../../../components/charts/ChartCard';
import { useAuth } from '../../../providers/AuthProvider';
import { apiClient } from '../../../services/apiClient';
import { formatCurrency, todayIso } from '../../../utils/format';

export type AnalyticsRange = '7d' | '30d' | '90d' | 'fy' | 'custom';

interface AnalyticsPayload {
  dateRange: { range: AnalyticsRange; fromDate: string; toDate: string };
  kpis: {
    totalRevenue: string;
    grossRevenue: string;
    totalPurchases: string;
    totalExpenses: string;
    netProfit: string;
    profitMarginPct: number;
    receivables: string;
    inventoryValuation: string;
    revenueChangePct: number;
    purchasesChangePct: number;
    expensesChangePct: number;
    netProfitChangePct: number;
    profitMarginDeltaPct: number;
  };
  trend: Array<{
    period: string;
    revenue: number;
    expenses: number;
    netProfit: number;
    collections: number;
  }>;
  topProducts: Array<{
    productId: string;
    name: string;
    sku: string;
    unitsSold: number;
    revenue: number;
  }>;
  slowMovingProducts: Array<{
    productId: string;
    name: string;
    sku: string;
    stock: number;
    stockValue: number;
    unitsSold: number;
  }>;
  expenseByCategory: Array<{ category: string; amount: number; percentage: number }>;
  gstSplit: {
    gstSales: number;
    nonGstSales: number;
    cgst: number;
    sgst: number;
    igst: number;
  };
  receivablesAgeing: {
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
  };
  stockByCategory: Array<{ category: string; stockValue: number; skuCount: number }>;
  decisions: Array<{
    id: string;
    severity: 'high' | 'medium' | 'positive';
    category: string;
    title: string;
    insight: string;
    suggestedAction: string;
    actionRoute: string;
  }>;
}

const RANGE_PILLS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: '90d', label: 'This Quarter' },
  { id: 'fy', label: 'This FY' },
  { id: 'custom', label: 'Custom' },
];

function TrendPill({ pct, invertColors = false }: { pct: number; invertColors?: boolean }) {
  const isPositive = pct >= 0;
  const good = invertColors ? !isPositive : isPositive;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded ${
        good
          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          : 'bg-red-500/10 text-red-600 dark:text-red-400'
      }`}
    >
      {isPositive ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

export function VisualAnalyticsTab() {
  const { activeOrg } = useAuth();
  const navigate = useNavigate();
  const currency = activeOrg?.currency || 'INR';

  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [customStart, setCustomStart] = useState(`${todayIso().slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(todayIso());

  const analyticsQ = useQuery({
    queryKey: ['business-analytics', activeOrg?.organizationId, range, customStart, customEnd],
    queryFn: () => {
      const params = new URLSearchParams({ range });
      if (range === 'custom') {
        params.set('startDate', customStart);
        params.set('endDate', customEnd);
      }
      return apiClient.get<AnalyticsPayload>(`/reports/analytics?${params.toString()}`);
    },
  });

  const d = analyticsQ.data;
  const periodLabel = d ? `${d.dateRange.fromDate} → ${d.dateRange.toDate}` : 'Selected Period';

  const ageingChartData = d
    ? [
        { bucket: '0-30d', amount: d.receivablesAgeing.current, color: CHART_COLORS.teal },
        { bucket: '31-60d', amount: d.receivablesAgeing.days30, color: CHART_COLORS.amber },
        { bucket: '61-90d', amount: d.receivablesAgeing.days60, color: '#EA580C' },
        { bucket: '90+d', amount: d.receivablesAgeing.days90Plus, color: CHART_COLORS.coral },
      ]
    : [];

  const ageingHasData = ageingChartData.some((b) => b.amount > 0);

  const gstDonutData = d
    ? [
        { name: 'GST Sales', value: d.gstSplit.gstSales, color: CHART_COLORS.navy },
        { name: 'Non-GST / Exempt', value: d.gstSplit.nonGstSales, color: CHART_COLORS.teal },
      ].filter((g) => g.value > 0)
    : [];

  return (
    <div className="space-y-6">
      {/* Quick Date Range Selector */}
      <Card className="p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_PILLS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setRange(p.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                range === p.id
                  ? 'bg-brand text-brand-on'
                  : 'bg-surface-subtle text-ink-secondary hover:text-ink border border-line'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {range === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink"
            />
            <span className="text-ink-secondary">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink"
            />
          </div>
        ) : (
          <span className="text-xs text-ink-secondary">{periodLabel}</span>
        )}
      </Card>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Total Revenue</span>
            <IndianRupee className="h-4 w-4 text-brand" />
          </div>
          <div className="text-xl font-bold text-ink">
            {formatCurrency(d?.kpis.totalRevenue ?? 0, currency)}
          </div>
          {d && <TrendPill pct={d.kpis.revenueChangePct} />}
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Net Profit &amp; Margin</span>
            {Number(d?.kpis.netProfit ?? 0) >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-red-600" />
            )}
          </div>
          <div className="text-xl font-bold text-ink">
            {formatCurrency(d?.kpis.netProfit ?? 0, currency)}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink-secondary">
              {d?.kpis.profitMarginPct ?? 0}% Margin
            </span>
            {d && <TrendPill pct={d.kpis.netProfitChangePct} />}
          </div>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Total Expenses</span>
            <Receipt className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-xl font-bold text-ink">
            {formatCurrency(d?.kpis.totalExpenses ?? 0, currency)}
          </div>
          {d && <TrendPill pct={d.kpis.expensesChangePct} invertColors />}
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Pending Receivables</span>
            <Wallet className="h-4 w-4 text-brand" />
          </div>
          <div className="text-xl font-bold text-ink">
            {formatCurrency(d?.kpis.receivables ?? 0, currency)}
          </div>
          <span className="text-[11px] text-ink-secondary">Unpaid finalized invoices</span>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Stock Valuation</span>
            <PackageCheck className="h-4 w-4 text-teal-600" />
          </div>
          <div className="text-xl font-bold text-ink">
            {formatCurrency(d?.kpis.inventoryValuation ?? 0, currency)}
          </div>
          <span className="text-[11px] text-ink-secondary">Cost basis on hand</span>
        </Card>
      </div>

      {/* Smart Business Decisions Panel */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-brand-light text-brand flex items-center justify-center shrink-0">
              <Lightbulb className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-ink">
                Smart Business Decisions
              </h2>
              <p className="text-xs text-ink-secondary">
                Automated insights generated from live stock, receivables, expenses &amp; product margins
              </p>
            </div>
          </div>
          <Badge variant="info">{d?.decisions.length ?? 0} Active Insights</Badge>
        </div>

        {!d || d.decisions.length === 0 ? (
          <p className="text-xs text-ink-secondary py-2">
            Operations look balanced for this period. New recommendations appear automatically when stock runs low, receivables age past 30 days, or costs spike.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {d.decisions.map((dec) => {
              const sevBadge =
                dec.severity === 'high'
                  ? { label: 'Action Needed', variant: 'danger' as const, icon: AlertTriangle }
                  : dec.severity === 'medium'
                    ? { label: 'Watch', variant: 'warning' as const, icon: Lightbulb }
                    : { label: 'Growth Opportunity', variant: 'success' as const, icon: Sparkles };
              const SevIcon = sevBadge.icon;
              return (
                <div
                  key={dec.id}
                  className="p-4 rounded-lg border border-line bg-surface-subtle/40 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant={sevBadge.variant}>
                        <SevIcon className="h-3 w-3 mr-1 inline" />
                        {sevBadge.label}
                      </Badge>
                      <span className="text-[11px] font-medium text-ink-muted">{dec.category}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink">{dec.title}</h3>
                    <p className="text-xs text-ink-secondary leading-relaxed">{dec.insight}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(dec.actionRoute)}
                    className="w-full justify-between"
                  >
                    <span>{dec.suggestedAction}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 2-Column Responsive Interactive Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. Revenue vs Expenses vs Net Profit Trend */}
        <ChartCard
          title="Revenue vs. Expenses vs. Net Profit"
          subtitle="Track sales performance against operating costs over time"
          periodBadge={periodLabel}
          isLoading={analyticsQ.isLoading}
          isEmpty={!d || d.trend.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={d?.trend ?? []} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.gridStroke} vertical={false} />
              <XAxis dataKey="period" tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }} />
              <YAxis
                tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
                width={54}
              />
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area
                type="monotone"
                dataKey="revenue"
                name="Revenue"
                stroke={CHART_COLORS.navy}
                fill={CHART_COLORS.navy}
                fillOpacity={0.14}
                strokeWidth={2}
              />
              <Bar dataKey="expenses" name="Expenses" fill={CHART_COLORS.amber} radius={[4, 4, 0, 0]} maxBarSize={24} />
              <Line
                type="monotone"
                dataKey="netProfit"
                name="Net Profit"
                stroke={CHART_COLORS.teal}
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartCard>

        {/* 2. Expense Breakdown by Category */}
        <ChartCard
          title="Expense Breakdown by Category"
          subtitle={`Total operating spend: ${formatCurrency(d?.kpis.totalExpenses ?? 0, currency)}`}
          periodBadge={periodLabel}
          isLoading={analyticsQ.isLoading}
          isEmpty={!d || d.expenseByCategory.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={d?.expenseByCategory ?? []}
                dataKey="amount"
                nameKey="category"
                cx="50%"
                cy="50%"
                innerRadius={56}
                outerRadius={88}
                paddingAngle={2}
              >
                {(d?.expenseByCategory ?? []).map((_, idx) => (
                  <Cell
                    key={`exp-${idx}`}
                    fill={ENTERPRISE_CHART_PALETTE[idx % ENTERPRISE_CHART_PALETTE.length]}
                  />
                ))}
              </Pie>
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        {/* 3. Top 5 Selling Products */}
        <ChartCard
          title="Top 5 Selling Products"
          subtitle="Ranked by net revenue in selected window"
          periodBadge={periodLabel}
          isLoading={analyticsQ.isLoading}
          isEmpty={!d || d.topProducts.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={d?.topProducts ?? []}
              layout="vertical"
              margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.gridStroke} horizontal={false} />
              <XAxis
                type="number"
                tickFormatter={(v) => formatInrTooltip(v)}
                tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={120}
                tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
              />
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Bar dataKey="revenue" name="Revenue" fill={CHART_COLORS.teal} radius={[0, 4, 4, 0]} maxBarSize={26} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        {/* 4. Receivables Ageing */}
        <ChartCard
          title="Receivables Ageing (Cash Flow Risk)"
          subtitle="Unpaid customer balances segmented by days overdue"
          periodBadge="Current Snapshot"
          isLoading={analyticsQ.isLoading}
          isEmpty={!ageingHasData}
          action={
            <button
              type="button"
              onClick={() => navigate('/finance/ageing')}
              className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5"
            >
              Open Ageing <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={ageingChartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.gridStroke} vertical={false} />
              <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }} />
              <YAxis
                tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
                width={52}
              />
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Bar dataKey="amount" name="Receivable Balance" radius={[4, 4, 0, 0]} maxBarSize={44}>
                {ageingChartData.map((entry) => (
                  <Cell key={entry.bucket} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        {/* 5. GST vs Non-GST Sales Split */}
        <ChartCard
          title="GST vs. Non-GST Sales Split"
          subtitle={
            d
              ? `CGST ${formatInrTooltip(d.gstSplit.cgst)} · SGST ${formatInrTooltip(d.gstSplit.sgst)} · IGST ${formatInrTooltip(d.gstSplit.igst)}`
              : undefined
          }
          periodBadge={periodLabel}
          isLoading={analyticsQ.isLoading}
          isEmpty={gstDonutData.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={gstDonutData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={56}
                outerRadius={88}
                paddingAngle={2}
              >
                {gstDonutData.map((g) => (
                  <Cell key={g.name} fill={g.color} />
                ))}
              </Pie>
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        {/* 6. Inventory Value by Category */}
        <ChartCard
          title="Inventory Value by Category"
          subtitle="Current stock valuation grouped by product category"
          periodBadge="Current Stock"
          isLoading={analyticsQ.isLoading}
          isEmpty={!d || d.stockByCategory.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={d?.stockByCategory ?? []} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.gridStroke} vertical={false} />
              <XAxis dataKey="category" tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }} />
              <YAxis
                tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
                width={52}
              />
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Bar
                dataKey="stockValue"
                name="Stock Valuation"
                fill={CHART_COLORS.navy}
                radius={[4, 4, 0, 0]}
                maxBarSize={42}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  );
}
