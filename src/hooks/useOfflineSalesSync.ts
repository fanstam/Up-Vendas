import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OFFLINE_QUEUE_EVENT,
  type PendingOfflineSale,
  readOfflineSalesQueue,
  syncOfflineSales,
} from '../lib/offlinePosQueue';
import { useOnlineStatus } from './useOnlineStatus';

export function useOfflineSalesSync(companyId: string | undefined, onSynced?: (count: number) => void) {
  const isOnline = useOnlineStatus();
  const [queue, setQueue] = useState<PendingOfflineSale[]>(() =>
    companyId ? readOfflineSalesQueue(companyId) : []
  );
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const refreshQueue = useCallback(() => {
    if (!companyId) {
      setQueue([]);
      return;
    }
    setQueue(readOfflineSalesQueue(companyId));
  }, [companyId]);

  const runSync = useCallback(async () => {
    if (!companyId || syncingRef.current) return;
    const current = readOfflineSalesQueue(companyId);
    if (current.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    syncingRef.current = true;
    setSyncing(true);
    setSyncError(null);
    try {
      const result = await syncOfflineSales(companyId);
      refreshQueue();
      if (result.syncedCount > 0) {
        setSyncMessage(
          `${result.syncedCount} venda(s) offline sincronizada(s) com sucesso e estoque atualizado.`
        );
        onSynced?.(result.syncedCount);
      }
      if (result.lastError) {
        setSyncError(result.lastError);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [companyId, onSynced, refreshQueue]);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (!companyId) return;
    const handleQueueEvt = (evt: Event) => {
      const detail = (evt as CustomEvent<{ companyId?: string }>).detail;
      if (!detail?.companyId || detail.companyId === companyId) {
        refreshQueue();
      }
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, handleQueueEvt);
    return () => window.removeEventListener(OFFLINE_QUEUE_EVENT, handleQueueEvt);
  }, [companyId, refreshQueue]);

  useEffect(() => {
    if (isOnline && companyId && queue.length > 0) {
      void runSync();
    }
  }, [isOnline, companyId, queue.length, runSync]);

  return {
    isOnline,
    pendingCount: queue.length,
    pendingSales: queue,
    syncing,
    syncMessage,
    syncError,
    dismissMessage: () => setSyncMessage(null),
    runSync,
    refreshQueue,
  };
}
