import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { LedgerFlowLogo } from '../components/ui/Logo';
import { useTheme } from '../providers/ThemeProvider';
import { usePageSeo } from '../utils/seo';

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  usePageSeo({
    title: 'LedgerFlow',
    noindex: true,
  });

  return (
    <div className="min-h-screen bg-surface-bg flex flex-col items-center justify-center p-4 sm:p-6 relative">
      <div className="w-full max-w-md flex items-center justify-between mb-6">
        <Link to="/" className="hover:opacity-90 transition-opacity">
          <LedgerFlowLogo size="md" showText subtitle="Inventory & Billing" />
        </Link>

        <button
          type="button"
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          aria-label={resolvedTheme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          className="h-9 px-3 rounded-md border border-line bg-surface text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-subtle inline-flex items-center gap-1.5 shadow-card transition-colors"
        >
          {resolvedTheme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Light</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Dark</span>
            </>
          )}
        </button>
      </div>

      <div className="w-full max-w-md">
        <Card className="p-6 sm:p-7">
          <h1 className="text-lg font-semibold text-ink">{title}</h1>
          {subtitle && <p className="text-sm text-ink-secondary mt-1">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </Card>
      </div>
    </div>
  );
}
