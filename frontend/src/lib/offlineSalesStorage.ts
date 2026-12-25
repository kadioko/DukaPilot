const PENDING_SALES_KEY = "dukapilot_pending_sales";
const SYNC_HISTORY_KEY = "dukapilot_sales_sync_history";
const ACTIVE_SCOPE_KEY = "dukapilot_active_sales_scope";

type SessionIdentity = {
  id: string;
  businessShopId?: string;
  shop?: { id?: string; parentShopId?: string | null };
  staff?: { id?: string };
};

function safeScopePart(value: string | undefined, fallback: string) {
  return String(value || fallback).replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function offlineSalesScope(user: SessionIdentity) {
  const businessId = user.businessShopId || user.shop?.parentShopId || user.shop?.id;
  return [
    safeScopePart(businessId, "business"),
    safeScopePart(user.shop?.id, "main"),
    safeScopePart(user.staff?.id || user.id, "actor"),
  ].join("_");
}

export function scopedOfflineKey(base: "pending" | "history", scope: string) {
  return `${base === "pending" ? PENDING_SALES_KEY : SYNC_HISTORY_KEY}:${scope}`;
}

export function setActiveOfflineSalesScope(scope: string | null) {
  if (typeof window === "undefined") return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    if (scope) storage.setItem(ACTIVE_SCOPE_KEY, scope);
    else storage.removeItem(ACTIVE_SCOPE_KEY);
  }
}

export async function hasPendingOfflineSales() {
  if (typeof window === "undefined") return false;
  try {
    const activeScope = window.sessionStorage.getItem(ACTIVE_SCOPE_KEY) || window.localStorage.getItem(ACTIVE_SCOPE_KEY);
    const scoped = activeScope ? await pendingSalesTransaction(activeScope) : [];
    const legacy = JSON.parse(window.localStorage.getItem(PENDING_SALES_KEY) || "[]");
    return (Array.isArray(scoped) && scoped.length > 0) || (Array.isArray(legacy) && legacy.length > 0);
  } catch {
    return true;
  }
}

export function legacyPendingOfflineSalesCount() {
  if (typeof window === "undefined") return 0;
  try {
    const pending = JSON.parse(window.localStorage.getItem(PENDING_SALES_KEY) || "[]");
    return Array.isArray(pending) ? pending.length : 0;
  } catch {
    return 0;
  }
}

export function clearActiveOfflineSalesScope() {
  setActiveOfflineSalesScope(null);
}

export interface PendingSale {
  branchId?: string;
  id: string;
  createdAt: string;
  total: number;
  attempts?: number;
  lastError?: string;
  payload?: {
    items?: Array<{ productId?: string; serviceId?: string; quantity: number; unitPrice: number; batchPicks?: Array<{ id: string; quantity: number }> }>;
    clientReference?: string;
    saleMode: "RETAIL" | "WHOLESALE";
    paymentMethod: string;
    paymentRef?: string;
    customerName?: string;
    customerPhone?: string;
  };
}

function normalize(parsed: unknown): PendingSale[] {
  const entries = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [];
  return entries.map((entry, index) => {
    const value = entry && typeof entry === "object" && !Array.isArray(entry)
      ? entry as Record<string, unknown>
      : {};
    const payload = value.payload && typeof value.payload === "object" && !Array.isArray(value.payload)
      ? value.payload as PendingSale["payload"]
      : undefined;
    return {
      ...value,
      id: typeof value.id === "string" && value.id ? value.id : `invalid-offline-sale-${index}`,
      branchId: typeof value.branchId === "string" ? value.branchId : "",
      createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString(),
      total: typeof value.total === "number" && Number.isFinite(value.total) ? value.total : 0,
      attempts: typeof value.attempts === "number" && Number.isFinite(value.attempts) ? value.attempts : 0,
      lastError: typeof value.lastError === "string" ? value.lastError : undefined,
      payload,
    } as PendingSale;
  });
}

const STORE = "pending";
const CHANNEL = "dukapilot-sales-changed";

function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("dukapilot-offline-sales", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export function watchPendingSales(scope: string, refresh: () => void) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = event => { if (event.data === scope) refresh(); };
  return () => channel.close();
}

// Serialize read/modify/write across tabs. Never await network calls in a storage transaction.
export async function pendingSalesTransaction(scope: string, change?: (rows: PendingSale[]) => PendingSale[]) {
  const key = scopedOfflineKey("pending", scope);
  const db = await openQueue();
  try {
    return await new Promise<PendingSale[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const read = store.get(scope);
      let imported: string | null = null;
      let rows: PendingSale[] = [];
      tx.onabort = () => reject(tx.error || new Error("Offline queue unavailable"));
      read.onsuccess = () => {
        try {
          rows = normalize(read.result || []);
          imported = localStorage.getItem(key);
          if (imported !== null) {
            const parsed: unknown = JSON.parse(imported);
            if (!parsed || typeof parsed !== "object") throw new Error("Unreadable offline queue");
            const known = new Set(rows.map(row => row.id));
            for (const row of normalize(parsed)) {
              if (!known.has(row.id)) { rows.push(row); known.add(row.id); }
            }
          }
          if (change) rows = change(rows);
          if (change || imported !== null) {
            if (rows.length) store.put(rows, scope);
            else store.delete(scope);
          }
        } catch { tx.abort(); }
      };
      tx.oncomplete = () => {
        // A crash before cleanup is safe. A later import merges by the original sale ID.
        try {
          if (imported !== null && localStorage.getItem(key) === imported) localStorage.removeItem(key);
          if ((change || imported !== null) && typeof BroadcastChannel !== "undefined") {
            const channel = new BroadcastChannel(CHANNEL);
            channel.postMessage(scope);
            channel.close();
          }
        } catch { /* IndexedDB committed. Notifications and legacy cleanup are best effort. */ }
        resolve(rows);
      };
    });
  } finally { db.close(); }
}
