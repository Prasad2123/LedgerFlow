import React from 'react';
import type { LucideIcon } from 'lucide-react';

export function Card({
  children,
  className = '',
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-surface border border-line rounded-lg shadow-card ${className}`}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: LucideIcon;
  tone?: 'default' | 'warning' | 'success' | 'error';
}) {
  const iconTone = {
    default: 'bg-brand-light text-brand',
    warning: 'bg-status-warningBg text-status-warningText',
    success: 'bg-status-successBg text-status-successText',
    error: 'bg-status-errorBg text-status-errorText',
  }[tone];

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs sm:text-[13px] font-medium text-ink-secondary truncate">{label}</p>
          <p className="text-xl sm:text-2xl font-semibold text-ink mt-1 truncate">{value}</p>
          {subtext && <p className="text-xs text-ink-muted mt-1 truncate">{subtext}</p>}
        </div>
        <div className={`p-2 rounded-md shrink-0 ${iconTone}`}>
          <Icon className="h-4 w-4" strokeWidth={1.75} />
        </div>
      </div>
    </Card>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  let classes = 'bg-surface-subtle text-ink-secondary border-line';

  if (
    [
      'active',
      'paid',
      'received',
      'finalized',
      'incoming',
      'approved',
      'applied',
      'fulfilled',
      'accepted',
      'converted',
      'completed',
      'confirmed',
    ].includes(normalized)
  ) {
    classes = 'bg-status-successBg text-status-successText border-status-successBorder';
  } else if (
    [
      'partially_paid',
      'partially_received',
      'partially_fulfilled',
      'partially_applied',
      'draft',
      'pending',
      'pending_approval',
      'submitted',
      'in_transit',
      'dispatched',
      'ordered',
      'sent',
      'issued',
      'open',
      'low_stock',
      'warning',
    ].includes(normalized)
  ) {
    classes = 'bg-status-warningBg text-status-warningText border-status-warningBorder';
  } else if (
    ['cancelled', 'archived', 'rejected', 'expired', 'error', 'outgoing', 'inactive'].includes(
      normalized,
    )
  ) {
    classes = 'bg-status-errorBg text-status-errorText border-status-errorBorder';
  }

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border capitalize ${classes}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-ink">{title}</h1>
        {subtitle && <p className="text-sm text-ink-secondary mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}
