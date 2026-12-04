import React from 'react';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  isLoading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-md whitespace-nowrap transition-colors focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-50 disabled:cursor-not-allowed';

  const variants = {
    primary: 'bg-brand text-brand-on hover:bg-brand-hover border border-brand',
    secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-subtle',
    danger:
      'bg-status-errorBg text-status-errorText border border-status-errorBorder hover:opacity-90',
    ghost: 'bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink border border-transparent',
  };

  const sizes = {
    sm: 'h-9 px-3.5 text-xs sm:text-sm',
    md: 'h-10 px-4 text-sm',
  };

  return (
    <button
      disabled={disabled || isLoading}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {isLoading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
      {children}
    </button>
  );
}
