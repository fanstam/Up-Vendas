import { ApiError, apiFetch } from './api';
import type { CashRegister, Customer, Product, Sale } from '../types/pos';

export interface OfflineSalePayload {
  client_sale_id: string;
  created_at_offline: string;
  items: Array<{
    product_id: string;
    quantity: number;
    unit_price: number;
  }>;
  discount: number;
  payment_method: string;
  customer_id: string | null;
  notes: string;
  payment_details: Record<string, unknown>;
}

export interface PendingOfflineSale {
  client_sale_id: string;
  company_id: string;
  created_at: string;
  payload: OfflineSalePayload;
  sale_preview: Sale;
  lastError?: string;
}

export interface OfflinePosCache {
  products: Product[];
  customers: Customer[];
  openRegister: CashRegister | null;
  updatedAt: string;
}

export const OFFLINE_QUEUE_EVENT = 'upvendas-offline-queue-updated';

function cacheKey(companyId: string): string {
  return `upvendas_pos_cache_${companyId}`;
}

function queueKey(companyId: string): string {
  return `upvendas_offline_sales_${companyId}`;
}

function notifyQueueUpdated(companyId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT, { detail: { companyId } }));
}

export function readOfflinePosCache(companyId: string): OfflinePosCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(companyId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflinePosCache;
    if (!Array.isArray(parsed.products)) return null;
    return {
      products: parsed.products,
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      openRegister: parsed.openRegister || null,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeOfflinePosCache(
  companyId: string,
  data: Omit<OfflinePosCache, 'updatedAt'>
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: OfflinePosCache = {
      ...data,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(cacheKey(companyId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function readOfflineSalesQueue(companyId: string): PendingOfflineSale[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(queueKey(companyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineSale[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineSalesQueue(companyId: string, queue: PendingOfflineSale[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(queueKey(companyId), JSON.stringify(queue));
    notifyQueueUpdated(companyId);
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function enqueueOfflineSale(companyId: string, entry: PendingOfflineSale): void {
  const current = readOfflineSalesQueue(companyId);
  const exists = current.some((item) => item.client_sale_id === entry.client_sale_id);
  const next = exists ? current : [...current, entry];
  writeOfflineSalesQueue(companyId, next);

  // Deduct stock locally in cache so consecutive offline sales see accurate stock
  const cached = readOfflinePosCache(companyId);
  if (cached) {
    const updatedProducts = cached.products.map((p) => {
      if (p.item_type !== 'product') return p;
      const soldQty = entry.payload.items
        .filter((it) => it.product_id === p.id)
        .reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      if (soldQty <= 0) return p;
      return {
        ...p,
        stock_qty: Math.max(0, Number((p.stock_qty - soldQty).toFixed(3))),
      };
    });
    writeOfflinePosCache(companyId, {
      products: updatedProducts,
      customers: cached.customers,
      openRegister: cached.openRegister,
    });
  }
}

export function removeOfflineSale(companyId: string, clientSaleId: string): void {
  const current = readOfflineSalesQueue(companyId);
  writeOfflineSalesQueue(
    companyId,
    current.filter((item) => item.client_sale_id !== clientSaleId)
  );
}

export function isLikelyNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  if (err instanceof ApiError) {
    return err.status >= 502 && err.status <= 504;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed')
    );
  }
  return false;
}

export async function syncOfflineSales(companyId: string): Promise<{
  syncedCount: number;
  remainingCount: number;
  lastError: string | null;
}> {
  const queue = readOfflineSalesQueue(companyId);
  if (queue.length === 0) {
    return { syncedCount: 0, remainingCount: 0, lastError: null };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, remainingCount: queue.length, lastError: null };
  }

  let syncedCount = 0;
  let lastError: string | null = null;
  const remaining: PendingOfflineSale[] = [];

  for (let i = 0; i < queue.length; i += 1) {
    const entry = queue[i];
    try {
      await apiFetch<Sale>('/api/company/sales', {
        method: 'POST',
        body: JSON.stringify(entry.payload),
      });
      syncedCount += 1;
    } catch (err) {
      if (isLikelyNetworkFailure(err)) {
        // Connection dropped mid-sync: preserve this and all following items
        remaining.push(...queue.slice(i));
        break;
      }
      const msg = err instanceof ApiError ? err.message : 'Erro ao sincronizar venda offline.';
      lastError = msg;
      remaining.push({ ...entry, lastError: msg });
    }
  }

  writeOfflineSalesQueue(companyId, remaining);
  return {
    syncedCount,
    remainingCount: remaining.length,
    lastError,
  };
}
