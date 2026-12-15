import type { ReactNode } from 'react';
import { BarChart3 } from 'lucide-react';
import { Card } from '../ui/Card';

export const ENTERPRISE_CHART_PALETTE = [
  '#0F2942', // Deep Navy
  '#0D9488', // Teal
  '#D97706', // Amber
  '#DC2626', // Coral
  '#64748B', // Slate
  '#2563EB', // Enterprise Blue
] as const;

export const CHART_COLORS = {
  navy: '#0F2942',
  teal: '#0D9488',
  amber: '#D97706',
  coral: '#DC2626',
  slate: '#64748B',
  gridStroke: 'var(--line, #E2E8F0)',
  axisTick: 'var(--ink-secondary, #64748B)',
};

export function formatInrTooltip(val: unknown): string {
  const num = Number(val ?? 0);
  if (Number.isNaN(num)) return '₹0';
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}

export function ChartCard({
  title,
  subtitle,
  periodBadge,
  isLoading = false,
  isEmpty = false,
  emptyMessage = 'No data for this period',
  action,
  heightClass = 'h-72',
  children,
}: {
  title: string;
  subtitle?: string;
  periodBadge?: string;
  isLoading?: boolean;
  isEmpty?: boolean;
  emptyMessage?: string;
  action?: ReactNode;
  heightClass?: string;
  children: ReactNode;
}) {
  return (
    <Card className="p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm sm:text-base font-semibold text-ink">{title}</h3>
            {periodBadge && (
              <span className="px-2 py-0.5 rounded bg-surface-subtle border border-line text-[11px] font-medium text-ink-secondary">
                {periodBadge}
              </span>
            )}
          </div>
          {subtitle && <p className="text-xs text-ink-secondary mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      {isLoading ? (
        <div className={`${heightClass} w-full rounded-md bg-surface-subtle border border-line`} />
      ) : isEmpty ? (
        <div
          className={`${heightClass} w-full rounded-lg border border-dashed border-line flex flex-col items-center justify-center gap-2 text-ink-secondary`}
        >
          <BarChart3 className="h-6 w-6 text-ink-muted" />
          <p className="text-xs font-medium">{emptyMessage}</p>
        </div>
      ) : (
        <div className={`${heightClass} w-full min-w-0`}>{children}</div>
      )}
    </Card>
  );
}

export function EnterpriseChartTooltip({
  active,
  payload,
  label,
  valueSuffix = '',
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string;
  valueSuffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="bg-surface border border-line rounded-lg px-3 py-2 shadow-modal text-xs space-y-1">
      {label && <p className="font-semibold text-ink border-b border-line pb-1 mb-1">{label}</p>}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-secondary">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || CHART_COLORS.teal }}
            />
            <span>{entry.name}</span>
          </span>
          <span className="font-semibold text-ink font-mono">
            {valueSuffix === '%'
              ? `${Number(entry.value ?? 0).toFixed(1)}%`
              : formatInrTooltip(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}
