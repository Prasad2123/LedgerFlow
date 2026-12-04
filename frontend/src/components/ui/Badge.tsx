import React from 'react';
export { StatusBadge } from './Card';

export type BadgeVariant = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-surface-subtle text-ink-secondary border-line',
  info: 'bg-brand-light text-brand border-line',
  success: 'bg-status-successBg text-status-successText border-status-successBorder',
  warning: 'bg-status-warningBg text-status-warningText border-status-warningBorder',
  danger: 'bg-status-errorBg text-status-errorText border-status-errorBorder',
};

export function Badge({
  children,
  variant = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
