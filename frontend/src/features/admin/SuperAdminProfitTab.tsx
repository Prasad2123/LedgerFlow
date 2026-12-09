import { useQuery } from '@tanstack/react-query';
import { Award, Building2, IndianRupee, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, StatCard } from '../../components/ui/Card';
import {
  CHART_COLORS,
  ChartCard,
  ENTERPRISE_CHART_PALETTE,
  EnterpriseChartTooltip,
  formatInrTooltip,
} from '../../components/charts/ChartCard';
import { apiClient } from '../../services/apiClient';
import { formatCurrency } from '../../utils/format';

interface ProfitSharePayload {
  range: '30d' | '90d' | 'fy' | 'all';
  platformSummary: {
    totalPlatformRevenue: number;
    totalPlatformExpenses: number;
    totalPlatformNetProfit: number;
    avgProfitMargin: number;
    activeOrganizationsCount: number;
  };
  ownerProfitShare: Array<{
    organizationId: string;
    organizationName: string;
    ownerName: string;
    ownerEmail: string;
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
    profitMarginPct: number;
    profitSharePct: number;
  }>;
  monthlyPlatformTrend: Array<{
    month: string;
    totalRevenue: number;
    totalNetProfit: number;
    activeBusinesses: number;
  }>;
}

const ADMIN_RANGES: Array<{ id: '30d' | '90d' | 'fy' | 'all'; label: string }> = [
  { id: '30d', label: 'Last 30 Days' },
  { id: '90d', label: 'Last 90 Days' },
  { id: 'fy', label: 'This FY' },
  { id: 'all', label: 'All Time' },
];

export function SuperAdminProfitTab() {
  const [range, setRange] = useState<'30d' | '90d' | 'fy' | 'all'>('fy');

  const q = useQuery({
    queryKey: ['admin-profit-share', range],
    queryFn: () => apiClient.get<ProfitSharePayload>(`/admin/analytics/profit-share?range=${range}`),
  });

  const data = q.data;
  const topPerformer = data?.ownerProfitShare[0];

  const donutData = useMemo(() => {
    const positive = (data?.ownerProfitShare ?? []).filter((o) => o.netProfit > 0);
    if (positive.length <= 6) {
      return positive.map((o) => ({
        name: o.organizationName,
        value: o.netProfit,
        sharePct: o.profitSharePct,
      }));
    }
    const topFive = positive.slice(0, 5).map((o) => ({
      name: o.organizationName,
      value: o.netProfit,
      sharePct: o.profitSharePct,
    }));
    const othersVal = positive.slice(5).reduce((s, o) => s + o.netProfit, 0);
    const othersPct = positive.slice(5).reduce((s, o) => s + o.profitSharePct, 0);
    return [
      ...topFive,
      { name: 'Others', value: Number(othersVal.toFixed(2)), sharePct: Number(othersPct.toFixed(1)) },
    ];
  }, [data]);

  const topBarData = useMemo(() => {
    return (data?.ownerProfitShare ?? []).slice(0, 8).map((o) => ({
      name: o.organizationName.length > 18 ? `${o.organizationName.slice(0, 16)}…` : o.organizationName,
      totalRevenue: o.totalRevenue,
      netProfit: o.netProfit,
    }));
  }, [data]);

  return (
    <div className="space-y-6">
      {/* Range Controls */}
      <Card className="p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {ADMIN_RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                range === r.id
                  ? 'bg-brand text-brand-on'
                  : 'bg-surface-subtle text-ink-secondary hover:text-ink border border-line'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-ink-secondary">
          Strict Bird’s-Eye Aggregation · {data?.platformSummary.activeOrganizationsCount ?? 0} Active Businesses
        </span>
      </Card>

      {/* Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Platform Revenue"
          value={formatCurrency(data?.platformSummary.totalPlatformRevenue ?? 0, 'INR')}
          subtext="Aggregated net sales across businesses"
          icon={IndianRupee}
        />
        <StatCard
          label="Total Platform Net Profit"
          value={formatCurrency(data?.platformSummary.totalPlatformNetProfit ?? 0, 'INR')}
          subtext={`Costs & Expenses: ${formatCurrency(data?.platformSummary.totalPlatformExpenses ?? 0, 'INR')}`}
          icon={TrendingUp}
        />
        <StatCard
          label="Average Business Margin"
          value={`${data?.platformSummary.avgProfitMargin ?? 0}%`}
          subtext="Weighted platform net margin"
          icon={Building2}
        />
        <StatCard
          label="Top Performing Business"
          value={topPerformer ? topPerformer.organizationName : '—'}
          subtext={
            topPerformer
              ? `${formatCurrency(topPerformer.netProfit, 'INR')} (${topPerformer.profitSharePct}% share)`
              : 'No finalized profit yet'
          }
          icon={Award}
        />
      </div>

      {/* 2-Column Profit-Share Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChartCard
          title="Profit Share Distribution"
          subtitle="Share of positive platform net profit by organization"
          periodBadge={ADMIN_RANGES.find((r) => r.id === range)?.label}
          isLoading={q.isLoading}
          isEmpty={donutData.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={donutData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={56}
                outerRadius={88}
                paddingAngle={2}
              >
                {donutData.map((_, idx) => (
                  <Cell
                    key={`ps-${idx}`}
                    fill={ENTERPRISE_CHART_PALETTE[idx % ENTERPRISE_CHART_PALETTE.length]}
                  />
                ))}
              </Pie>
              <Tooltip content={<EnterpriseChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Top Business Owners by Profit vs. Revenue"
          subtitle="Grouped side-by-side comparison across top organizations"
          periodBadge={ADMIN_RANGES.find((r) => r.id === range)?.label}
          isLoading={q.isLoading}
          isEmpty={topBarData.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={topBarData}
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
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="totalRevenue" name="Revenue" fill={CHART_COLORS.navy} radius={[0, 4, 4, 0]} maxBarSize={14} />
              <Bar dataKey="netProfit" name="Net Profit" fill={CHART_COLORS.teal} radius={[0, 4, 4, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <div className="lg:col-span-2">
          <ChartCard
            title="Platform Monthly Profit Trend"
            subtitle="Aggregate revenue and net profit growth over months"
            periodBadge={ADMIN_RANGES.find((r) => r.id === range)?.label}
            isLoading={q.isLoading}
            isEmpty={!data || data.monthlyPlatformTrend.length === 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.monthlyPlatformTrend ?? []} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fontSize: 11, fill: CHART_COLORS.axisTick }}
                  width={56}
                />
                <Tooltip content={<EnterpriseChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="totalRevenue"
                  name="Total Revenue"
                  stroke={CHART_COLORS.navy}
                  fill={CHART_COLORS.navy}
                  fillOpacity={0.12}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="totalNetProfit"
                  name="Total Net Profit"
                  stroke={CHART_COLORS.teal}
                  fill={CHART_COLORS.teal}
                  fillOpacity={0.22}
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>

      {/* Business Profit-Share Leaderboard */}
      <Card className="overflow-x-auto">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Business Profit-Share Leaderboard</h3>
          <span className="text-xs text-ink-secondary">Ranked by Net Profit</span>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-surface-subtle border-b border-line text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Rank</th>
              <th className="px-4 py-3 font-medium">Business Name</th>
              <th className="px-4 py-3 font-medium">Owner Name</th>
              <th className="px-4 py-3 font-medium text-right">Total Revenue (₹)</th>
              <th className="px-4 py-3 font-medium text-right">Net Profit (₹)</th>
              <th className="px-4 py-3 font-medium text-right">Margin %</th>
              <th className="px-4 py-3 font-medium w-48">Profit Share %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(data?.ownerProfitShare ?? []).map((row, idx) => (
              <tr key={row.organizationId}>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-ink-secondary">
                  #{idx + 1}
                </td>
                <td className="px-4 py-3 font-medium text-ink">{row.organizationName}</td>
                <td className="px-4 py-3 text-xs">
                  <div className="font-medium text-ink">{row.ownerName}</div>
                  <div className="text-ink-secondary">{row.ownerEmail}</div>
                </td>
                <td className="px-4 py-3 text-right">{formatCurrency(row.totalRevenue, 'INR')}</td>
                <td className="px-4 py-3 text-right font-semibold">
                  <span className={row.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}>
                    {formatCurrency(row.netProfit, 'INR')}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">{row.profitMarginPct}%</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${Math.min(100, Math.max(0, row.profitSharePct))}%` }}
                      />
                    </div>
                    <span className="text-xs font-semibold text-ink w-11 text-right">
                      {row.profitSharePct}%
                    </span>
                  </div>
                </td>
              </tr>
            ))}
            {(data?.ownerProfitShare ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                  No business financial totals recorded for this range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
