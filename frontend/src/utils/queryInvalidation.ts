import type { QueryClient } from '@tanstack/react-query';

export type QuickEntityType =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'categories'
  | 'units'
  | 'warehouses';

/**
 * Invalidate every React Query cache entry associated with a master entity
 * (across list pages, billing selectors, purchase selectors, and ledgers).
 */
export function invalidateEntityQueries(qc: QueryClient, entity: QuickEntityType): void {
  qc.invalidateQueries({
    predicate: (query) => {
      const head = String(query.queryKey[0] ?? '');
      if (head === entity || head.startsWith(`${entity}-`)) return true;
      if (entity === 'customers' && head === 'ledger-customers') return true;
      if (entity === 'suppliers' && head === 'ledger-suppliers') return true;
      return false;
    },
  });
}

/**
 * Optimistically include recently inline-created records until background refetch resolves.
 */
export function mergeCreated<T extends { id: string }>(items: T[] | undefined, extras: T[]): T[] {
  const base = items ?? [];
  if (extras.length === 0) return base;
  const seen = new Set(base.map((x) => x.id));
  const missing = extras.filter((x) => !seen.has(x.id));
  return missing.length > 0 ? [...base, ...missing] : base;
}
