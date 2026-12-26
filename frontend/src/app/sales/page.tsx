"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import AppShell from "@/components/layout/AppShell";
import { api, ApiError, formatTZS, getCurrentSession, isNetworkError, selectedBranchId } from "@/lib/api";
import { Plus, X, ShoppingCart, Check, Minus, Search, Clock, WifiOff, RefreshCw, Trash2, ScanLine, MessageCircle, RotateCcw, ReceiptText, AlertTriangle, PackagePlus, ChevronLeft, ChevronRight } from "lucide-react";
import { t, useLang } from "@/lib/i18n";
import { useToast } from "@/components/ui/Toast";
import { BarcodeScanner } from "@/components/barcode/BarcodeScanner";
import DateSelect from "@/components/ui/DateSelect";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { normalizeWhatsAppNumber } from "@/lib/phone";
import ReceiptActions from "@/components/sales/ReceiptActions";
import { type PendingSale, pendingSalesTransaction, watchPendingSales, legacyPendingOfflineSalesCount, offlineSalesScope, scopedOfflineKey, setActiveOfflineSalesScope } from "@/lib/offlineSalesStorage";
import { activePromotionPrice } from "@/lib/productPricing";
import BatchPickFields from "@/components/sales/BatchPickFields";
import { availableBatches, batchExpired, batchLabel, sellableUnits, validBatchPicks, type BatchAvailability, type BatchPick, type StockBatchView } from "@/lib/stockBatches";

interface Product extends BatchAvailability {
  variantGroupId?: string | null;
  variantGroup?: { name: string } | null;
  variantSize?: string | null;
  variantColour?: string | null;
  id: string;
  serviceId?: string;
  name: string;
  unit: string;
  sellingPrice: number;
  promotionPrice?: number | null;
  promotionStartsAt?: string | null;
  promotionEndsAt?: string | null;
  buyingPrice: number | null;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
  currentStock: number;
  barcode?: string | null;
  expiryDate?: string | null;
  doesNotExpire?: boolean;
}

interface CartItem {
  product: Product;
  quantity: number;
  unitPrice: number;
  batchPicks?: BatchPick[];
  batchRevision?: number;
}

interface SaleRecord {
  id: string;
  totalAmount: number;
  profit: number | null;
  paymentMethod: string;
  createdAt: string;
  receiptNumber?: number | null;
  status?: "COMPLETED" | "VOIDED";
  voidReason?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  debt?: { amountPaid: number } | null;
  shop?: { name: string };
  items: Array<{ id: string; productId?: string | null; quantity: number; returnedQuantity: number; unitPrice: number; listedUnitPrice?: number | null; totalPrice: number; name?: string | null; unit?: string | null; stockBatch?: StockBatchView | null; product?: { id: string; name: string; unit: string; batchTracked?: boolean } | null }>;
  returns?: Array<{ id: string; reason: string; totalAmount: number; debtReduction: number; refundAmount: number; refundMethod?: string | null; paymentRef?: string | null; createdAt: string; reversal?: { id: string; reason: string; totalAmount: number; debtRestored: number; refundRecoveredAmount: number; recoveryMethod?: string | null; paymentRef?: string | null; createdAt: string } | null; items: Array<{ saleItemId: string; quantity: number; restockQuantity: number; damagedQuantity: number; totalAmount: number }> }>;
}

interface ReturnLineDraft {
  saleItemId: string;
  quantity: string;
  restockQuantity: string;
  damagedQuantity: string;
}

interface CustomerRecord {
  name: string;
  phone: string;
  openBalance: number;
}

interface SyncEvent {
  id: string;
  at: string;
  status: "synced" | "failed" | "queued";
  total: number;
  message: string;
}

const PAYMENT_METHODS = [
  { value: "CASH", labelKey: "sales.cash", color: "gray" },
  { value: "MPESA", labelKey: "sales.mpesa", color: "green" },
  { value: "TIGOPESA", labelKey: "sales.tigopesa", color: "blue" },
  { value: "AIRTEL_MONEY", labelKey: "sales.airtel", color: "red" },
  { value: "HALOPESA", labelKey: "sales.halopesa", color: "purple" },
  { value: "BANK", labelKey: "sales.bank", color: "indigo" },
  { value: "CREDIT", labelKey: "sales.credit", color: "orange" },
];

const SYNC_DEVICE_KEY = "dukapilot_sync_device_id";
const SYNC_DEVICE_LABEL_KEY = "dukapilot_sync_device_label";

function readSyncHistory(scope: string | null): SyncEvent[] {
  if (typeof window === "undefined" || !scope) return [];
  try {
    return JSON.parse(window.localStorage.getItem(scopedOfflineKey("history", scope)) || "[]");
  } catch {
    return [];
  }
}

function writeSyncHistory(scope: string, events: SyncEvent[]) {
  try { window.localStorage.setItem(scopedOfflineKey("history", scope), JSON.stringify(events.slice(0, 10))); }
  catch { /* Sync history is optional. The durable queue is stored separately. */ }
}

function newLocalId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function newReturnRequestKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

function getSyncDeviceId() {
  if (typeof window === "undefined") return "server";
  const existing = window.localStorage.getItem(SYNC_DEVICE_KEY);
  if (existing) return existing;
  const next = newLocalId();
  window.localStorage.setItem(SYNC_DEVICE_KEY, next);
  return next;
}

function getSyncDeviceLabel() {
  if (typeof window === "undefined") return "Server device";
  const existing = window.localStorage.getItem(SYNC_DEVICE_LABEL_KEY);
  if (existing) return existing;
  const deviceId = getSyncDeviceId();
  const next = `Shop phone ${deviceId.slice(0, 4)}`;
  window.localStorage.setItem(SYNC_DEVICE_LABEL_KEY, next);
  return next;
}

function reportSyncEvent(event: { status: "QUEUED" | "SYNCED" | "FAILED" | "REMOVED"; total?: number; message?: string; attempts?: number; localId?: string }) {
  api.postBestEffort("/sync/events", { ...event, operationKind: "SALE", deviceId: getSyncDeviceId(), deviceLabel: getSyncDeviceLabel() }).catch(() => {});
}

function formatSyncTime(value: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function isExpired(product: Product) {
  if (product.batchTracked) return product.currentStock > 0 && sellableUnits(product) === 0;
  if (product.doesNotExpire || !product.expiryDate) return false;
  const expiry = new Date(product.expiryDate);
  const today = new Date();
  expiry.setHours(23, 59, 59, 999);
  return expiry < today;
}

function cartStock(product: Product) {
  return product.serviceId ? 2147483647 : sellableUnits(product);
}

function receiptLabel(sale: SaleRecord) {
  return sale.receiptNumber ? `DP-${String(sale.receiptNumber).padStart(6, "0")}` : sale.id.slice(-8).toUpperCase();
}

export default function SalesPage() {
  return <AppShell><SalesContent /></AppShell>;
}

function SalesContent() {
  const lang = useLang();
  const { toast } = useToast();
  const syncingRef = useRef(false);
  const cartPanelRef = useRef<HTMLDivElement>(null);
  const historyRequestRef = useRef<AbortController | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<Product[]>([]);
  const [servicePage, setServicePage] = useState(1);
  const [serviceTotal, setServiceTotal] = useState(0);
  const [serviceError, setServiceError] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [productTotal, setProductTotal] = useState(0);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productError, setProductError] = useState("");
  const [productRevision, setProductRevision] = useState(0);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const checkoutAttempt = useRef<{ fingerprint: string; reference: string } | null>(null);
  const checkoutInFlight = useRef(false);
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [emptyPriceDrafts, setEmptyPriceDrafts] = useState<Record<string, boolean>>({});
  const [saleMode, setSaleMode] = useState<"RETAIL" | "WHOLESALE">("RETAIL");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentRef, setPaymentRef] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [creditDueDate, setCreditDueDate] = useState("");
  const [amountTendered, setAmountTendered] = useState("");
  const [search, setSearch] = useState("");
  const [completing, setCompleting] = useState(false);
  const [recentSales, setRecentSales] = useState<SaleRecord[]>([]);
  const [view, setView] = useState<"pos" | "history">("pos");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySearchInput, setHistorySearchInput] = useState("");
  const [historyFilters, setHistoryFilters] = useState({ search: "", from: "", to: "", paymentMethod: "", status: "" });
  const [pendingSales, setPendingSales] = useState<PendingSale[]>([]);
  const [syncHistory, setSyncHistory] = useState<SyncEvent[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [offlineScope, setOfflineScope] = useState<string | null>(null);
  const [legacyPendingCount, setLegacyPendingCount] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [assistantIntent, setAssistantIntent] = useState("");
  const [canViewFinancials, setCanViewFinancials] = useState(true);
  const [canManageStock, setCanManageStock] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [barcodeSettings, setBarcodeSettings] = useState({ barcodeScanningEnabled: true, bluetoothScannerEnabled: true, barcodeAutoFocus: true, barcodeSuccessSound: true, barcodeVibrate: true, barcodeAutoAddToCart: true });
  const [scannedProduct, setScannedProduct] = useState<Product | null>(null);
  const [variantDesign, setVariantDesign] = useState<string | null>(null);
  const [variantItems, setVariantItems] = useState<Product[] | null>(null);
  const [variantError, setVariantError] = useState("");
  const variantRequest = useRef(0);
  const [completedSale, setCompletedSale] = useState<SaleRecord | null>(null);
  const [completedChange, setCompletedChange] = useState<number | null>(null);
  const [restockProduct, setRestockProduct] = useState<Product | null>(null);
  const [restockQuantity, setRestockQuantity] = useState("");
  const [restocking, setRestocking] = useState(false);
  const [voidingSaleId, setVoidingSaleId] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<SaleRecord | null>(null);
  const [returnReason, setReturnReason] = useState("");
  const [returnLines, setReturnLines] = useState<ReturnLineDraft[]>([]);
  const [returnMethod, setReturnMethod] = useState("");
  const [returnPaymentRef, setReturnPaymentRef] = useState("");
  const [returnRequestKey, setReturnRequestKey] = useState("");
  const [savingReturn, setSavingReturn] = useState(false);
  const [returnReversalTarget, setReturnReversalTarget] = useState<{ sale: SaleRecord; entry: NonNullable<SaleRecord["returns"]>[number] } | null>(null);
  const [returnReversalReason, setReturnReversalReason] = useState("");
  const [returnRecoveryMethod, setReturnRecoveryMethod] = useState("");
  const [returnRecoveryRef, setReturnRecoveryRef] = useState("");
  const [returnReversalRequestKey, setReturnReversalRequestKey] = useState("");
  const [savingReturnReversal, setSavingReturnReversal] = useState(false);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [shopName, setShopName] = useState("DukaPilot");
  const [variablePricesEnabled, setVariablePricesEnabled] = useState(false);
  const scannerBuffer = useRef("");
  const scannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restockRequestRef = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    getCurrentSession<{ user: { id: string; role: string; businessShopId?: string; shop?: { id?: string; parentShopId?: string | null }; staff?: { id?: string; permissions?: { canViewReports?: boolean; canManageStock?: boolean } } } }>()
      .then((data) => {
        setCanViewFinancials(data.user.role !== "MERCHANT" || !data.user.staff || Boolean(data.user.staff.permissions?.canViewReports));
        setCanManageStock(data.user.role === "ADMIN" || !data.user.staff || Boolean(data.user.staff.permissions?.canManageStock));
        const scope = offlineSalesScope(data.user);
        setOfflineScope(scope);
        setActiveOfflineSalesScope(scope);
        setLegacyPendingCount(legacyPendingOfflineSalesCount());
      })
      .catch(() => setCanViewFinancials(false));
    const controller = new AbortController();
    api.get<{ customers: CustomerRecord[] }>("/debts/customers", undefined, controller.signal)
      .then((d) => setCustomers(d.customers))
      .catch(() => { if (!controller.signal.aborted) setCustomers([]); });
    api.get<{ settings: { shop?: { name?: string; allowVariableSalePrices?: boolean } } }>("/settings", undefined, controller.signal)
      .then((data) => {
        setShopName(data.settings.shop?.name || "DukaPilot");
        setVariablePricesEnabled(data.settings.shop?.allowVariableSalePrices === true);
      })
      .catch(() => {});
    api.get<{ settings: Partial<typeof barcodeSettings> }>("/barcodes/settings", undefined, controller.signal)
      .then((data) => setBarcodeSettings((current) => ({ ...current, ...data.settings })))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingProducts(true);
      setProductError("");
      try {
        const query = new URLSearchParams({ page: String(productPage), limit: "100", usage: "FOR_SALE" });
        if (search.trim()) query.set("search", search.trim());
        const data = await api.getRecoverable<{ products: Product[]; pagination: { total: number } }>(`/products?${query.toString()}`, lang, controller.signal);
        if (controller.signal.aborted) return;
        setProducts((current) => {
          if (productPage === 1) return data.products;
          const known = new Set(current.map((product) => product.id));
          return [...current, ...data.products.filter((product) => !known.has(product.id))];
        });
        setProductTotal(data.pagination.total);
      } catch (error) {
        if (!controller.signal.aborted) {
          setProducts([]);
          setProductTotal(0);
          setProductError(error instanceof Error ? error.message : (lang === "sw" ? "Bidhaa hazikupatikana kwa sasa." : "Products could not be loaded right now."));
        }
      } finally {
        if (!controller.signal.aborted) setLoadingProducts(false);
      }
    }, search.trim() ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [lang, productPage, productRevision, search]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const query = new URLSearchParams({ page: String(servicePage), limit: "100", search: search.trim() });
        const data = await api.get<{ services: Array<{ id: string; name: string; unit: string; defaultSellingPrice: number }>; total: number }>(`/services?${query}`, lang, controller.signal);
        if (controller.signal.aborted) return;
        const mapped: Product[] = data.services.map((service) => ({ id: `service:${service.id}`, serviceId: service.id, name: service.name, unit: service.unit, sellingPrice: service.defaultSellingPrice, buyingPrice: null, currentStock: 0, doesNotExpire: true }));
        setServices((current) => servicePage === 1 ? mapped : [...current, ...mapped.filter((item) => !current.some((old) => old.id === item.id))]);
        setServiceTotal(data.total);
        setServiceError("");
      } catch {
        if (!controller.signal.aborted) { setServices([]); setServiceTotal(0); setServiceError(lang === "sw" ? "Huduma hazikupatikana. Jaribu tena." : "Services could not be loaded. Try again."); }
      }
    }, search.trim() ? 250 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [lang, search, servicePage, productRevision]);

  const refreshProducts = useCallback(() => {
    setProductPage(1);
    setServicePage(1);
    setProductRevision((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!productError && !serviceError) return;
    window.addEventListener("online", refreshProducts);
    return () => window.removeEventListener("online", refreshProducts);
  }, [productError, serviceError, refreshProducts]);

  const syncPendingSales = useCallback(async () => {
    if (syncingRef.current || !offlineScope) return;
    syncingRef.current = true;
    setSyncing(true);
    const sync = async () => {
      const pending = await pendingSalesTransaction(offlineScope);
      setPendingSales(pending);
      if (!pending.length) {
        setLastSyncAt(new Date().toISOString());
        return;
      }
      const synced = new Set<string>();
      const failed = new Map<string, PendingSale>();
      const events: SyncEvent[] = [];
      for (const sale of pending) {
        if (!sale.payload?.clientReference || !Array.isArray(sale.payload.items) || sale.payload.items.length === 0) {
          const message = lang === "sw"
            ? "Mauzo yaliyohifadhiwa hayajakamilika. Kagua au yaondoe kabla ya kusawazisha."
            : "This saved sale is incomplete. Review or remove it before syncing.";
          const nextSale = { ...sale, attempts: (sale.attempts || 0) + 1, lastError: message };
          failed.set(sale.id, nextSale);
          events.push({ id: newLocalId(), at: new Date().toISOString(), status: "failed", total: sale.total, message });
          reportSyncEvent({ status: "FAILED", total: sale.total, message, attempts: nextSale.attempts, localId: sale.id });
          continue;
        }
        if ((sale.branchId || "") !== selectedBranchId()) {
          continue;
        }
        try {
          await api.post("/sales", sale.payload, lang);
          synced.add(sale.id);
          events.push({
            id: newLocalId(),
            at: new Date().toISOString(),
            status: "synced",
            total: sale.total,
            message: lang === "sw" ? "Mauzo yamesawazishwa." : "Sale synced successfully",
          });
          reportSyncEvent({ status: "SYNCED", total: sale.total, message: "Sale synced successfully", attempts: sale.attempts || 0, localId: sale.id });
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : t("common.error", lang);
          const nextSale = { ...sale, attempts: (sale.attempts || 0) + 1, lastError: message };
          failed.set(sale.id, nextSale);
          events.push({
            id: newLocalId(),
            at: new Date().toISOString(),
            status: "failed",
            total: sale.total,
            message: message.includes("Insufficient stock")
              ? (lang === "sw" ? "Kiasi cha bidhaa kilibadilika kabla ya kusawazisha. Kagua kikapu na bidhaa dukani." : "Stock changed before sync. Review cart and inventory.")
              : message,
          });
          reportSyncEvent({ status: "FAILED", total: sale.total, message, attempts: nextSale.attempts, localId: sale.id });
        }
      }
      // A cashier can queue or remove sales while the network requests are in flight.
      // Apply only the results of this batch to the current queue.
      const remaining = await pendingSalesTransaction(offlineScope, rows => rows
        .filter((sale) => !synced.has(sale.id))
        .map((sale) => failed.get(sale.id) ?? sale));
      if (events.length > 0) {
        const nextHistory = [...events, ...readSyncHistory(offlineScope)];
        writeSyncHistory(offlineScope, nextHistory);
        setSyncHistory(nextHistory.slice(0, 10));
      }
      setPendingSales(remaining);
      setLastSyncAt(new Date().toISOString());
      if (synced.size > 0) {
        toast(lang === "sw" ? "Mauzo ya bila intaneti yamesawazishwa." : "Offline sales synced.", "success");
        refreshProducts();
      }
    };
    try {
      if (navigator.locks) {
        await navigator.locks.request("dukapilot-sync:" + offlineScope, { ifAvailable: true }, async lock => {
          if (lock) await sync();
          else setPendingSales(await pendingSalesTransaction(offlineScope));
        });
      } else await sync();
    } catch {
      toast(lang === "sw" ? "Hifadhi ya mauzo haipatikani. Jaribu tena." : "Could not access offline sales. Try again.", "error");
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [lang, offlineScope, refreshProducts, toast]);

  useEffect(() => {
    if (!offlineScope) return;
    const unsubscribe = watchPendingSales(offlineScope, () => {
      pendingSalesTransaction(offlineScope).then(setPendingSales).catch(() => {});
    });
    setSyncHistory(readSyncHistory(offlineScope));
    setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    syncPendingSales().catch(() => {});
    const handleOnline = () => {
      setIsOnline(true);
      syncPendingSales().catch(() => {});
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [syncPendingSales]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const intent = params.get("intent") || "";
    const method = params.get("method");
    const phone = params.get("customerPhone") || params.get("phone");
    const name = params.get("customer") || params.get("customerName");
    const productSearch = params.get("search");
    if (intent) {
      setAssistantIntent(intent);
      setView("pos");
    }
    if (productSearch) setSearch(productSearch);
    if (method && PAYMENT_METHODS.some((item) => item.value === method)) setPaymentMethod(method);
    if (phone) {
      setCustomerPhone(phone);
      setPaymentMethod("CREDIT");
    }
    if (name) setCustomerName(name);
  }, []);

  function clearSyncHistory() {
    if (!offlineScope) return;
    writeSyncHistory(offlineScope, []);
    setSyncHistory([]);
  }

  async function removePendingSale(id: string) {
    const sale = pendingSales.find((item) => item.id === id);
    if (!sale?.lastError) return;
    const confirmed = window.confirm(lang === "sw"
      ? "Ondoa sale hii ya offline? Fanya hivi tu kama umeirekodi kwa mkono."
      : "Remove this offline sale? Only do this if you recorded it manually.");
    if (!confirmed) return;
    if (!offlineScope) return;
    try {
      const remove = () => pendingSalesTransaction(offlineScope, rows => rows.filter(item => item.id !== id));
      const remaining = navigator.locks
        ? await navigator.locks.request("dukapilot-sync:" + offlineScope, { ifAvailable: true }, lock => lock ? remove() : null)
        : await remove();
      if (!remaining) throw new Error("Busy");
      setPendingSales(remaining);
    } catch {
      toast(lang === "sw" ? "Haikuondolewa. Jaribu tena." : "Could not remove the sale. Try again.", "error");
      return;
    }
    reportSyncEvent({ status: "REMOVED", total: sale.total, message: sale.lastError, attempts: sale.attempts || 0, localId: sale.id });
    toast(lang === "sw" ? "Mauzo ya bila intaneti yameondolewa." : "Offline sale removed.", "success");
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHistoryFilters((current) => current.search === historySearchInput.trim() ? current : { ...current, search: historySearchInput.trim() });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [historySearchInput]);

  const fetchHistory = useCallback(async () => {
    historyRequestRef.current?.abort();
    const controller = new AbortController();
    historyRequestRef.current = controller;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const limit = 20;
      const query = new URLSearchParams({ limit: String(limit), offset: String((historyPage - 1) * limit) });
      if (historyFilters.search) query.set("search", historyFilters.search);
      if (historyFilters.paymentMethod) query.set("paymentMethod", historyFilters.paymentMethod);
      if (historyFilters.status) query.set("status", historyFilters.status);
      if (historyFilters.from) query.set("from", new Date(`${historyFilters.from}T00:00:00.000+03:00`).toISOString());
      if (historyFilters.to) query.set("to", new Date(`${historyFilters.to}T23:59:59.999+03:00`).toISOString());
      const data = await api.get<{ sales: SaleRecord[]; total: number }>(`/sales?${query.toString()}`, lang, controller.signal);
      if (controller.signal.aborted) return;
      setHistoryTotal(data.total);
      const totalPages = Math.max(1, Math.ceil(data.total / limit));
      if (historyPage > totalPages) {
        setHistoryPage(totalPages);
        return;
      }
      setRecentSales(Array.isArray(data.sales) ? data.sales : []);
    } catch (error) {
      if (!controller.signal.aborted) {
        setHistoryError(error instanceof Error ? error.message : (lang === "sw" ? "Historia ya mauzo haikupatikana kwa sasa." : "Sales history could not be loaded right now."));
      }
    } finally {
      if (!controller.signal.aborted) setHistoryLoading(false);
    }
  }, [historyFilters, historyPage, lang]);

  useEffect(() => {
    if (view === "history") void fetchHistory();
    return () => historyRequestRef.current?.abort();
  }, [view, fetchHistory]);

  function updateHistoryFilter(field: keyof typeof historyFilters, value: string) {
    setHistoryPage(1);
    setHistoryFilters((current) => ({ ...current, [field]: value }));
  }

  function clearHistoryFilters() {
    setHistorySearchInput("");
    setHistoryFilters({ search: "", from: "", to: "", paymentMethod: "", status: "" });
    setHistoryPage(1);
  }

  const hiddenOutOfStock = products.filter((p) => p.currentStock <= 0).length;
  const hiddenExpired = products.filter((p) => p.currentStock > 0 && isExpired(p)).length;
  const seenDesigns = new Set<string>();
  const filtered = [...services, ...products].filter((product) => {
    if (!product.variantGroupId || !product.variantGroup) return true;
    if (seenDesigns.has(product.variantGroupId)) return false;
    seenDesigns.add(product.variantGroupId);
    return true;
  });

  async function pickDesign(id: string) {
    const request = ++variantRequest.current;
    setVariantDesign(id);
    setVariantItems(null);
    setVariantError("");
    try {
      const data = await api.get<{ products: Product[] }>(`/products/designs/${id}/options`, lang);
      if (request === variantRequest.current) setVariantItems(data.products);
    } catch (cause) {
      if (request === variantRequest.current) setVariantError(cause instanceof Error ? cause.message : (lang === "sw" ? "Imeshindikana kupata saizi." : "Could not load sizes."));
    }
  }

  function defaultPriceFor(product: Product): number {
    if (saleMode === "WHOLESALE" && product.wholesalePrice != null) {
      return product.wholesalePrice;
    }
    return activePromotionPrice(product);
  }

  function addToCart(product: Product) {
    if (!product.serviceId && product.currentStock <= 0) {
      toast(lang === "sw" ? `Stock ya ${product.name} imeisha.` : `${product.name} is out of stock.`, "error");
      return;
    }
    if (isExpired(product)) {
      toast(lang === "sw" ? `${product.name} imeisha muda na haiwezi kuuzwa.` : `${product.name} is expired and cannot be sold.`, "error");
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, product, quantity: Math.min(i.quantity + 1, cartStock(product)), batchPicks: undefined, batchRevision: (i.batchRevision ?? 0) + 1 }
            : i
        );
      }
      return [...prev, { product, quantity: 1, unitPrice: defaultPriceFor(product) }];
    });
  }

  function signalScanSuccess(behavior?: { successSound?: boolean; vibrate?: boolean }) {
    if (behavior?.vibrate !== false && barcodeSettings.barcodeVibrate && navigator.vibrate) navigator.vibrate(60);
    if (behavior?.successSound !== false && barcodeSettings.barcodeSuccessSound) {
      try { const ctx = new AudioContext(); const tone = ctx.createOscillator(); const gain = ctx.createGain(); tone.frequency.value = 880; gain.gain.value = 0.05; tone.connect(gain); tone.start(); tone.stop(ctx.currentTime + 0.08); } catch { /* Audio is optional. */ }
    }
  }

  const handleBarcode = useCallback(async (value: string, source: "CAMERA" | "HID" = "CAMERA") => {
    const normalized = value.trim().toUpperCase();
    try {
      const data = await api.get<{ product: Product; behavior?: { autoAddToCart?: boolean; successSound?: boolean; vibrate?: boolean } }>(`/barcodes/lookup/${encodeURIComponent(normalized)}?context=POS&source=${source}`, lang);
      if (data.behavior?.autoAddToCart !== false && barcodeSettings.barcodeAutoAddToCart) {
        addToCart(data.product);
        toast(lang === "sw" ? `${data.product.name} imeongezwa.` : `${data.product.name} added.`, "success");
      } else setScannedProduct(data.product);
      signalScanSuccess(data.behavior);
      setScannerOpen(false);
    } catch (error: unknown) {
      if (error instanceof Error && error.message === "This barcode was not found.") {
        setScannerOpen(false);
        setUnknownBarcode(normalized);
      }
      else toast(error instanceof Error ? error.message : "Unable to scan barcode", "error");
    }
  }, [barcodeSettings, lang, toast]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || scannerOpen || !barcodeSettings.bluetoothScannerEnabled || !barcodeSettings.barcodeScanningEnabled) return;
      if (event.key === "Enter" && scannerBuffer.current.length >= 4) { const value = scannerBuffer.current; scannerBuffer.current = ""; if (scannerTimer.current) clearTimeout(scannerTimer.current); handleBarcode(value, "HID"); return; }
      if (typeof event.key !== "string" || event.key.length !== 1) return;
      scannerBuffer.current += event.key;
      if (scannerTimer.current) clearTimeout(scannerTimer.current);
      scannerTimer.current = setTimeout(() => { scannerBuffer.current = ""; }, 180);
    };
    window.addEventListener("keydown", keydown);
    return () => { window.removeEventListener("keydown", keydown); if (scannerTimer.current) clearTimeout(scannerTimer.current); };
  }, [barcodeSettings.bluetoothScannerEnabled, barcodeSettings.barcodeScanningEnabled, handleBarcode, scannerOpen]);

  function updateQty(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.id === productId
            ? { ...i, quantity: Math.max(0, Math.min(i.quantity + delta, cartStock(i.product))), batchPicks: undefined }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
    setQuantityDrafts((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });
  }

  function setCartQuantity(productId: string, value: number) {
    const cartItem = cart.find((item) => item.product.id === productId);
    if (cartItem) {
      const stock = Math.max(0, Math.floor(cartStock(cartItem.product)));
      if (stock === 0) {
        removeFromCart(productId);
        toast(lang === "sw" ? `${cartItem.product.name} haina stock tena.` : `${cartItem.product.name} is no longer in stock.`, "error");
      } else {
        const requested = Number.isFinite(value) ? Math.floor(value) : cartItem.quantity;
        const quantity = Math.max(1, Math.min(requested || 1, stock));
        if (Number.isFinite(value) && quantity !== value) toast(lang === "sw" ? `Idadi imepunguzwa hadi stock iliyopo (${stock}).` : `Quantity was limited to available stock (${stock}).`, "error");
        setCart((current) => current.map((item) => item.product.id === productId && item.quantity !== quantity ? { ...item, quantity, batchPicks: undefined } : item));
      }
    }
    setQuantityDrafts((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });
  }

  function updatePrice(productId: string, price: number) {
    if (!variablePricesEnabled || !Number.isSafeInteger(price) || price < 0) return;
    setCart((prev) =>
      prev.map((i) => i.product.id === productId ? { ...i, unitPrice: price } : i)
    );
  }

  function removeFromCart(productId: string) {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
    setQuantityDrafts((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });
  }

  const total = cart.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const changeDue = Number(amountTendered || 0) - total;
  const cashShort = paymentMethod === "CASH" && Boolean(amountTendered) && changeDue < 0;
  const profit = canViewFinancials ? cart.reduce((sum, i) => sum + i.quantity * (i.unitPrice - (i.product.buyingPrice || 0)), 0) : 0;
  const hasBatchItems = cart.some((item) => item.product.batchTracked);

  async function refreshCartBatch(productId: string) {
    try {
      const { product } = await api.get<{ product: Product }>(`/products/${encodeURIComponent(productId)}`, lang);
      setCart((current) => current.map((item) => item.product.id === productId
        ? { ...item, product, batchPicks: undefined, batchRevision: (item.batchRevision ?? 0) + 1 }
        : item));
      refreshProducts();
    } catch (error) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    }
  }

  function updateCustomerFromPhone(phone: string) {
    setCustomerPhone(phone);
    const normalized = phone.replace(/\D/g, "").replace(/^0/, "255");
    const match = customers.find((customer) => customer.phone.replace(/\D/g, "") === normalized);
    if (match?.name) setCustomerName(match.name);
  }

  function shareReceipt(sale: SaleRecord, change: number | null = null) {
    const lines = [
      sale.shop?.name || "DukaPilot",
      `${lang === "sw" ? "Risiti" : "Receipt"}: ${receiptLabel(sale)}`,
      new Date(sale.createdAt).toLocaleString(lang === "sw" ? "sw-TZ" : "en-TZ"),
      "",
      ...sale.items.map((item) => `${item.product?.name || item.name || "Custom service"} x${item.quantity} - ${formatTZS(item.totalPrice)}`),
      "",
      `${lang === "sw" ? "Jumla" : "Total"}: ${formatTZS(sale.totalAmount)}`,
      `${lang === "sw" ? "Malipo" : "Payment"}: ${t(PAYMENT_METHODS.find((method) => method.value === sale.paymentMethod)?.labelKey || "sales.cash", lang)}`,
      ...(change != null && change > 0 ? [`${lang === "sw" ? "Chenji" : "Change"}: ${formatTZS(change)}`] : []),
      lang === "sw" ? "Asante kwa kununua." : "Thank you for your purchase.",
    ];
    let phone = normalizeWhatsAppNumber(sale.customerPhone);
    if (!phone) {
      const entered = window.prompt(lang === "sw" ? "Weka namba ya WhatsApp ya kupokea risiti (mfano 0712345678):" : "Enter the WhatsApp number that should receive this receipt (for example 0712345678):");
      if (!entered) {
        toast(lang === "sw" ? "Risiti haijatumwa. Weka namba ya mteja ili kuendelea." : "Receipt not shared. Enter a customer number to continue.", "info");
        return;
      }
      phone = normalizeWhatsAppNumber(entered);
      if (!phone) {
        toast(lang === "sw" ? "Namba ya WhatsApp si sahihi. Tumia 07XXXXXXXX au +2557XXXXXXXX." : "Invalid WhatsApp number. Use 07XXXXXXXX or +2557XXXXXXXX.", "error");
        return;
      }
    }
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener,noreferrer");
  }

  async function voidSale(sale: SaleRecord) {
    const reason = window.prompt(lang === "sw" ? "Sababu ya kufuta mauzo haya (itahifadhiwa kwenye rekodi ya ukaguzi):" : "Reason for voiding this sale (saved in the audit trail):");
    if (!reason?.trim()) return;
    if (!window.confirm(lang === "sw"
      ? "Thibitisha kuwa hakuna malipo yaliyopokelewa. Mauzo yataondolewa kwenye ripoti na stock itarudi; deni lisilolipwa litafutwa. Ikiwa mteja alilipa, ghairi hapa na tumia Rekodi rejesho."
      : "Confirm no payment was received. The sale will be removed from reports and stock restored; any unpaid debt will be cancelled. If the customer paid, cancel this and use Record return.")) return;
    setVoidingSaleId(sale.id);
    try {
      await api.patch(`/sales/${sale.id}/void`, { reason: reason.trim(), paymentNotReceived: true }, lang);
      toast(lang === "sw" ? `Mauzo ${receiptLabel(sale)} yamefutwa na stock imerudishwa.` : `Sale ${receiptLabel(sale)} was voided and stock restored.`, "success");
      await fetchHistory();
      refreshProducts();
    } catch (error: unknown) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    } finally {
      setVoidingSaleId(null);
    }
  }

  function beginReturn(sale: SaleRecord) {
    setReturnTarget(sale);
    setReturnReason("");
    setReturnMethod("");
    setReturnPaymentRef("");
    setReturnRequestKey(newReturnRequestKey());
    setReturnLines(sale.items.map((item) => ({ saleItemId: item.id, quantity: "", restockQuantity: "", damagedQuantity: "" })));
  }

  async function submitReturn() {
    if (!returnTarget || savingReturn) return;
    const items = returnLines.filter((line) => Number(line.quantity) > 0).map((line) => ({
      saleItemId: line.saleItemId,
      quantity: Number(line.quantity),
      restockQuantity: Number(line.restockQuantity || 0),
      damagedQuantity: Number(line.damagedQuantity || 0),
    }));
    if (!returnReason.trim() || !items.length) {
      toast(lang === "sw" ? "Weka sababu na bidhaa angalau moja iliyorejeshwa." : "Enter a reason and at least one returned item.", "error");
      return;
    }
    const invalid = items.some((line) => {
      const item = returnTarget.items.find((candidate) => candidate.id === line.saleItemId);
      return !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > (item?.quantity || 0) - (item?.returnedQuantity || 0)
        || !Number.isSafeInteger(line.restockQuantity) || line.restockQuantity < 0
        || !Number.isSafeInteger(line.damagedQuantity) || line.damagedQuantity < 0
        || (item?.productId ? line.restockQuantity + line.damagedQuantity !== line.quantity : line.restockQuantity + line.damagedQuantity !== 0);
    });
    if (invalid) {
      toast(lang === "sw" ? "Kagua idadi ya kurejesha, kuingiza stock na zilizoharibika." : "Check the returned, restocked, and damaged quantities.", "error");
      return;
    }
    setSavingReturn(true);
    try {
      const result = await api.post<{ saleReturn: { totalAmount: number; debtReduction: number; refundAmount: number }; reused?: boolean }>(`/sales/${returnTarget.id}/returns`, {
        reason: returnReason.trim(), items, refundMethod: returnMethod || undefined,
        paymentRef: returnPaymentRef.trim() || undefined, requestKey: returnRequestKey,
      }, lang);
      toast(result.saleReturn.refundAmount > 0
        ? (lang === "sw" ? `Rejesho limehifadhiwa. Rejesha ${formatTZS(result.saleReturn.refundAmount)} kupitia ${returnMethod}.` : `Return saved. Refund ${formatTZS(result.saleReturn.refundAmount)} via ${returnMethod}.`)
        : (lang === "sw" ? `Rejesho limehifadhiwa; deni limepunguzwa kwa ${formatTZS(result.saleReturn.debtReduction)}.` : `Return saved; outstanding debt reduced by ${formatTZS(result.saleReturn.debtReduction)}.`), "success");
      setReturnTarget(null);
      setReturnRequestKey("");
      await fetchHistory();
    } catch (error) {
      toast(error instanceof Error ? error.message : (lang === "sw" ? "Rejesho halijahifadhiwa. Jaribu tena." : "Return was not saved. Please retry."), "error");
    } finally {
      setSavingReturn(false);
    }
  }

  function beginReturnReversal(sale: SaleRecord, entry: NonNullable<SaleRecord["returns"]>[number]) {
    setReturnReversalTarget({ sale, entry });
    setReturnReversalReason("");
    setReturnRecoveryMethod("");
    setReturnRecoveryRef("");
    setReturnReversalRequestKey(newReturnRequestKey());
  }

  async function submitReturnReversal() {
    if (!returnReversalTarget || savingReturnReversal) return;
    if (!returnReversalReason.trim()) {
      toast(lang === "sw" ? "Weka sababu ya kusahihisha rejesho." : "Enter a reason for correcting this return.", "error");
      return;
    }
    const needsRecovery = returnReversalTarget.entry.refundAmount > 0;
    if (needsRecovery && !returnRecoveryMethod) {
      toast(lang === "sw" ? "Chagua jinsi pesa ya marejesho ilivyopokelewa tena." : "Choose how the refunded money was actually recovered.", "error");
      return;
    }
    setSavingReturnReversal(true);
    try {
      const result = await api.post<{ reversal: { totalAmount: number; debtRestored: number; refundRecoveredAmount: number }; reused?: boolean }>(
        "/sales/" + returnReversalTarget.sale.id + "/returns/" + returnReversalTarget.entry.id + "/reverse",
        {
          reason: returnReversalReason.trim(),
          recoveryMethod: returnRecoveryMethod || undefined,
          paymentRef: returnRecoveryRef.trim() || undefined,
          requestKey: returnReversalRequestKey,
        },
        lang,
      );
      const successMessage = result.reused
        ? (lang === "sw" ? "Marekebisho haya yalikuwa yamehifadhiwa tayari." : "This correction was already saved.")
        : (lang === "sw" ? "Rejesho limesahihishwa: " : "Return corrected: ") + formatTZS(result.reversal.totalAmount);
      toast(successMessage, "success");
      setReturnReversalTarget(null);
      setReturnReversalRequestKey("");
      await fetchHistory();
    } catch (error) {
      toast(error instanceof Error ? error.message : (lang === "sw" ? "Marekebisho hayajahifadhiwa. Jaribu tena." : "Correction was not saved. Please retry."), "error");
    } finally {
      setSavingReturnReversal(false);
    }
  }

  async function completeSale() {
    if (cart.length === 0 || checkoutInFlight.current) return;
    if (hasBatchItems && !navigator.onLine) {
      toast(lang === "sw" ? "Unganisha intaneti ili kuthibitisha stock ya batch kabla ya kuuza." : "Go online to verify the batch stock before selling.", "error");
      return;
    }
    if (cart.some((item) => item.product.batchTracked && !validBatchPicks(item.batchPicks ?? [], availableBatches(item.product), item.quantity))) {
      toast(lang === "sw" ? "Hakiki batch ulizochukua kwa kila bidhaa kabla ya kuuza." : "Confirm the batches you physically picked for each product before selling.", "error");
      return;
    }
    if (paymentMethod === "CREDIT" && !customerPhone.trim()) {
      toast(lang === "sw" ? "Weka namba ya simu ya mteja kwa mauzo ya deni." : "Enter the customer phone for credit sales.", "error");
      return;
    }
    if (cashShort) {
      toast(lang === "sw" ? `Pesa iliyotolewa imepungua kwa ${formatTZS(Math.abs(changeDue))}.` : `The amount tendered is short by ${formatTZS(Math.abs(changeDue))}.`, "error");
      return;
    }
    const draft = {
      items: cart.map((i) => ({
        ...(i.product.serviceId ? { serviceId: i.product.serviceId } : { productId: i.product.id }),
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        ...(i.product.batchTracked ? { batchPicks: i.batchPicks } : {}),
      })),
      saleMode,
      paymentMethod,
      paymentRef: paymentRef || undefined,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      dueDate: paymentMethod === "CREDIT" && creditDueDate ? creditDueDate : undefined,
    };
    const fingerprint = JSON.stringify(draft);
    const clientReference = checkoutAttempt.current?.fingerprint === fingerprint ? checkoutAttempt.current.reference : newLocalId();
    checkoutAttempt.current = { fingerprint, reference: clientReference };
    const payload = { ...draft, clientReference };
    checkoutInFlight.current = true;
    setCompleting(true);
    try {
      const result = await api.post<{ sale: SaleRecord }>("/sales", payload, lang);
      checkoutAttempt.current = null;
      setCompletedSale(result.sale);
      setCompletedChange(paymentMethod === "CASH" && amountTendered ? Math.max(0, changeDue) : null);
      toast(lang === "sw" ? `Mauzo yamekamilika. Risiti ${receiptLabel(result.sale)}.` : `Sale complete. Receipt ${receiptLabel(result.sale)}.`, "success");
      setCart([]);
      setPaymentRef("");
      setCustomerName("");
      setCustomerPhone("");
      setCreditDueDate("");
      setAmountTendered("");
      // Refresh the currently browsed inventory page after stock changes.
      refreshProducts();
      if (paymentMethod === "CREDIT") {
        api.get<{ customers: CustomerRecord[] }>("/debts/customers").then((d) => setCustomers(d.customers)).catch(() => {});
      }
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : t("common.error", lang);
      const canQueue = typeof navigator !== "undefined" && (!navigator.onLine || isNetworkError(e) || (hasBatchItems && e instanceof ApiError &&
        ([502, 503, 504].includes(e.status ?? 0) || e.failureType === "INVALID_RESPONSE")));
      if (canQueue && offlineScope) {
        let queued: PendingSale[];
        try {
          queued = await pendingSalesTransaction(offlineScope, rows => [
            ...rows, { id: clientReference, branchId: selectedBranchId(), createdAt: new Date().toISOString(), total, attempts: 0, payload },
          ]);
        } catch {
          toast(lang === "sw" ? "Mauzo hayakuhifadhiwa kwenye kifaa. Kagua historia kabla ya kurudia." : "Could not save locally. Check sales history before retrying.", "error");
          return;
        }
        const queuedEvent = {
          id: newLocalId(),
          at: new Date().toISOString(),
          status: "queued" as const,
          total,
          message: lang === "sw" ? "Sale saved locally until internet returns." : "Sale saved locally until internet returns.",
        };
        const nextHistory = [queuedEvent, ...readSyncHistory(offlineScope)];
        writeSyncHistory(offlineScope, nextHistory);
        reportSyncEvent({ status: "QUEUED", total, message: queuedEvent.message, attempts: 0, localId: queued[queued.length - 1].id });
        setPendingSales(queued);
        setSyncHistory(nextHistory.slice(0, 10));
        checkoutAttempt.current = null;
        setCart([]);
        setPaymentRef("");
        setCustomerName("");
        setCustomerPhone("");
        setCreditDueDate("");
        setAmountTendered("");
        toast(hasBatchItems
          ? (lang === "sw" ? "Mauzo hayajathibitishwa. Kagua hali ya usawazishaji kabla ya kurekodi tena." : "Sale not confirmed. Check sync status before recording it again.")
          : (lang === "sw" ? "Mtandao haupo. Mauzo yamehifadhiwa na yatasawazishwa baadaye." : "Offline. Sale saved and will sync later."), hasBatchItems ? "error" : "success");
      } else {
        if (!canQueue) checkoutAttempt.current = null;
        if (hasBatchItems && e instanceof ApiError && e.status === 409) {
          setCart((current) => current.map((item) => ({ ...item, batchPicks: undefined })));
          await Promise.all(cart.filter((item) => item.product.batchTracked).map((item) => refreshCartBatch(item.product.id)));
        }
        toast(message, "error");
      }
    } finally {
      checkoutInFlight.current = false;
      setCompleting(false);
    }
  }

  async function restockFromPos() {
    if (!restockProduct) return;
    const quantity = Number(restockQuantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      toast(lang === "sw" ? "Weka idadi kamili iliyo zaidi ya sifuri." : "Enter a whole quantity greater than zero.", "error");
      return;
    }
    const payload = { productId: restockProduct.id, type: "IN", quantity, note: "Restocked from POS" };
    const fingerprint = JSON.stringify(payload);
    if (!restockRequestRef.current || restockRequestRef.current.fingerprint !== fingerprint) {
      restockRequestRef.current = { fingerprint, key: crypto.randomUUID() };
    }
    setRestocking(true);
    try {
      const result = await api.post<{ product: Product }>("/stock/adjust", { ...payload, requestKey: restockRequestRef.current.key }, lang);
      if (result?.product?.id !== payload.productId) {
        throw new ApiError(t("auth.error.unexpectedResponse", lang), undefined, 200, undefined, "INVALID_RESPONSE");
      }
      restockRequestRef.current = null;
      setProducts((current) => current.map((product) => product.id === result.product.id ? result.product : product));
      toast(lang === "sw" ? `Stock ya ${restockProduct.name} imeongezwa.` : `${restockProduct.name} restocked.`, "success");
      setRestockProduct(null);
      setRestockQuantity("");
    } catch (error: unknown) {
      const uncertain = error instanceof ApiError && (["NETWORK", "TIMEOUT", "INVALID_RESPONSE"].includes(error.failureType || "") || (error.status || 0) >= 500);
      if (uncertain) {
        toast(lang === "sw"
          ? "Jibu limepotea; stock inaweza kuwa tayari imeongezwa. Jaribu tena bila kubadilisha idadi ili kuthibitisha salama."
          : "The response was lost; stock may already be added. Retry unchanged to safely confirm it.", "error");
      } else {
        restockRequestRef.current = null;
        toast(error instanceof Error ? error.message : t("common.error", lang), "error");
      }
    } finally {
      setRestocking(false);
    }
  }

  return (
    <>
      <div className="max-w-5xl mx-auto pb-24 lg:pb-6">
        {/* Success toast */}

        <div className="flex items-center justify-between mb-5">
          <h1 className="text-xl font-bold text-gray-900">{t("nav.sales", lang)}</h1>
          <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
            {[{ v: "pos", label: t("sales.pos", lang) }, { v: "history", label: t("sales.history", lang) }].map(({ v, label }) => (
              <button key={v} onClick={() => setView(v as "pos" | "history")}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors min-h-0 ${view === v ? "bg-white text-brand-700 shadow-sm" : "text-gray-500"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {view === "pos" && (
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 uppercase tracking-wide">{t("sales.priceMode", lang)}</span>
            <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
              {(["RETAIL", "WHOLESALE"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setSaleMode(m);
                    setEmptyPriceDrafts({});
                    setCart((prev) => prev.map((i) => ({
                      ...i,
                      unitPrice: m === "WHOLESALE" && i.product.wholesalePrice != null
                        ? i.product.wholesalePrice
                        : activePromotionPrice(i.product),
                    })));
                  }}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors min-h-0 ${saleMode === m ? "bg-white text-brand-700 shadow-sm" : "text-gray-500"}`}
                >
                  {t(m === "RETAIL" ? "sales.retail" : "sales.wholesale", lang)}
                </button>
              ))}
            </div>
            </div>
            {pendingSales.length > 0 && (
              <button
                onClick={() => syncPendingSales()}
                disabled={syncing}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                {syncing
                  ? (lang === "sw" ? "Inasawazisha" : "Syncing")
                  : (lang === "sw" ? `${pendingSales.length} yanasubiri kusawazishwa` : `${pendingSales.length} pending sync`)}
              </button>
            )}
          </div>
        )}

        {view === "pos" && (hiddenOutOfStock > 0 || hiddenExpired > 0) && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" />
              <p>
                {lang === "sw" ? "Bidhaa zinazoonyeshwa sasa zisizoweza kuuzwa:" : "Unavailable among the products shown:"}{" "}
                {hiddenOutOfStock > 0 && `${hiddenOutOfStock} ${lang === "sw" ? "bidhaa ambazo stock imeisha" : "out of stock"}`}
                {hiddenOutOfStock > 0 && hiddenExpired > 0 ? ", " : ""}
                {hiddenExpired > 0 && `${hiddenExpired} ${lang === "sw" ? "zimeisha muda" : "expired"}`}.
              </p>
            </div>
            <Link href="/inventory" className="flex-shrink-0 font-semibold text-amber-800 underline underline-offset-2">
              {lang === "sw" ? "Kagua stock" : "Review stock"}
            </Link>
          </div>
        )}

        {view === "pos" && legacyPendingCount > 0 && (
          <section className="mb-4 flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-700" />
            <div>
              <p className="font-semibold">{lang === "sw" ? "Mauzo ya zamani yamehifadhiwa kwa usalama" : "Older offline sales are safely quarantined"}</p>
              <p className="mt-1 text-xs leading-5 text-blue-800">
                {lang === "sw"
                  ? `Simu hii ina mauzo ${legacyPendingCount} kutoka toleo la zamani ambayo hayajaunganishwa na akaunti ya sasa. Hayatasawazishwa moja kwa moja. Wasiliana na support kabla ya kuyafuta.`
                  : `This phone has ${legacyPendingCount} sale(s) from an older version that are not tied to the current account. They will not sync automatically. Contact support before removing them.`}
              </p>
              <a href="https://wa.me/255743910580?text=Nahitaji%20msaada%20wa%20mauzo%20ya%20offline%20ya%20toleo%20la%20zamani" className="mt-2 inline-flex font-semibold text-blue-800 underline underline-offset-2">
                WhatsApp support
              </a>
            </div>
          </section>
        )}

        {view === "pos" && (pendingSales.length > 0 || syncHistory.length > 0) && (
          <section className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <WifiOff className="h-4 w-4 text-amber-700" />
                  <p className="text-sm font-semibold text-amber-950">{lang === "sw" ? "Usawazishaji wa mauzo bila intaneti" : "Offline sales sync"}</p>
                </div>
                <p className="text-xs text-amber-800">
                  {pendingSales.length > 0
                    ? (lang === "sw" ? `Mauzo ${pendingSales.length} ya akaunti hii yanasubiri. Ukurasa huu ukiwa wazi, yatajaribu tena intaneti ikirudi.` : `${pendingSales.length} sale(s) for this account are waiting. While this page remains open, they retry when internet returns.`)
                    : (lang === "sw" ? "Hakuna mauzo yanayosubiri kusawazishwa." : "No sales are waiting to sync.")}
                </p>
                <p className="mt-1 text-[11px] text-amber-700">
                  {isOnline
                    ? (lang === "sw" ? "Mtandao upo" : "Online")
                    : (lang === "sw" ? "Mtandao haupo" : "Offline")}
                  {" - "}
                  {lang === "sw" ? "Jaribio la mwisho" : "Last check"} {formatSyncTime(lastSyncAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pendingSales.some((sale) => sale.lastError) && (
                  <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">
                    {lang === "sw" ? "Kagua hitilafu" : "Review errors"}
                  </span>
                )}
                {pendingSales.length > 0 && (
                  <button
                    onClick={() => syncPendingSales()}
                    disabled={syncing}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-950 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                    {lang === "sw" ? "Jaribu kusawazisha" : "Retry sync"}
                  </button>
                )}
                {syncHistory.length > 0 && (
                  <button onClick={clearSyncHistory} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                    {lang === "sw" ? "Futa historia" : "Clear history"}
                  </button>
                )}
              </div>
            </div>
            {pendingSales.length > 0 && (
              <div className="mt-3 grid gap-2">
                {pendingSales.map((sale) => {
                  const itemCount = Array.isArray(sale.payload?.items) && sale.payload.items.length > 0 ? sale.payload.items.length : null;
                  return <div key={sale.id} className="rounded-lg bg-white/80 px-3 py-2 text-xs">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="font-semibold text-amber-950">
                          {formatTZS(sale.total)} - {itemCount === null
                            ? (lang === "sw" ? "Kagua mauzo" : "Needs review")
                            : `${itemCount} ${lang === "sw" ? "bidhaa" : "item(s)"}`}
                        </p>
                        <p className="mt-0.5 text-gray-500">
                          {new Date(sale.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                          {" - "}
                          {lang === "sw" ? "Majaribio" : "Attempts"} {sale.attempts || 0}
                        </p>
                        {sale.lastError && <p className="mt-1 font-medium text-red-700">{sale.lastError}</p>}
                      </div>
                      {sale.lastError && (
                        <button
                          onClick={() => removePendingSale(sale.id)}
                          className="inline-flex items-center gap-1 self-start rounded-lg border border-red-200 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {lang === "sw" ? "Ondoa" : "Remove"}
                        </button>
                      )}
                    </div>
                  </div>;
                })}
              </div>
            )}
            {syncHistory.length > 0 && (
              <div className="mt-3 grid gap-2">
                {syncHistory.slice(0, 5).map((event) => (
                  <div key={event.id} className="flex items-start justify-between gap-3 rounded-lg bg-white/70 px-3 py-2 text-xs">
                    <div>
                      <p className={`font-semibold ${event.status === "failed" ? "text-red-700" : event.status === "synced" ? "text-green-700" : "text-amber-800"}`}>
                        {event.status.toUpperCase()} - {formatTZS(event.total)}
                      </p>
                      <p className="mt-0.5 text-gray-600">{event.message}</p>
                    </div>
                    <p className="whitespace-nowrap text-gray-400">{new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {view === "pos" ? (
          <div className="lg:grid lg:grid-cols-2 lg:gap-6">
            {/* Product picker */}
            <div>
              {assistantIntent && (
                <div className="mb-3 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm text-brand-900">
                  <p className="font-semibold">
                    {assistantIntent === "first-sale"
                      ? (lang === "sw" ? "DukaPilot imekufungulia mauzo ya kwanza ya leo." : "DukaPilot opened your first sale flow for today.")
                      : (lang === "sw" ? "DukaPilot imekufungua kwenye POS." : "DukaPilot opened the POS for this action.")}
                  </p>
                  <p className="mt-1 text-xs text-brand-700">
                    {lang === "sw" ? "Chagua bidhaa, hakiki malipo, kisha bonyeza kamilisha." : "Pick products, confirm payment, then complete the sale."}
                  </p>
                </div>
              )}
              <div className="mb-3 flex gap-2">
                <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input value={search} onChange={(e) => { setSearch(e.target.value); setProductPage(1); setServicePage(1); }}
                  placeholder={t("inventory.search", lang)}
                  className="w-full border border-gray-300 rounded-xl pl-9 pr-3 py-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
                </div>
                <button onClick={() => setScannerOpen(true)} disabled={!barcodeSettings.barcodeScanningEnabled} aria-label="Scan barcode" className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white disabled:opacity-40" title={barcodeSettings.barcodeScanningEnabled ? "Scan barcode" : (lang === "sw" ? "Barcode scanning imezimwa" : "Barcode scanning is disabled")}><ScanLine className="h-5 w-5" /></button>
              </div>
              {productError && (
                <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                  <div className="flex min-w-0 items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" /><p>{productError}</p></div>
                  <button onClick={refreshProducts} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100">{lang === "sw" ? "Jaribu tena" : "Try again"}</button>
                </div>
              )}
              {serviceError && <div role="alert" className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><span>{serviceError}</span><button onClick={refreshProducts} className="font-semibold underline">{lang === "sw" ? "Jaribu tena" : "Retry"}</button></div>}
              <div className="grid grid-cols-2 gap-2 max-h-[50vh] overflow-y-auto pb-2 sm:grid-cols-3 lg:max-h-[60vh] lg:grid-cols-2">
                {filtered.map((p) => {
                  if (p.variantGroupId && p.variantGroup) {
                    const designId = p.variantGroupId;
                    return <div key={designId} className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
                      <button type="button" aria-expanded={variantDesign === designId} className="min-h-11 w-full text-left text-sm font-semibold" onClick={() => { if (variantDesign === designId) setVariantDesign(null); else void pickDesign(designId); }}>
                        <span className="product-name block break-words">{p.variantGroup.name}</span>
                        <span className="block text-brand-700">{formatTZS(defaultPriceFor(p))}</span>
                        <span className="block text-xs text-gray-600">{lang === "sw" ? "Chagua saizi" : "Choose size"}</span>
                      </button>
                      {variantDesign === designId && (variantError ? <button className="text-left text-xs text-red-700 underline" type="button" onClick={() => void pickDesign(designId)}>{variantError} · {lang === "sw" ? "Jaribu tena" : "Retry"}</button>
                        : variantItems ? (variantItems.length ? variantItems.map((item) => <button key={item.id} type="button" className="block min-h-10 w-full rounded-md border border-gray-200 px-2 text-left text-sm disabled:opacity-50" disabled={cartStock(item) <= (cart.find((line) => line.product.id === item.id)?.quantity ?? 0) || isExpired(item)} onClick={() => { addToCart(item); setVariantDesign(null); }}>
                          {item.variantSize}{item.variantColour ? ` / ${item.variantColour}` : ""} · {cartStock(item)}
                        </button>) : <p className="text-xs text-gray-500">{lang === "sw" ? "Hakuna saizi." : "No active sizes."}</p>)
                        : <p role="status" className="text-xs text-gray-500">{lang === "sw" ? "Inapakia saizi..." : "Loading sizes..."}</p>)}
                    </div>;
                  }
                  const inCart = cart.find((i) => i.product.id === p.id);
                  const expired = isExpired(p);
                  const outOfStock = !p.serviceId && p.currentStock <= 0;
                  const unavailable = expired || outOfStock;
                  return (
                    <div key={p.id} className={`flex min-h-32 flex-col rounded-xl border p-3 transition-all ${unavailable ? "border-gray-200 bg-gray-100" : inCart ? "border-brand-400 bg-brand-50" : "border-gray-200 bg-white hover:border-brand-300"}`}>
                      <button disabled={unavailable} onClick={() => addToCart(p)} className="min-h-0 flex-1 text-left disabled:cursor-not-allowed">
                        <p className={`product-name break-words text-sm font-medium leading-tight ${unavailable ? "text-gray-500" : "text-gray-800"}`}>{p.name}</p>
                        <p className={`mt-1 text-xs font-semibold ${outOfStock || expired ? "text-red-600" : "text-gray-500"}`}>
                          {p.serviceId ? (lang === "sw" ? "Huduma - haihitaji stock" : "Service - no stock needed") : expired ? (lang === "sw" ? "Muda umeisha" : "Expired") : outOfStock ? (lang === "sw" ? "Stock imeisha" : "Out of stock") : `${cartStock(p)} ${p.unit} ${p.batchTracked ? (lang === "sw" ? "zinauzika" : "sellable") : t("dashboard.remaining", lang)}`}
                        </p>
                      <p className={`mt-1 text-sm font-bold ${unavailable ? "text-gray-500" : "text-brand-700"}`}>{formatTZS(defaultPriceFor(p))}</p>
                      {!unavailable && saleMode !== "WHOLESALE" && defaultPriceFor(p) !== p.sellingPrice && <p className="text-xs text-gray-500"><span className="line-through">{formatTZS(p.sellingPrice)}</span> <span className="font-semibold text-emerald-700">{lang === "sw" ? "OFA" : "SALE"}</span></p>}
                        {!unavailable && !p.serviceId && saleMode === "WHOLESALE" && p.wholesalePrice == null && <p className="mt-0.5 text-[10px] text-amber-600">{t("sales.noWholesalePrice", lang)}</p>}
                        {!unavailable && p.wholesalePrice != null && p.wholesaleMinQty != null && <p className="mt-0.5 text-[10px] text-gray-400">{t("sales.wholesaleMinHint", lang).replace("{n}", String(p.wholesaleMinQty))}</p>}
                        {inCart && <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-xs text-white">x{inCart.quantity}</span>}
                      </button>
                      {outOfStock && canManageStock && p.batchTracked && <Link href="/receiving" className="mt-2 text-xs font-semibold text-brand-800 underline">{lang === "sw" ? "Pokea stock kwa batch" : "Receive stock by batch"}</Link>}
                      {outOfStock && canManageStock && !p.batchTracked && (
                        <button onClick={() => { setRestockProduct(p); setRestockQuantity(""); }} className="mt-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-white px-2 py-2 text-xs font-bold text-brand-800 hover:bg-brand-50">
                          <PackagePlus className="h-4 w-4" />{lang === "sw" ? "Ongeza stock" : "Restock"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center justify-between gap-3 text-xs text-gray-500">
                <span>{lang === "sw" ? `Inaonyesha ${products.length} kati ya bidhaa ${productTotal}` : `Showing ${products.length} of ${productTotal} products`}</span>
                {products.length < productTotal && (
                  <button disabled={loadingProducts} onClick={() => setProductPage((current) => current + 1)} className="font-semibold text-brand-700 disabled:opacity-50">
                    {loadingProducts ? "..." : (lang === "sw" ? "Onyesha zaidi" : "Load more")}
                  </button>
                )}
              </div>
              {services.length < serviceTotal && <button onClick={() => setServicePage((current) => current + 1)} className="mt-2 text-xs font-semibold text-brand-700">{lang === "sw" ? "Onyesha huduma zaidi" : "Load more services"}</button>}
            </div>

            {/* Cart */}
            <div ref={cartPanelRef} className="mt-4 scroll-mt-20 lg:mt-0">
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <ShoppingCart className="w-4 h-4 text-gray-500" />
                  <h2 className="font-semibold text-gray-800 text-sm">{t("sales.cart", lang)} ({cart.length})</h2>
                </div>

                {cart.length === 0 ? (
                  <div className="text-center py-8 text-gray-400">
                    <ShoppingCart className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">{t("sales.chooseProduct", lang)}</p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-3 mb-4 max-h-56 overflow-y-auto">
                      {cart.map((item) => (
                        <div key={item.product.id} className="space-y-2">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-gray-100 p-2 sm:flex sm:border-0 sm:p-0">
                          <div className="min-w-0 sm:flex-1">
                            <p className="product-name text-xs font-medium text-gray-800 truncate">{item.product.name}</p>
                            {variablePricesEnabled ? (
                              <div className="flex items-center gap-1">
                                <CurrencyInput
                                  title={lang === "sw" ? "Bei ya mauzo haya tu" : "Price for this sale only"}
                                  aria-label={`${lang === "sw" ? "Bei ya" : "Unit price for"} ${item.product.name}`}
                                  value={emptyPriceDrafts[item.product.id] ? "" : item.unitPrice}
                                  onChange={(value) => {
                                    setEmptyPriceDrafts((drafts) => ({ ...drafts, [item.product.id]: value === "" }));
                                    if (value !== "") updatePrice(item.product.id, Number(value));
                                  }}
                                  onBlur={() => setEmptyPriceDrafts((drafts) => ({ ...drafts, [item.product.id]: false }))}
                                  className="w-24 max-w-full border-b border-dashed border-gray-300 bg-transparent text-base font-bold text-brand-600 focus:outline-none sm:text-xs"
                                />
                                {item.unitPrice !== defaultPriceFor(item.product) && <button type="button" onClick={() => updatePrice(item.product.id, defaultPriceFor(item.product))} title={lang === "sw" ? "Rudisha bei ya kawaida" : "Reset listed price"} aria-label={`${lang === "sw" ? "Rudisha bei ya" : "Reset price for"} ${item.product.name}`} className="flex h-8 w-8 shrink-0 items-center justify-center text-brand-700"><RotateCcw className="h-3.5 w-3.5" /></button>}
                              </div>
                            ) : <p className="text-sm font-bold text-brand-700">{formatTZS(item.unitPrice)}</p>}
                          </div>
                          <div className="col-span-2 row-start-2 flex items-center justify-start gap-1 sm:order-none sm:col-auto sm:row-auto">
                            <button aria-label={`${lang === "sw" ? "Punguza idadi ya" : "Decrease quantity of"} ${item.product.name}`} onClick={() => updateQty(item.product.id, -1)} className="w-11 h-11 rounded-full bg-gray-100 flex items-center justify-center min-h-0 sm:h-9 sm:w-9">
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              aria-label={`${lang === "sw" ? "Idadi ya" : "Quantity for"} ${item.product.name}`}
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={cartStock(item.product)}
                              step={1}
                              value={quantityDrafts[item.product.id] ?? item.quantity}
                              onChange={(event) => setQuantityDrafts((current) => ({ ...current, [item.product.id]: event.target.value }))}
                              onBlur={() => {
                                const draft = quantityDrafts[item.product.id];
                                if (draft !== undefined) setCartQuantity(item.product.id, draft.trim() ? Number(draft) : item.quantity);
                              }}
                              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                              className="h-11 w-16 rounded-lg border border-gray-300 bg-white px-1 text-center text-base font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-500 sm:h-9 sm:text-sm"
                            />
                            <button aria-label={`${lang === "sw" ? "Ongeza idadi ya" : "Increase quantity of"} ${item.product.name}`} disabled={item.quantity >= cartStock(item.product)} onClick={() => updateQty(item.product.id, 1)} className="w-11 h-11 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center min-h-0 disabled:opacity-40 sm:h-9 sm:w-9">
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="col-start-2 row-start-1 flex items-center gap-1 sm:order-none sm:col-auto sm:row-auto">
                            <span className="min-w-16 text-right text-xs font-bold text-gray-800">{formatTZS(item.quantity * item.unitPrice)}</span>
                            <button aria-label={`${t("common.remove", lang)} ${item.product.name}`} onClick={() => removeFromCart(item.product.id)} className="flex h-11 w-11 items-center justify-center text-gray-400 hover:text-red-500 min-h-0 sm:h-9 sm:w-9">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {item.product.batchTracked && <BatchPickFields key={`${item.quantity}:${item.batchRevision ?? 0}`} batches={availableBatches(item.product)} quantity={item.quantity} confirmed={Boolean(item.batchPicks)} sw={lang === "sw"}
                          onConfirm={(picks) => setCart((current) => current.map((row) => row.product.id === item.product.id ? { ...row, batchPicks: picks } : row))}
                          onRefresh={() => refreshCartBatch(item.product.id)} />}
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-gray-100 pt-3 mb-4 space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">{t("sales.total", lang)}</span>
                        <span className="font-bold text-gray-900">{formatTZS(total)}</span>
                      </div>
                      {canViewFinancials && <div className="flex justify-between text-sm">
                        <span className="text-gray-500">{t("sales.profit", lang)}</span>
                        <span className="font-bold text-green-600">{hasBatchItems ? (lang === "sw" ? "Baada ya mauzo" : "After checkout") : formatTZS(profit)}</span>
                      </div>}
                    </div>

                    <div className="mb-3">
                      <p className="text-xs font-medium text-gray-600 mb-2">{t("sales.payment", lang)}</p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {PAYMENT_METHODS.map((m) => (
                          <button key={m.value} onClick={() => setPaymentMethod(m.value)}
                            className={`py-2.5 rounded-lg text-xs font-medium border transition-colors min-h-0 ${paymentMethod === m.value ? "bg-brand-600 text-white border-brand-600" : "bg-white text-gray-600 border-gray-200"}`}>
                            {t(m.labelKey, lang)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {paymentMethod !== "CASH" && paymentMethod !== "CREDIT" && (
                      <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)}
                        placeholder={t("sales.paymentReference", lang)}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-brand-500" />
                    )}

                    {paymentMethod === "CASH" && (
                      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                        <label className="grid gap-1 text-sm font-medium text-gray-700">
                          <span>{lang === "sw" ? "Mteja ametoa (TZS)" : "Customer gave (TZS)"}</span>
                          <CurrencyInput value={amountTendered} onChange={setAmountTendered} placeholder={lang === "sw" ? "Hiari" : "Optional"} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
                        </label>
                        {amountTendered && <p className={`rounded-lg px-3 py-2 text-sm font-bold ${cashShort ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>{cashShort ? (lang === "sw" ? "Bado" : "Still needed") : (lang === "sw" ? "Chenji" : "Change")}: {formatTZS(Math.abs(changeDue))}</p>}
                      </div>
                    )}

                    {paymentMethod === "CREDIT" && (
                      <div className="mb-3 grid gap-2 sm:grid-cols-2">
                        <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Jina la mteja" : "Customer name"}</span><input list="known-customer-names" value={customerName} onChange={(e) => { setCustomerName(e.target.value); const match = customers.find((customer) => customer.name.toLowerCase() === e.target.value.toLowerCase()); if (match) setCustomerPhone(match.phone); }} autoComplete="name" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" /><datalist id="known-customer-names">{customers.filter((customer) => customer.name).map((customer) => <option key={customer.phone} value={customer.name}>{customer.phone}</option>)}</datalist></label>
                        <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Simu ya mteja" : "Customer phone"}</span><input list="known-customer-phones" value={customerPhone} onChange={(e) => updateCustomerFromPhone(e.target.value)} type="tel" autoComplete="tel" placeholder="07XXXXXXXX au +255..." className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" /><datalist id="known-customer-phones">{customers.map((customer) => <option key={customer.phone} value={customer.phone}>{customer.name || customer.phone}</option>)}</datalist></label>
                        <DateSelect className="sm:col-span-2" lang={lang} label={lang === "sw" ? "Tarehe ya mwisho ya kulipa" : "Payment due date"} value={creditDueDate} onChange={setCreditDueDate} />
                      </div>
                    )}

                    <button onClick={completeSale} disabled={completing || cart.length === 0 || cashShort}
                      className="w-full bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 transition-colors">
                      <Check className="w-4 h-4" />
                      {completing ? t("sales.saving", lang) : `${t("sales.complete", lang)} - ${formatTZS(total)}`}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="min-w-0">
            <section aria-label={lang === "sw" ? "Vichujio vya historia ya mauzo" : "Sales history filters"} className="mb-4 grid min-w-0 gap-3 rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
              <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(120px,1fr))]">
                <label className="col-span-2 grid min-w-0 gap-1 lg:col-span-1">
                  <span className="text-xs font-semibold text-gray-600">{lang === "sw" ? "Tafuta risiti, mteja au bidhaa" : "Search receipt, customer, or product"}</span>
                  <span className="relative min-w-0">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input value={historySearchInput} onChange={(event) => { setHistorySearchInput(event.target.value); setHistoryPage(1); }} aria-label={lang === "sw" ? "Tafuta mauzo" : "Search sales"} placeholder={lang === "sw" ? "Namba ya risiti, jina, simu..." : "Receipt no., name, phone..."} className="h-11 w-full min-w-0 rounded-lg border border-gray-300 pl-9 pr-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm" />
                  </span>
                </label>
                <label className="grid min-w-0 gap-1">
                  <span className="text-xs font-semibold text-gray-600">{lang === "sw" ? "Kuanzia" : "From"}</span>
                  <input type="date" value={historyFilters.from} max={historyFilters.to || undefined} onChange={(event) => updateHistoryFilter("from", event.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-gray-300 px-2 text-base focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm" />
                </label>
                <label className="grid min-w-0 gap-1">
                  <span className="text-xs font-semibold text-gray-600">{lang === "sw" ? "Hadi" : "To"}</span>
                  <input type="date" value={historyFilters.to} min={historyFilters.from || undefined} onChange={(event) => updateHistoryFilter("to", event.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-gray-300 px-2 text-base focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm" />
                </label>
                <label className="grid min-w-0 gap-1">
                  <span className="text-xs font-semibold text-gray-600">{lang === "sw" ? "Malipo" : "Payment"}</span>
                  <select value={historyFilters.paymentMethod} onChange={(event) => updateHistoryFilter("paymentMethod", event.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
                    <option value="">{lang === "sw" ? "Njia zote" : "All methods"}</option>
                    {PAYMENT_METHODS.map((method) => <option key={method.value} value={method.value}>{t(method.labelKey, lang)}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1">
                  <span className="text-xs font-semibold text-gray-600">{lang === "sw" ? "Hali" : "Status"}</span>
                  <select value={historyFilters.status} onChange={(event) => updateHistoryFilter("status", event.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
                    <option value="">{lang === "sw" ? "Hali zote" : "All statuses"}</option>
                    <option value="COMPLETED">{lang === "sw" ? "Yamekamilika" : "Completed"}</option>
                    <option value="VOIDED">{lang === "sw" ? "Yaliyofutwa" : "Voided"}</option>
                  </select>
                </label>
              </div>
              {(historyFilters.search || historyFilters.from || historyFilters.to || historyFilters.paymentMethod || historyFilters.status || historySearchInput) && (
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2">
                  <p className="text-xs text-gray-500">{lang === "sw" ? `${historyTotal} mauzo yanalingana` : `${historyTotal} matching sale${historyTotal === 1 ? "" : "s"}`}</p>
                  <button type="button" onClick={clearHistoryFilters} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-brand-800 hover:bg-brand-50"><X className="h-3.5 w-3.5" />{lang === "sw" ? "Futa vichujio" : "Clear filters"}</button>
                </div>
              )}
            </section>
            {historyLoading && recentSales.length > 0 && <p role="status" className="mb-2 text-xs text-gray-500">{lang === "sw" ? "Inasasisha historia..." : "Updating sales history..."}</p>}
            {historyLoading && recentSales.length === 0 ? (
              <div className="text-center py-16 text-gray-400">{t("common.loading", lang)}</div>
            ) : historyError ? (
              <div role="alert" className="mx-auto max-w-md rounded-lg border border-amber-200 bg-amber-50 p-5 text-center text-sm text-amber-950">
                <AlertTriangle className="mx-auto h-6 w-6 text-amber-700" />
                <p className="mt-2">{historyError}</p>
                <button onClick={() => void fetchHistory()} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-bold text-amber-900 hover:bg-amber-100">{lang === "sw" ? "Jaribu tena" : "Try again"}</button>
              </div>
            ) : recentSales.length === 0 ? (
              <div className="text-center py-16 text-gray-400">
                <Clock className="w-10 h-10 mx-auto mb-3 opacity-50" />
                <p>{historyFilters.search || historyFilters.from || historyFilters.to || historyFilters.paymentMethod || historyFilters.status
                  ? (lang === "sw" ? "Hakuna mauzo yanayolingana na vichujio hivi." : "No sales match these filters.")
                  : t("sales.noSales", lang)}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recentSales.map((sale) => (
                  <div key={sale.id} className={`rounded-xl border p-4 ${sale.status === "VOIDED" ? "border-red-200 bg-red-50/60" : "border-gray-200 bg-white"}`}>
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`font-semibold ${sale.status === "VOIDED" ? "text-gray-500 line-through" : "text-gray-900"}`}>{formatTZS(sale.totalAmount)}</p>
                          <span className="text-xs font-semibold text-gray-500">{receiptLabel(sale)}</span>
                          {sale.status === "VOIDED" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{lang === "sw" ? "IMEFUTWA" : "VOIDED"}</span>}
                        </div>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {new Date(sale.createdAt).toLocaleString(lang === "sw" ? "sw-TZ" : "en-US", {
                            day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
                          })}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                          {t(PAYMENT_METHODS.find((m) => m.value === sale.paymentMethod)?.labelKey || "sales.cash", lang)}
                        </span>
                        {canViewFinancials && sale.profit != null && sale.status !== "VOIDED" && <p className={`mt-1 text-sm font-bold ${sale.profit < 0 ? "text-red-600" : "text-green-600"}`}>{sale.profit >= 0 ? "+" : ""}{formatTZS(sale.profit)}</p>}
                      </div>
                    </div>
                    <div className="divide-y divide-gray-50">
                      {sale.items.map((item, i) => (
                        <p key={item.id || i} className="text-xs text-gray-500 py-0.5">
                          {item.product?.name || item.name || "Custom service"} x {item.quantity} @ {formatTZS(item.unitPrice)}
                          {item.stockBatch && <span className="ml-2 text-gray-500">Batch {batchLabel(item.stockBatch)}</span>}
                          {item.listedUnitPrice != null && item.listedUnitPrice !== item.unitPrice && <span className="ml-1 text-amber-700">({lang === "sw" ? "bei ya kawaida" : "listed"}: {formatTZS(item.listedUnitPrice)})</span>}
                          {item.returnedQuantity > 0 && <span className="ml-2 font-semibold text-amber-800">{lang === "sw" ? `Imerejeshwa ${item.returnedQuantity}; imebaki ${item.quantity - item.returnedQuantity}` : `Returned ${item.returnedQuantity}; ${item.quantity - item.returnedQuantity} remaining`}</span>}
                        </p>
                      ))}
                    </div>
                    {sale.voidReason && <p className="mt-2 text-xs font-medium text-red-700">{lang === "sw" ? "Sababu" : "Reason"}: {sale.voidReason}</p>}
                    {sale.returns?.map((entry) => <div key={entry.id} className="mt-2 border-l-2 border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{lang === "sw" ? "Rejesho" : "Return"} · {new Date(entry.createdAt).toLocaleString(lang === "sw" ? "sw-TZ" : "en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {formatTZS(entry.totalAmount)}</p>
                        {!entry.reversal && canViewFinancials && <button type="button" onClick={() => beginReturnReversal(sale, entry)} className="inline-flex min-h-8 items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1 font-semibold text-amber-900 hover:bg-amber-100"><RotateCcw className="h-3.5 w-3.5" />{lang === "sw" ? "Sahihisha rejesho" : "Correct return"}</button>}
                      </div>
                      <p>{entry.reason}{entry.debtReduction > 0 ? " · " + (lang === "sw" ? "Deni limepunguzwa" : "Debt reduced") + ": " + formatTZS(entry.debtReduction) : ""}{entry.refundAmount > 0 ? " · " + (lang === "sw" ? "Imerejeshwa" : "Refunded") + ": " + formatTZS(entry.refundAmount) + " (" + entry.refundMethod + ")" : ""}</p>
                      {entry.reversal && <div className="mt-2 border-l-2 border-blue-500 bg-blue-50 px-2 py-1.5 text-blue-950">
                        <p className="font-semibold">{lang === "sw" ? "Rejesho limesahihishwa" : "Return corrected"} · {new Date(entry.reversal.createdAt).toLocaleString(lang === "sw" ? "sw-TZ" : "en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                        <p>{entry.reversal.reason}{entry.reversal.debtRestored > 0 ? " · " + (lang === "sw" ? "Deni limerejeshwa" : "Debt restored") + ": " + formatTZS(entry.reversal.debtRestored) : ""}{entry.reversal.refundRecoveredAmount > 0 ? " · " + (lang === "sw" ? "Pesa imepokelewa tena" : "Refund recovered") + ": " + formatTZS(entry.reversal.refundRecoveredAmount) + " (" + entry.reversal.recoveryMethod + ")" : ""}</p>
                      </div>}
                    </div>)}
                    {sale.status !== "VOIDED" && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-gray-100 pt-3">
                        <button onClick={() => shareReceipt(sale)} className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800"><MessageCircle className="h-4 w-4" />{lang === "sw" ? "Tuma risiti" : "Share receipt"}</button>
                        <ReceiptActions sale={sale} shopName={shopName} lang={lang} compact />
                        {canViewFinancials && sale.items.some((item) => item.quantity > item.returnedQuantity) && <button onClick={() => beginReturn(sale)} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><RotateCcw className="h-4 w-4" />{lang === "sw" ? "Rekodi rejesho" : "Record return"}</button>}
                        {canViewFinancials && !sale.items.some((item) => item.returnedQuantity > 0) && <button onClick={() => voidSale(sale)} disabled={voidingSaleId === sale.id} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"><RotateCcw className="h-4 w-4" />{voidingSaleId === sale.id ? (lang === "sw" ? "Inafuta..." : "Voiding...") : (lang === "sw" ? "Futa mauzo yote" : "Void entire sale")}</button>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!historyLoading && !historyError && historyTotal > 0 && (
              <nav aria-label={lang === "sw" ? "Kurasa za historia ya mauzo" : "Sales history pages"} className="mt-4 flex min-w-0 items-center justify-between gap-3 border-t border-gray-200 pt-3">
                <p className="min-w-0 text-xs text-gray-500">{lang === "sw" ? `Inaonyesha ${(historyPage - 1) * 20 + 1}-${Math.min(historyPage * 20, historyTotal)} kati ya ${historyTotal}` : `Showing ${(historyPage - 1) * 20 + 1}-${Math.min(historyPage * 20, historyTotal)} of ${historyTotal}`}</p>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="hidden text-xs text-gray-500 sm:inline">{lang === "sw" ? `Ukurasa ${historyPage} / ${Math.ceil(historyTotal / 20)}` : `Page ${historyPage} / ${Math.ceil(historyTotal / 20)}`}</span>
                  <button type="button" onClick={() => setHistoryPage((page) => Math.max(1, page - 1))} disabled={historyPage <= 1} aria-label={lang === "sw" ? "Ukurasa uliopita" : "Previous page"} className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" onClick={() => setHistoryPage((page) => Math.min(Math.ceil(historyTotal / 20), page + 1))} disabled={historyPage >= Math.ceil(historyTotal / 20)} aria-label={lang === "sw" ? "Ukurasa unaofuata" : "Next page"} className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </nav>
            )}
          </div>
        )}
        {view === "pos" && cart.length > 0 && (
          <button
            onClick={() => cartPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="fixed bottom-3 left-4 right-4 z-20 flex min-h-14 items-center justify-between rounded-xl bg-gray-950 px-4 text-white shadow-xl lg:hidden"
          >
            <span className="flex items-center gap-2 text-sm font-semibold"><ShoppingCart className="h-4 w-4" />{cart.reduce((sum, item) => sum + item.quantity, 0)} {lang === "sw" ? "bidhaa" : "items"}</span>
            <span className="text-sm font-bold">{formatTZS(total)} · {lang === "sw" ? "Fungua cart" : "View cart"}</span>
          </button>
        )}
      </div>
      {scannerOpen && <BarcodeScanner onDetected={(value) => handleBarcode(value, "CAMERA")} onClose={() => setScannerOpen(false)} />}
      {completedSale && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-green-100 text-green-700"><Check className="h-6 w-6" /></span><div><h2 className="font-bold text-gray-950">{lang === "sw" ? "Mauzo yamekamilika" : "Sale completed"}</h2><p className="text-sm font-semibold text-brand-700">{receiptLabel(completedSale)}</p></div></div>
              <button onClick={() => { setCompletedSale(null); setCompletedChange(null); }} aria-label={lang === "sw" ? "Funga" : "Close"} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
            </div>
            <div className="my-4 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">{lang === "sw" ? "Jumla" : "Total"}</span><strong>{formatTZS(completedSale.totalAmount)}</strong></div>
              <div className="mt-2 flex justify-between"><span className="text-gray-500">{lang === "sw" ? "Malipo" : "Payment"}</span><span>{t(PAYMENT_METHODS.find((method) => method.value === completedSale.paymentMethod)?.labelKey || "sales.cash", lang)}</span></div>
              {completedChange != null && completedChange > 0 && <div className="mt-2 flex justify-between text-green-800"><span>{lang === "sw" ? "Chenji" : "Change"}</span><strong>{formatTZS(completedChange)}</strong></div>}
            </div>
            <button onClick={() => shareReceipt(completedSale, completedChange)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-3 font-semibold text-white hover:bg-green-700"><MessageCircle className="h-5 w-5" />{lang === "sw" ? "Tuma risiti kwa WhatsApp" : "Share receipt on WhatsApp"}</button>
            <ReceiptActions sale={completedSale} shopName={shopName} lang={lang} change={completedChange} />
            <p className="mt-2 text-center text-xs text-gray-500">{lang === "sw" ? "Kwa printer ya Bluetooth, chagua printer yako kwenye print dialog." : "For a Bluetooth printer, choose your paired printer in the print dialog."}</p>
            <button onClick={() => { setCompletedSale(null); setCompletedChange(null); setView("history"); }} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700"><ReceiptText className="h-4 w-4" />{lang === "sw" ? "Fungua historia" : "View sale history"}</button>
          </div>
        </div>
      )}
      {restockProduct && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 p-3 sm:items-center sm:justify-center">
          <div role="dialog" aria-modal="true" aria-labelledby="pos-restock-title" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div><h2 id="pos-restock-title" className="font-bold text-gray-950">{lang === "sw" ? "Ongeza stock" : "Restock"}: {restockProduct.name}</h2><p className="mt-1 text-sm text-gray-500">{lang === "sw" ? "Idadi hii itaingia kwenye historia ya stock." : "This quantity will be recorded in stock history."}</p></div>
              <button aria-label={lang === "sw" ? "Funga" : "Close"} onClick={() => setRestockProduct(null)} className="rounded-lg p-2 text-gray-500"><X className="h-5 w-5" /></button>
            </div>
            <label className="mt-4 grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Idadi inayoingia" : "Quantity received"}</span><input autoFocus type="number" min="1" step="1" inputMode="numeric" value={restockQuantity} onChange={(event) => setRestockQuantity(event.target.value)} className="rounded-lg border border-gray-300 px-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" /></label>
            <button disabled={restocking || !restockQuantity} onClick={restockFromPos} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white disabled:opacity-50"><PackagePlus className="h-5 w-5" />{restocking ? (lang === "sw" ? "Inahifadhi..." : "Saving...") : (lang === "sw" ? "Hifadhi stock" : "Save stock")}</button>
          </div>
        </div>
      )}
      {returnTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="sale-return-title" className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-4 shadow-2xl sm:p-6">
            <header className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
              <div><h2 id="sale-return-title" className="text-lg font-bold text-gray-950">{lang === "sw" ? "Rejesha bidhaa au huduma" : "Return a product or service"}</h2><p className="mt-1 text-sm text-gray-600">{receiptLabel(returnTarget)} · {lang === "sw" ? "Rejesho linahifadhiwa kama tukio tofauti." : "The return is recorded as a separate dated event."}</p></div>
              <button type="button" aria-label={lang === "sw" ? "Funga" : "Close"} onClick={() => { setReturnTarget(null); setReturnRequestKey(""); }} disabled={savingReturn} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
            </header>
            <div className="mt-4 space-y-3">
              {returnTarget.items.map((item) => {
                const draft = returnLines.find((line) => line.saleItemId === item.id);
                if (!draft) return null;
                const remaining = item.quantity - item.returnedQuantity;
                if (remaining <= 0) return null;
                const cannotRestock = item.stockBatch ? batchExpired(item.stockBatch) : Boolean(item.product?.batchTracked);
                return <div key={item.id} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold text-gray-900">{item.product?.name || item.name || (lang === "sw" ? "Huduma" : "Service")}</p><p className="text-xs text-gray-500">{lang === "sw" ? `Zimerudishwa ${item.returnedQuantity}/${item.quantity}` : `Returned ${item.returnedQuantity}/${item.quantity}`} · {formatTZS(Math.round(item.totalPrice / item.quantity))} {lang === "sw" ? "kwa kipande (wastani)" : "per unit (average)"}</p></div>
                  {item.stockBatch && <p className="mt-1 text-xs text-gray-600">Batch {batchLabel(item.stockBatch)}</p>}
                  {cannotRestock && <p className="mt-1 text-xs font-medium text-amber-800">{lang === "sw" ? "Rejesho hili halitarudi kwenye stock: batch imeisha muda au haijulikani." : "This return cannot be restocked: the batch is expired or unknown."}</p>}
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Idadi inayorejeshwa" : "Quantity returned"}</span><input type="number" min="0" max={remaining} step="1" inputMode="numeric" value={draft.quantity} onChange={(event) => setReturnLines((lines) => lines.map((line) => line.saleItemId === item.id ? { ...line, quantity: event.target.value, ...(item.productId ? { restockQuantity: cannotRestock ? "0" : event.target.value, damagedQuantity: cannotRestock ? event.target.value : "0" } : {}) } : line))} className="h-10 rounded-lg border border-gray-300 px-2 text-base text-gray-900" /></label>
                    {item.productId ? <>
                      <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Inauzika, rudisha stock" : "Sellable, restock"}</span><input type="number" min="0" max={Number(draft.quantity || 0)} step="1" inputMode="numeric" disabled={cannotRestock} value={draft.restockQuantity} onChange={(event) => setReturnLines((lines) => lines.map((line) => line.saleItemId === item.id ? { ...line, restockQuantity: event.target.value } : line))} className="h-10 rounded-lg border border-gray-300 px-2 text-base text-gray-900" /></label>
                      <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Imeharibika" : "Damaged / write-off"}</span><input type="number" min="0" max={Number(draft.quantity || 0)} step="1" inputMode="numeric" value={draft.damagedQuantity} onChange={(event) => setReturnLines((lines) => lines.map((line) => line.saleItemId === item.id ? { ...line, damagedQuantity: event.target.value } : line))} className="h-10 rounded-lg border border-gray-300 px-2 text-base text-gray-900" /></label>
                    </> : <p className="col-span-1 self-end pb-2 text-xs text-gray-500">{lang === "sw" ? "Huduma hii haiathiri stock." : "Service line; inventory is not affected."}</p>}
                  </div>
                </div>;
              })}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium text-gray-700 sm:col-span-2"><span>{lang === "sw" ? "Sababu ya kurejesha" : "Return reason"}</span><textarea value={returnReason} onChange={(event) => setReturnReason(event.target.value)} maxLength={500} rows={2} className="rounded-lg border border-gray-300 px-3 py-2" /></label>
              <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Njia ya kurejesha pesa (ikiwa inalipwa)" : "Refund method (if money is paid back)"}</span><select value={returnMethod} onChange={(event) => setReturnMethod(event.target.value)} className="h-11 rounded-lg border border-gray-300 bg-white px-3"><option value="">{lang === "sw" ? "Haijachaguliwa / deni pekee" : "Not selected / debt reduction only"}</option>{PAYMENT_METHODS.filter((method) => method.value !== "CREDIT").map((method) => <option key={method.value} value={method.value}>{t(method.labelKey, lang)}</option>)}</select></label>
              <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Namba ya kumbukumbu ya malipo" : "Refund payment reference"}</span><input value={returnPaymentRef} onChange={(event) => setReturnPaymentRef(event.target.value)} maxLength={120} className="h-11 rounded-lg border border-gray-300 px-3" /></label>
            </div>
            <p className="mt-3 rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-950">{lang === "sw" ? "Bidhaa zinazouzeka zitarudi kwenye stock; zilizoharibika hazitarudi. Kwa mauzo ya mkopo, kiasi kisicholipwa kitapunguzwa kwanza na salio lililolipwa litarejeshwa kwa njia uliyochagua. Ukipoteza mtandao baada ya kuhifadhi, tuma ombi lilelile tena bila kubadilisha taarifa." : "Sellable items return to stock; damaged items do not. For credit sales, the unpaid balance is reduced first and any already-collected balance is refunded using the method selected. If the connection drops after saving, retry the same details unchanged."}</p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingReturn} onClick={() => { setReturnTarget(null); setReturnRequestKey(""); }} className="min-h-11 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-700 disabled:opacity-50">{lang === "sw" ? "Ghairi" : "Cancel"}</button>
              <button type="button" disabled={savingReturn} onClick={() => void submitReturn()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white disabled:opacity-50"><Check className="h-4 w-4" />{savingReturn ? (lang === "sw" ? "Inahifadhi..." : "Saving...") : (lang === "sw" ? "Hifadhi rejesho" : "Save return")}</button>
            </div>
          </section>
        </div>
      )}
      {returnReversalTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="return-correction-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-2xl sm:p-6">
            <header className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
              <div>
                <h2 id="return-correction-title" className="text-lg font-bold text-gray-950">{lang === "sw" ? "Sahihisha rejesho" : "Correct customer return"}</h2>
                <p className="mt-1 text-sm text-gray-600">{receiptLabel(returnReversalTarget.sale)} · {formatTZS(returnReversalTarget.entry.totalAmount)}</p>
              </div>
              <button type="button" aria-label={lang === "sw" ? "Funga" : "Close"} onClick={() => setReturnReversalTarget(null)} disabled={savingReturnReversal} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
            </header>
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm leading-5 text-amber-950">{lang === "sw"
              ? "Hii itaongeza tena mauzo na faida, kuondoa bidhaa zilizorudishwa kutoka stock, na kurudisha deni lililopunguzwa. Rejesho la pesa taslimu linahitaji shift iliyo wazi."
              : "This adds the return back to sales and profit, removes restocked items from inventory, and restores any debt reduction. Cash recovery requires an open shift."}</p>
            {returnReversalTarget.entry.refundAmount > 0 && <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Njia ambayo pesa ilipokelewa tena" : "How the refund was actually recovered"}</span><select value={returnRecoveryMethod} onChange={(event) => setReturnRecoveryMethod(event.target.value)} className="h-11 rounded-lg border border-gray-300 bg-white px-3"><option value="">{lang === "sw" ? "Chagua njia" : "Choose method"}</option>{PAYMENT_METHODS.filter((method) => method.value !== "CREDIT").map((method) => <option key={method.value} value={method.value}>{t(method.labelKey, lang)}</option>)}</select></label>
              <label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Kumbukumbu ya kupokea pesa" : "Recovery reference"}</span><input value={returnRecoveryRef} onChange={(event) => setReturnRecoveryRef(event.target.value)} maxLength={120} className="h-11 rounded-lg border border-gray-300 px-3" /></label>
            </div>}
            <label className="mt-4 grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Sababu ya marekebisho" : "Correction reason"}</span><textarea value={returnReversalReason} onChange={(event) => setReturnReversalReason(event.target.value)} maxLength={500} rows={3} className="rounded-lg border border-gray-300 px-3 py-2" /></label>
            <p className="mt-3 text-xs leading-5 text-gray-600">{lang === "sw"
              ? "Rejesho la awali halifutwi. Rekodi hii mpya inahifadhi sababu na tarehe. Thibitisha kuwa bidhaa inayouzeka bado ipo stock na pesa iliyorejeshwa imepokelewa kweli."
              : "The original return is never deleted. This new record preserves the reason and date. Confirm the sellable item is still in stock and any refunded money was actually recovered."}</p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingReturnReversal} onClick={() => setReturnReversalTarget(null)} className="min-h-11 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-700 disabled:opacity-50">{lang === "sw" ? "Ghairi" : "Cancel"}</button>
              <button type="button" disabled={savingReturnReversal || !returnReversalReason.trim() || (returnReversalTarget.entry.refundAmount > 0 && !returnRecoveryMethod)} onClick={() => void submitReturnReversal()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white disabled:opacity-50"><Check className="h-4 w-4" />{savingReturnReversal ? (lang === "sw" ? "Inahifadhi..." : "Saving...") : (lang === "sw" ? "Hifadhi marekebisho" : "Save correction")}</button>
            </div>
          </section>
        </div>
      )}
      {unknownBarcode && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl"><h2 className="font-bold text-gray-900">{lang === "sw" ? "Barcode haijapatikana" : "This barcode was not found."}</h2><p className="mt-2 text-sm text-gray-600">{unknownBarcode}</p><div className="mt-4 flex gap-2"><button onClick={() => { setSearch(unknownBarcode); setProductPage(1); setUnknownBarcode(null); }} className="flex-1 rounded-lg border border-gray-300 py-2 text-sm font-semibold">{lang === "sw" ? "Tafuta" : "Search manually"}</button><button onClick={() => { window.location.href = `/inventory?barcode=${encodeURIComponent(unknownBarcode)}&action=add`; }} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-semibold text-white">{lang === "sw" ? "Ongeza bidhaa" : "Add new product"}</button></div><button onClick={() => setUnknownBarcode(null)} className="mt-3 w-full text-sm text-gray-500">{t("common.cancel", lang)}</button></div></div>}
      {scannedProduct && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl"><h2 className="font-bold text-gray-900">{lang === "sw" ? "Bidhaa imescanwa" : "Product scanned"}</h2><p className="mt-2 text-sm text-gray-600">{scannedProduct.name}</p><div className="mt-4 flex gap-2"><button onClick={() => setScannedProduct(null)} className="flex-1 rounded-lg border border-gray-300 py-2 text-sm font-semibold">{t("common.cancel", lang)}</button><button onClick={() => { addToCart(scannedProduct); setScannedProduct(null); toast(lang === "sw" ? "Bidhaa imeongezwa." : "Product added.", "success"); }} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-semibold text-white">{lang === "sw" ? "Ongeza cart" : "Add to cart"}</button></div></div></div>}
    </>
  );
}
