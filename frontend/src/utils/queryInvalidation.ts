import type { QueryClient } from '@tanstack/react-query';
import { syncEntity, type SyncEntity } from '../lib/syncCache';

export type QuickEntityType =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'categories'
  | 'units'
  | 'warehouses';

/**
 * Invalidate every React Query cache entry associated with a master entity
 * (across list pages, billing selectors, purchase selectors, ledgers, and sibling tabs).
 */
export function invalidateEntityQueries(
  qc: QueryClient,
  entity: QuickEntityType | SyncEntity,
  businessId?: string | null,
): void {
  syncEntity(qc, entity, { businessId });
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
