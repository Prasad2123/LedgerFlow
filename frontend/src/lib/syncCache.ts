import type { QueryClient } from '@tanstack/react-query';
import { matchesEntityQueryKey, type EntityRootKey } from './queryKeys';

export type SyncEntity = EntityRootKey;

export const REALTIME_BROADCAST_CHANNEL = 'ledgerflow-realtime-sync';

export interface CrossTabSyncMessage {
  type: 'ENTITY_SYNC';
  entity: SyncEntity;
  businessId?: string | null;
}

const DEPENDENT_ENTITIES: Partial<Record<SyncEntity, readonly SyncEntity[]>> = {
  products: ['inventories', 'dashboard', 'reports'],
  warehouses: ['products', 'inventories', 'businesses', 'dashboard', 'reports'],
  inventories: ['products', 'warehouses', 'dashboard', 'reports'],
  invoices: ['products', 'inventories', 'customers', 'payments', 'dashboard', 'reports'],
  salesReturns: ['invoices', 'creditNotes', 'products', 'inventories', 'customers', 'dashboard', 'reports'],
  creditNotes: ['invoices', 'customers', 'payments', 'dashboard', 'reports'],
  purchases: ['products', 'inventories', 'suppliers', 'payments', 'dashboard', 'reports'],
  purchaseOrders: ['products', 'inventories', 'suppliers', 'purchases', 'dashboard', 'reports'],
  transfers: ['products', 'inventories', 'warehouses', 'dashboard', 'reports'],
  expenses: ['dashboard', 'reports'],
  quotations: ['salesOrders', 'invoices', 'dashboard'],
  salesOrders: ['invoices', 'products', 'inventories', 'dashboard', 'reports'],
  payments: ['invoices', 'purchases', 'customers', 'suppliers', 'dashboard', 'reports'],
  customers: ['dashboard', 'reports'],
  suppliers: ['dashboard', 'reports'],
  categories: ['products'],
  units: ['products'],
  businesses: ['warehouses', 'inventories', 'settings', 'dashboard'],
};

let sharedChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(REALTIME_BROADCAST_CHANNEL);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function broadcastEntitySync(
  entity: SyncEntity,
  businessId?: string | null,
): void {
  const ch = getBroadcastChannel();
  if (!ch) return;
  try {
    const msg: CrossTabSyncMessage = { type: 'ENTITY_SYNC', entity, businessId };
    ch.postMessage(msg);
  } catch {
    // Ignore closed-channel edge cases during teardown
  }
}

export function resolveSyncTargets(entity: SyncEntity): SyncEntity[] {
  const deps = DEPENDENT_ENTITIES[entity] ?? [];
  return Array.from(new Set<SyncEntity>([entity, ...deps]));
}

export interface SyncEntityOptions {
  broadcast?: boolean;
  businessId?: string | null;
}

/**
 * Invalidate matching entity queries + dependent cascades across active & background
 * subscribers (refetchType: 'all') and broadcast to sibling browser tabs.
 */
export function syncEntity(
  qc: QueryClient,
  entity: SyncEntity,
  options: SyncEntityOptions = {},
): void {
  const targets = resolveSyncTargets(entity);

  void qc.invalidateQueries({
    predicate: (query) => targets.some((target) => matchesEntityQueryKey(query.queryKey, target)),
    refetchType: 'all',
  });

  if (options.broadcast !== false) {
    broadcastEntitySync(entity, options.businessId);
  }
}
