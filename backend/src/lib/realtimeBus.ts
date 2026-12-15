export type RealtimeEntity =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'categories'
  | 'units'
  | 'warehouses'
  | 'inventories'
  | 'invoices'
  | 'quotations'
  | 'salesOrders'
  | 'creditNotes'
  | 'salesReturns'
  | 'purchases'
  | 'purchaseOrders'
  | 'expenses'
  | 'transfers'
  | 'businesses'
  | 'payments'
  | 'settings';

export type RealtimeAction = 'created' | 'updated' | 'deleted';

export interface RealtimeEventPayload {
  entity: RealtimeEntity;
  action: RealtimeAction;
  businessId: string;
  timestamp: string;
}

type RealtimeListener = (event: RealtimeEventPayload) => void;

class RealtimeBus {
  private readonly listenersByOrg = new Map<string, Set<RealtimeListener>>();

  subscribe(organizationId: string, listener: RealtimeListener): () => void {
    let set = this.listenersByOrg.get(organizationId);
    if (!set) {
      set = new Set();
      this.listenersByOrg.set(organizationId, set);
    }
    set.add(listener);

    return () => {
      const current = this.listenersByOrg.get(organizationId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listenersByOrg.delete(organizationId);
      }
    };
  }

  emit(
    organizationId: string,
    entity: RealtimeEntity,
    action: RealtimeAction = 'updated',
  ): void {
    const listeners = this.listenersByOrg.get(organizationId);
    if (!listeners || listeners.size === 0) return;

    const payload: RealtimeEventPayload = {
      entity,
      action,
      businessId: organizationId,
      timestamp: new Date().toISOString(),
    };

    for (const listener of listeners) {
      try {
        listener(payload);
      } catch {
        // Ignore isolated subscriber callback failures
      }
    }
  }

  listenerCount(organizationId: string): number {
    return this.listenersByOrg.get(organizationId)?.size ?? 0;
  }
}

export const realtimeBus = new RealtimeBus();
