import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  REALTIME_BROADCAST_CHANNEL,
  syncEntity,
  type CrossTabSyncMessage,
  type SyncEntity,
} from '../lib/syncCache';
import { getApiBaseUrl } from '../services/apiClient';

const SSE_DEBOUNCE_MS = 150;

export function useRealtimeSync(activeBusinessId?: string | null, enabled = true): void {
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled || !activeBusinessId) return;

    const pendingEntities = new Set<SyncEntity>();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleSync = (entity: SyncEntity) => {
      pendingEntities.add(entity);
      if (debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        const batch = Array.from(pendingEntities);
        pendingEntities.clear();
        for (const item of batch) {
          syncEntity(qc, item, { broadcast: false, businessId: activeBusinessId });
        }
      }, SSE_DEBOUNCE_MS);
    };

    // 1. Cross-Tab BroadcastChannel listener (zero-latency same-browser tab sync)
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(REALTIME_BROADCAST_CHANNEL);
        bc.onmessage = (ev: MessageEvent<CrossTabSyncMessage>) => {
          const msg = ev.data;
          if (!msg || msg.type !== 'ENTITY_SYNC') return;
          if (
            msg.businessId &&
            msg.businessId !== activeBusinessId &&
            msg.entity !== 'businesses'
          ) {
            return;
          }
          scheduleSync(msg.entity);
        };
      } catch {
        bc = null;
      }
    }

    // 2. Multi-user Server-Sent Events (SSE) subscription scoped strictly to activeBusinessId
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        const base = getApiBaseUrl().replace(/\/+$/, '');
        const url = `${base}/realtime/events?businessId=${encodeURIComponent(activeBusinessId)}`;
        es = new EventSource(url, { withCredentials: true });
        es.addEventListener('entity_sync', (ev: MessageEvent<string>) => {
          try {
            const parsed = JSON.parse(ev.data) as {
              entity?: SyncEntity;
              businessId?: string;
            };
            if (!parsed.entity) return;
            if (parsed.businessId && parsed.businessId !== activeBusinessId) return;
            scheduleSync(parsed.entity);
          } catch {
            // Ignore malformed SSE payload
          }
        });
      } catch {
        es = null;
      }
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (bc) {
        try {
          bc.close();
        } catch {
          // Ignore close error
        }
      }
      if (es) {
        es.close();
      }
    };
  }, [qc, activeBusinessId, enabled]);
}
