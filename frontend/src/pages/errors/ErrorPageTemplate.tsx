import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '../../components/ui/Card';

export function ErrorPageTemplate({
  code,
  title,
  description,
  icon: Icon,
  actions,
}: {
  code: string;
  title: string;
  description: string;
  icon: LucideIcon;
  actions: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-surface-bg flex items-center justify-center p-4">
      <Card className="max-w-md w-full p-8 text-center">
        <div className="mx-auto w-12 h-12 rounded-md bg-brand-light text-brand flex items-center justify-center mb-4">
          <Icon className="h-6 w-6" strokeWidth={1.75} />
        </div>
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">{code}</p>
        <h1 className="text-xl font-semibold text-ink mt-1">{title}</h1>
        <p className="text-sm text-ink-secondary mt-2 leading-relaxed">{description}</p>
        <div className="mt-6 flex items-center justify-center gap-2.5 flex-wrap">{actions}</div>
      </Card>
    </div>
  );
}
