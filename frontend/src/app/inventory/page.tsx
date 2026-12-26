"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import AppShell from "@/components/layout/AppShell";
import Link from "next/link";
import { ApiError, api, formatTZS, getCurrentSession, selectedBranchId, type ApiErrorDetail } from "@/lib/api";
import { clearPendingProductCreate, loadPendingProductCreate, savePendingProductCreate } from "@/lib/pendingProductCreate";
import { t, useLang } from "@/lib/i18n";
import {
  Plus,
  Search,
  AlertTriangle,
  Edit2,
  Package,
  X,
  ArrowUp,
  ArrowDown,
  CalendarClock,
  Trash2,
  ScanLine,
  Printer,
  MoreVertical,
  Eye,
  EyeOff,
  Share2,
  Download,
  FileDown,
  FileUp,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { BarcodeScanner } from "@/components/barcode/BarcodeScanner";
import { LabelComposer } from "@/components/labels/LabelComposer";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import type { BarcodeType } from "@/components/labels/types";
import { activePromotionPrice, toLocalDateTimeInput } from "@/lib/productPricing";
import { batchExpired, sellableUnits, type BatchAvailability } from "@/lib/stockBatches";
import { InventoryBatchPanel, OpenBatchForm } from "./InventoryBatchPanel";
import ProductDesigns from "./ProductDesigns";

interface Product extends BatchAvailability {
  variantGroupId?: string | null;
  id: string;
  name: string;
  labelName?: string | null;
  sku?: string;
  unit: string;
  buyingPrice: number;
  sellingPrice: number;
  promotionPrice?: number | null;
  promotionStartsAt?: string | null;
  promotionEndsAt?: string | null;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
  currentStock: number;
  minimumStock: number;
  isActive: boolean;
  isCatalogVisible?: boolean;
  isInternalUse?: boolean;
  expiryDate?: string | null;
  doesNotExpire: boolean;
  supplier?: { id: string; name: string; phone: string };
  barcode?: string | null;
  manufacturerBarcode?: string | null;
  internalBarcode?: string | null;
  barcodeType?: BarcodeType | null;
  barcodeGenerated?: boolean;
}

interface Supplier {
  id: string;
  name: string;
  phone: string;
}

interface ProductPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

type StockStatus = "ALL" | "LOW" | "OUT" | "IN_STOCK";
type ExpiryFilter = "ALL" | "EXPIRING_SOON" | "EXPIRED";
type ProductUsage = "ALL" | "FOR_SALE" | "INTERNAL";
type InventoryExportField = "name" | "labelName" | "sku" | "unit" | "buyingPrice" | "sellingPrice" | "wholesalePrice" | "currentStock" | "minimumStock" | "supplier" | "barcode" | "manufacturerBarcode" | "internalBarcode" | "expiryDate" | "doesNotExpire" | "isInternalUse" | "isCatalogVisible";

interface ProductFormState {
  name: string;
  labelName: string;
  sku: string;
  generateSku: boolean;
  unit: string;
  buyingPrice: string;
  sellingPrice: string;
  promotionPrice: string;
  promotionStartsAt: string;
  promotionEndsAt: string;
  wholesalePrice: string;
  wholesaleMinQty: string;
  currentStock: string;
  minimumStock: string;
  supplierId: string;
  expiryDate: string;
  doesNotExpire: boolean;
  isCatalogVisible: boolean;
  isInternalUse: boolean;
  barcode: string;
  barcodeType: string;
  generateBarcode: boolean;
}

interface ProductCreateBody extends Record<string, unknown> {
  createRequestId: string;
}

const INITIAL_PRODUCT_FORM: ProductFormState = {
  name: "", labelName: "", sku: "", generateSku: false, unit: "pcs", buyingPrice: "", sellingPrice: "",
  promotionPrice: "", promotionStartsAt: "", promotionEndsAt: "", wholesalePrice: "", wholesaleMinQty: "",
  currentStock: "0", minimumStock: "5", supplierId: "", expiryDate: "", doesNotExpire: false,
  isCatalogVisible: true, isInternalUse: false, barcode: "", barcodeType: "", generateBarcode: false,
};

function productCreateScope(user: { id?: string; staff?: { id?: string }; shop?: { id?: string } }) {
  const actor = user.staff?.id ? `staff:${user.staff.id}` : user.id ? `user:${user.id}` : null;
  if (!actor || !user.shop?.id) return null;
  return `${actor}|${user.shop.id}|${selectedBranchId()}`;
}

function uncertainProductSaveMessage(lang: string, savedForReload: boolean) {
  const message = lang === "sw"
    ? "Muunganisho umekatika na hatujathibitisha kama bidhaa imehifadhiwa. Usibadilishe maelezo; bonyeza Hifadhi tena ili kuthibitisha au kukamilisha uhifadhi huo salama."
    : "The connection was interrupted and we couldn't confirm whether the product was saved. Don't change the details; press Save again to safely confirm or complete this save.";
  if (savedForReload) return message;
  return lang === "sw"
    ? `${message} Maelezo ya jaribio hayajahifadhiwa kwa kufungua upya ukurasa; acha kichupo hiki wazi.`
    : `${message} This browser couldn't preserve the retry across a reload; keep this tab open.`;
}

const INVENTORY_EXPORT_FIELDS: Array<{ key: InventoryExportField; header: string; en: string; sw: string; financial?: boolean; default?: boolean }> = [
  { key: "name", header: "product_name", en: "Product name", sw: "Jina la bidhaa", default: true },
  { key: "labelName", header: "label_name", en: "Label name", sw: "Jina la lebo" },
  { key: "sku", header: "sku", en: "SKU / code", sw: "SKU / nambari", default: true },
  { key: "unit", header: "unit", en: "Unit", sw: "Kipimo", default: true },
  { key: "currentStock", header: "stock_on_hand", en: "Stock on hand", sw: "Hifadhi iliyopo", default: true },
  { key: "minimumStock", header: "minimum_stock", en: "Minimum stock", sw: "Hifadhi ya chini", default: true },
  { key: "buyingPrice", header: "buying_price_tzs", en: "Buying price (TZS)", sw: "Bei ya kununua (TZS)", financial: true, default: true },
  { key: "sellingPrice", header: "selling_price_tzs", en: "Selling price (TZS)", sw: "Bei ya kuuza (TZS)", financial: true, default: true },
  { key: "wholesalePrice", header: "wholesale_price_tzs", en: "Wholesale price (TZS)", sw: "Bei ya jumla (TZS)", financial: true },
  { key: "supplier", header: "supplier", en: "Supplier", sw: "Msambazaji", default: true },
  { key: "barcode", header: "barcode", en: "Barcode", sw: "Barcode" },
  { key: "manufacturerBarcode", header: "manufacturer_barcode", en: "Manufacturer barcode", sw: "Barcode ya mtengenezaji" },
  { key: "internalBarcode", header: "internal_barcode", en: "Internal barcode", sw: "Barcode ya ndani" },
  { key: "expiryDate", header: "expiry_date", en: "Expiry date", sw: "Tarehe ya kuisha" },
  { key: "doesNotExpire", header: "does_not_expire", en: "Does not expire", sw: "Haiishi muda" },
  { key: "isInternalUse", header: "internal_use_only", en: "Internal use only", sw: "Matumizi ya ndani tu" },
  { key: "isCatalogVisible", header: "visible_in_catalog", en: "Visible in catalog", sw: "Inaonekana kwenye katalogi" },
];

interface StockSummary {
  total: number;
  lowStock: number;
  outOfStock: number;
  inStock: number;
  expiringSoon: number;
  expired: number;
}

const PRODUCTS_PER_PAGE = 50;

function expiryStatus(p: Product, lang: string): { label: string; color: string } | null {
  if (p.batchTracked && p.batches?.some((batch) => batchExpired(batch))) return { label: lang === "sw" ? "Mafungu yaliyoisha muda" : "Expired batches", color: "bg-red-100 text-red-700" };
  if (p.doesNotExpire) return { label: lang === "en" ? "Does not expire" : "Haiishi muda", color: "bg-gray-100 text-gray-500" };
  const expiry = p.batchTracked ? p.batches?.[0]?.expiryDate : p.expiryDate;
  if (!expiry) return null;
  const exp = new Date(expiry);
  const dateKey = (date: Date) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  };
  const daysLeft = (dateKey(exp) - dateKey(new Date())) / 86400000;
  if (daysLeft < 0) return { label: lang === "en" ? "Expired" : "Imekwisha muda", color: "bg-red-100 text-red-700" };
  if (daysLeft <= 30) return {
    label: lang === "en" ? `Expires in ${daysLeft} days` : `Inaisha siku ${daysLeft}`,
    color: "bg-orange-100 text-orange-700",
  };
  return { label: exp.toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-US", { timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short", year: "numeric" }), color: "bg-green-100 text-green-700" };
}

export default function InventoryPage() {
  return <AppShell><InventoryContent /></AppShell>;
}

function InventoryContent() {
  const lang = useLang();
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("search") || "";
  });
  const [settledSearch, setSettledSearch] = useState(search);
  const [assistantAction] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("action") || "";
  });
  const [stockStatus, setStockStatus] = useState<StockStatus>(() => {
    if (typeof window === "undefined") return "ALL";
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("stockStatus");
    if (["ALL", "LOW", "OUT", "IN_STOCK"].includes(requested || "")) return requested as StockStatus;
    return params.get("lowStock") === "true" ? "LOW" : "ALL";
  });
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>(() => {
    if (typeof window === "undefined") return "ALL";
    const requested = new URLSearchParams(window.location.search).get("expiryStatus");
    return ["ALL", "EXPIRING_SOON", "EXPIRED"].includes(requested || "") ? requested as ExpiryFilter : "ALL";
  });
  const [usage, setUsage] = useState<ProductUsage>(() => {
    if (typeof window === "undefined") return "ALL";
    const requested = new URLSearchParams(window.location.search).get("usage");
    return requested === "FOR_SALE" || requested === "INTERNAL" ? requested : "ALL";
  });
  const [supplierId, setSupplierId] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("supplierId") || "";
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pagination, setPagination] = useState<ProductPagination>({
    page: 1,
    limit: PRODUCTS_PER_PAGE,
    total: 0,
    totalPages: 0,
  });
  const [stockSummary, setStockSummary] = useState<StockSummary | null>(null);
  const [stockSummaryError, setStockSummaryError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [openingBatchProduct, setOpeningBatchProduct] = useState<Product | null>(null);
  const [deleteProduct, setDeleteProduct] = useState<Product | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [actionMenuProductId, setActionMenuProductId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormState>(INITIAL_PRODUCT_FORM);
  const [adjustForm, setAdjustForm] = useState({ type: "IN", quantity: "", note: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [uncertainEdit, setUncertainEdit] = useState<{ latest: Product | null } | null>(null);
  const [checkingEdit, setCheckingEdit] = useState(false);
  const [listError, setListError] = useState("");
  const latestLoad = useRef(0);
  const productLoadController = useRef<AbortController | null>(null);
  const mutationInFlight = useRef(false);
  const adjustRequestRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const createRequestId = useRef<string | null>(null);
  const createPendingUncertain = useRef(false);
  const pendingCreateBody = useRef<ProductCreateBody | null>(null);
  const pendingCreateForm = useRef<ProductFormState | null>(null);
  const productCreateScopeRef = useRef<string | null>(null);
  const [canViewFinancials, setCanViewFinancials] = useState(false);
  const [canManageInventory, setCanManageInventory] = useState(false);
  const [canViewSellingPrices, setCanViewSellingPrices] = useState(false);
  const [canManageCatalog, setCanManageCatalog] = useState(false);
  const [canExportInventory, setCanExportInventory] = useState(false);
  const [isFoodBusiness, setIsFoodBusiness] = useState(false);
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [showCsvExport, setShowCsvExport] = useState(false);
  const [csvExporting, setCsvExporting] = useState(false);
  const [csvExportFields, setCsvExportFields] = useState<InventoryExportField[]>([]);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvErrors, setCsvErrors] = useState<ApiErrorDetail[]>([]);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [stockCount, setStockCount] = useState<{ id: string; items: Array<{ id: string; expected: number; counted: number; product: { id: string; name: string; barcode?: string | null; unit: string } }> } | null>(null);
  const [stockCountScannerOpen, setStockCountScannerOpen] = useState(false);
  const [stockCountCode, setStockCountCode] = useState("");

  const summaryController = useRef<AbortController | null>(null);
  const fetchStockSummary = useCallback(async () => {
    summaryController.current?.abort();
    const controller = new AbortController();
    summaryController.current = controller;
    try {
      const data = await api.get<{ summary: StockSummary }>("/products/summary", undefined, controller.signal);
      if (controller.signal.aborted) return;
      if (!data.summary || typeof data.summary !== "object") return;
      setStockSummary({
        total: Number(data.summary.total) || 0,
        lowStock: Number(data.summary.lowStock) || 0,
        outOfStock: Number(data.summary.outOfStock) || 0,
        inStock: Number(data.summary.inStock) || 0,
        expiringSoon: Number(data.summary.expiringSoon) || 0,
        expired: Number(data.summary.expired) || 0,
      });
      setStockSummaryError(false);
    } catch {
      if (!controller.signal.aborted) setStockSummaryError(true);
    } finally {
      if (summaryController.current === controller) summaryController.current = null;
    }
  }, []);

  const fetchProducts = useCallback(async (refreshSummary = false) => {
    const requestId = ++latestLoad.current;
    productLoadController.current?.abort();
    const controller = new AbortController();
    productLoadController.current = controller;
    setLoading(true);
    setListError("");
    try {
      const params = new URLSearchParams();
      if (settledSearch) params.set("search", settledSearch);
      params.set("page", String(currentPage));
      params.set("limit", String(PRODUCTS_PER_PAGE));
      if (stockStatus !== "ALL") params.set("stockStatus", stockStatus);
      if (expiryFilter !== "ALL") params.set("expiryStatus", expiryFilter);
      if (usage !== "ALL") params.set("usage", usage);
      if (supplierId) params.set("supplierId", supplierId);
      const data = await api.get<{ products: Product[]; pagination?: ProductPagination }>(`/products?${params}`, lang, controller.signal);
      if (requestId !== latestLoad.current) return;
      const nextPagination = data.pagination || {
        page: currentPage,
        limit: PRODUCTS_PER_PAGE,
        total: data.products.length,
        totalPages: data.products.length ? 1 : 0,
      };
      if (nextPagination.totalPages > 0 && currentPage > nextPagination.totalPages) {
        setCurrentPage(nextPagination.totalPages);
        return;
      }
      setProducts(data.products);
      setPagination(nextPagination);
      setListError("");
      if (refreshSummary) await fetchStockSummary();
    } catch (value: unknown) {
      if (!controller.signal.aborted && requestId === latestLoad.current) {
        const message = value instanceof Error ? value.message : (lang === "sw" ? "Imeshindikana kupakia bidhaa." : "Could not load products.");
        setListError(message);
        toast(message, "error");
      }
    } finally {
      if (productLoadController.current === controller) productLoadController.current = null;
      if (!controller.signal.aborted && requestId === latestLoad.current) setLoading(false);
    }
  }, [settledSearch, stockStatus, expiryFilter, usage, supplierId, currentPage, toast, lang, fetchStockSummary]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);
  useEffect(() => () => { latestLoad.current++; productLoadController.current?.abort(); }, []);
  useEffect(() => {
    void fetchStockSummary();
    return () => summaryController.current?.abort();
  }, [fetchStockSummary]);
  useEffect(() => {
    if (!listError && !stockSummaryError) return;
    const reconnect = () => {
      if (listError && !productLoadController.current) void fetchProducts();
      if (stockSummaryError && !summaryController.current) void fetchStockSummary();
    };
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [listError, stockSummaryError, fetchProducts, fetchStockSummary]);
  useEffect(() => {
    const timeout = window.setTimeout(() => setSettledSearch(search.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [search]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (search) params.set("search", search); else params.delete("search");
    if (stockStatus !== "ALL") params.set("stockStatus", stockStatus); else params.delete("stockStatus");
    if (expiryFilter !== "ALL") params.set("expiryStatus", expiryFilter); else params.delete("expiryStatus");
    if (usage !== "ALL") params.set("usage", usage); else params.delete("usage");
    if (supplierId) params.set("supplierId", supplierId); else params.delete("supplierId");
    // Retain legacy links when opened, but use the precise status filter going forward.
    params.delete("lowStock");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [search, stockStatus, expiryFilter, usage, supplierId]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (canManageInventory && params.get("action") === "add") {
      openAdd();
      setForm((current) => ({ ...current, barcode: params.get("barcode") || "" }));
    }
  // Intentional one-time handoff from the POS unknown-barcode prompt.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageInventory]);
  useEffect(() => {
    getCurrentSession<{ user: { id?: string; role: string; shop?: { id?: string; category?: string }; staff?: { id?: string; permissions?: { canViewReports?: boolean; canManageStock?: boolean; canSell?: boolean; canViewSalePrices?: boolean } } } }>()
      .then((data) => {
        const canManage = data.user.role === "ADMIN" || !data.user.staff || Boolean(data.user.staff.permissions?.canManageStock);
        setCanManageInventory(canManage);
        setCanViewSellingPrices(canManage || Boolean(data.user.staff?.permissions?.canSell || data.user.staff?.permissions?.canViewSalePrices || data.user.staff?.permissions?.canViewReports));
        const scope = canManage ? productCreateScope(data.user) : null;
        productCreateScopeRef.current = scope;
        if (scope) {
          const pending = loadPendingProductCreate<ProductFormState, ProductCreateBody>(scope);
          if (pending) {
            createRequestId.current = pending.requestId;
            pendingCreateBody.current = pending.body;
            pendingCreateForm.current = pending.form;
            createPendingUncertain.current = true;
            setForm(pending.form);
            setError(uncertainProductSaveMessage(lang, true));
            setShowForm(true);
          }
        }
        setCanViewFinancials(canManage && (data.user.role !== "MERCHANT" || !data.user.staff || Boolean(data.user.staff.permissions?.canViewReports)));
        setCanExportInventory(data.user.role === "ADMIN" || (data.user.role === "MERCHANT" && (!data.user.staff || Boolean(data.user.staff.permissions?.canManageStock))));
        setIsFoodBusiness(["bar", "restaurant"].includes(String(data.user.shop?.category || "").toLowerCase()));
        setCanManageCatalog(data.user.role === "MERCHANT" && !data.user.staff);
        if (canManage) api.get<{ suppliers: Supplier[] }>("/suppliers").then((d) => setSuppliers(d.suppliers)).catch((error) => {
          setSuppliers([]);
          if (!(error instanceof ApiError && error.status === 401)) {
            toast(error instanceof Error ? error.message : t("common.error", lang), "error");
          }
        });
      })
      .catch(() => { setCanViewFinancials(false); setCanManageInventory(false); setCanViewSellingPrices(false); setCanExportInventory(false); setIsFoodBusiness(false); setCanManageCatalog(false); });
  }, [toast, lang]);

  function openAdd() {
    setUncertainEdit(null);
    setEditProduct(null);
    if (!createPendingUncertain.current) {
      createRequestId.current = null;
      pendingCreateBody.current = null;
      pendingCreateForm.current = null;
      setForm(INITIAL_PRODUCT_FORM);
    } else {
      setError(lang === "sw"
        ? "Kuna uhifadhi wa bidhaa ambao haujathibitishwa. Kamilisha au jaribu tena uhifadhi huo kabla ya kuanza bidhaa nyingine."
        : "A product save is still unconfirmed. Complete or retry that save before starting another product.");
    }
    if (!createPendingUncertain.current) setError("");
    setShowForm(true);
  }

  function openEdit(p: Product) {
    if (createPendingUncertain.current) {
      setError(lang === "sw"
        ? "Kuna uhifadhi wa bidhaa ambao haujathibitishwa. Thibitisha kwanza kabla ya kuhariri bidhaa nyingine."
        : "A product save is still unconfirmed. Confirm it before editing another product.");
      setShowForm(true);
      return;
    }
    setEditProduct(p);
    setUncertainEdit(null);
    setForm({
      name: p.name, labelName: p.labelName || "", sku: p.sku || "", generateSku: false, unit: p.unit,
      buyingPrice: p.buyingPrice == null ? "" : String(p.buyingPrice), sellingPrice: String(p.sellingPrice),
      promotionPrice: p.promotionPrice != null ? String(p.promotionPrice) : "",
      promotionStartsAt: toLocalDateTimeInput(p.promotionStartsAt),
      promotionEndsAt: toLocalDateTimeInput(p.promotionEndsAt),
      wholesalePrice: p.wholesalePrice != null ? String(p.wholesalePrice) : "",
      wholesaleMinQty: p.wholesaleMinQty != null ? String(p.wholesaleMinQty) : "",
      currentStock: String(p.currentStock), minimumStock: String(p.minimumStock),
      supplierId: p.supplier?.id || "",
      expiryDate: p.expiryDate ? p.expiryDate.slice(0, 10) : "",
      doesNotExpire: p.doesNotExpire,
      isCatalogVisible: p.isCatalogVisible !== false,
      isInternalUse: p.isInternalUse === true,
      barcode: p.manufacturerBarcode || (p.barcodeType !== "INTERNAL" ? p.barcode || "" : ""), barcodeType: p.barcodeType || "", generateBarcode: false,
    });
    setError("");
    setShowForm(true);
  }

  async function handleSave() {
    if (mutationInFlight.current) return;
    if (uncertainEdit) return;
    setError("");
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setError(createPendingUncertain.current
        ? (lang === "sw" ? "Hakuna intaneti. Hatuwezi kuthibitisha uhifadhi uliopita bado; ungana na intaneti kisha ujaribu tena." : "You are offline. We cannot confirm the previous save yet; reconnect and try again.")
        : (lang === "sw" ? "Hakuna intaneti. Bidhaa haijahifadhiwa; ungana na intaneti kisha ujaribu tena. Acha ukurasa huu wazi ili usipoteze maelezo." : "You are offline. The product was not saved; reconnect and try again. Keep this page open to retain the details."));
      return;
    }
    if (!form.name.trim() || (canViewFinancials && form.buyingPrice === "") || (!form.isInternalUse && form.sellingPrice === "")) {
      setError(t("inventory.fieldRequired", lang));
      return;
    }
    const numericFields = [...(!form.isInternalUse || form.sellingPrice !== "" ? [form.sellingPrice] : []), form.minimumStock, ...(editProduct ? [] : [form.currentStock]), ...(canViewFinancials ? [form.buyingPrice] : [])];
    if (numericFields.some((value) => !Number.isInteger(Number(value)) || Number(value) < 0)) {
      setError(lang === "sw" ? "Bei na idadi ziwe namba kamili zisizo hasi." : "Prices and quantities must be whole, non-negative numbers.");
      return;
    }
    if (form.wholesalePrice !== "" && (!Number.isInteger(Number(form.wholesalePrice)) || Number(form.wholesalePrice) < 0)) {
      setError(lang === "sw" ? "Bei ya jumla iwe namba kamili isiyo hasi." : "Wholesale price must be a whole, non-negative number.");
      return;
    }
    const promotionValues = [form.promotionPrice, form.promotionStartsAt, form.promotionEndsAt];
    if (promotionValues.some(Boolean) && promotionValues.some((value) => !value)) {
      setError(lang === "sw" ? "Jaza bei ya ofa, muda wa kuanza na muda wa kumaliza." : "Enter the promotion price, start time, and end time together.");
      return;
    }
    if (form.promotionPrice && (!Number.isInteger(Number(form.promotionPrice)) || Number(form.promotionPrice) < 0 || Number(form.promotionPrice) >= Number(form.sellingPrice))) {
      setError(lang === "sw" ? "Bei ya ofa iwe namba kamili na iwe chini ya bei ya kawaida." : "Promotion price must be a whole amount below the regular selling price.");
      return;
    }
    if (form.promotionStartsAt && new Date(form.promotionStartsAt) >= new Date(form.promotionEndsAt)) {
      setError(lang === "sw" ? "Muda wa kumaliza ofa uwe baada ya muda wa kuanza." : "Promotion end time must be after its start time.");
      return;
    }
    mutationInFlight.current = true;
    setSaving(true);
    let pendingSavePersisted = false;
    try {
      const sharedBody = {
        name: form.name, labelName: form.labelName || null, sku: form.sku || undefined, generateSku: form.generateSku, unit: form.unit,
        ...(canViewFinancials ? { buyingPrice: Number(form.buyingPrice) } : {}), ...(!editProduct?.variantGroupId ? { sellingPrice: Number(form.sellingPrice || 0) } : {}),
        wholesalePrice: form.wholesalePrice === "" ? null : Number(form.wholesalePrice),
        wholesaleMinQty: form.wholesaleMinQty === "" ? null : Number(form.wholesaleMinQty),
        ...(canManageCatalog ? {
          promotionPrice: form.promotionPrice === "" ? null : Number(form.promotionPrice),
          promotionStartsAt: form.promotionStartsAt ? new Date(form.promotionStartsAt).toISOString() : null,
          promotionEndsAt: form.promotionEndsAt ? new Date(form.promotionEndsAt).toISOString() : null,
        } : {}),
        minimumStock: Number(form.minimumStock),
        supplierId: form.supplierId || undefined,
        doesNotExpire: form.doesNotExpire,
        ...(canManageCatalog ? { isCatalogVisible: form.isInternalUse ? false : form.isCatalogVisible, isInternalUse: form.isInternalUse } : {}),
        expiryDate: form.doesNotExpire ? null : (form.expiryDate || null),
        barcode: form.barcode || null,
        barcodeType: form.barcodeType || undefined,
        generateBarcode: form.generateBarcode,
      };
      let body: typeof sharedBody | ProductCreateBody = sharedBody;
      if (!editProduct) {
        const requestId = createRequestId.current || crypto.randomUUID();
        createRequestId.current = requestId;
        const retryBody = createPendingUncertain.current ? pendingCreateBody.current : null;
        if (createPendingUncertain.current && !retryBody) {
          setError(lang === "sw"
            ? "Maelezo ya jaribio salama hayapatikani. Usitume tena kwa sasa; wasiliana na msaada."
            : "The saved retry details are unavailable. Don't submit this product again yet; contact support.");
          return;
        }
        const createBody: ProductCreateBody = retryBody || {
          ...sharedBody,
          currentStock: Number(form.currentStock),
          createRequestId: requestId,
        };
        body = createBody;
        pendingCreateBody.current = createBody;
        if (!pendingCreateForm.current || !createPendingUncertain.current) pendingCreateForm.current = { ...form };
        const scope = productCreateScopeRef.current;
        pendingSavePersisted = Boolean(scope && savePendingProductCreate(scope, {
          requestId,
          form: pendingCreateForm.current,
          body: createBody,
          savedAt: Date.now(),
        }));
      }
      const response = editProduct
        ? await api.patch<{ product: Product }>(`/products/${editProduct.id}`, body, lang)
        : await api.post<{ product: Product }>("/products", body, lang);
      if (!response?.product?.id || (editProduct && response.product.id !== editProduct.id)) {
        throw new ApiError(t("auth.error.unexpectedResponse", lang), undefined, 200, undefined, "INVALID_RESPONSE");
      }
      if (editProduct) {
        setProducts((current) => current.map((product) => product.id === editProduct.id ? response.product : product));
      } else {
        setProducts((current) => [response.product, ...current]);
        if (productCreateScopeRef.current) clearPendingProductCreate(productCreateScopeRef.current);
        createRequestId.current = null;
        createPendingUncertain.current = false;
        pendingCreateBody.current = null;
        pendingCreateForm.current = null;
      }
      setShowForm(false);
      toast(editProduct ? (lang === "sw" ? "Bidhaa imebadilishwa." : "Product updated.") : (lang === "sw" ? "Bidhaa imeongezwa." : "Product added."), "success");
      await fetchProducts(true);
    } catch (e: unknown) {
      const uncertain = e instanceof ApiError && (["TIMEOUT", "NETWORK", "INVALID_RESPONSE"].includes(e.failureType || "") || (e.status || 0) >= 500);
      if (editProduct && uncertain) setUncertainEdit({ latest: null });
      if (!editProduct) {
        createPendingUncertain.current = uncertain;
        if (uncertain) {
          if (pendingCreateForm.current) setForm(pendingCreateForm.current);
          const scope = productCreateScopeRef.current;
          if (scope && createRequestId.current && pendingCreateForm.current && pendingCreateBody.current) {
            pendingSavePersisted = savePendingProductCreate(scope, {
              requestId: createRequestId.current,
              form: pendingCreateForm.current,
              body: pendingCreateBody.current,
              savedAt: Date.now(),
            });
          }
        } else {
          if (productCreateScopeRef.current) clearPendingProductCreate(productCreateScopeRef.current);
          createRequestId.current = null;
          pendingCreateBody.current = null;
          pendingCreateForm.current = null;
        }
      }
      const uncertainCreate = !editProduct && e instanceof ApiError && (["TIMEOUT", "NETWORK", "INVALID_RESPONSE"].includes(e.failureType || "") || (e.status || 0) >= 500);
      setError(editProduct && uncertain
        ? (lang === "sw" ? "Hatujathibitisha kama mabadiliko yamehifadhiwa. Angalia toleo la sasa kabla ya kutuma tena." : "We could not confirm whether the edit was saved. Check the current server version before saving again.")
        : uncertainCreate
        ? uncertainProductSaveMessage(lang, pendingSavePersisted)
        : e instanceof Error ? e.message : t("common.error", lang));
    } finally {
      setSaving(false);
      mutationInFlight.current = false;
    }
  }

  async function checkUncertainEdit() {
    if (!editProduct || checkingEdit) return;
    setCheckingEdit(true);
    try {
      const result = await api.get<{ product: Product }>(`/products/${encodeURIComponent(editProduct.id)}`, lang);
      if (!result.product?.id || result.product.id !== editProduct.id) throw new Error(t("auth.error.unexpectedResponse", lang));
      setUncertainEdit({ latest: result.product });
      setError("");
    } catch {
      setError(lang === "sw" ? "Imeshindikana kuangalia toleo la sasa. Unganisha intaneti kisha ujaribu tena." : "Could not check the current server version. Reconnect and try again.");
    } finally { setCheckingEdit(false); }
  }

  async function handleAdjust() {
    if (mutationInFlight.current) return;
    if (!adjustProduct || adjustForm.quantity === "") return;
    const quantity = Number(adjustForm.quantity);
    if (!Number.isFinite(quantity) || Math.abs(quantity - Math.round(quantity * 1000) / 1000) > 1e-9 || quantity < 0 || (adjustForm.type !== "ADJUSTMENT" && quantity === 0)) {
      toast(lang === "sw" ? "Weka kiasi chanya chenye decimal zisizozidi 3." : "Enter a valid quantity with at most 3 decimal places.", "error");
      return;
    }
    mutationInFlight.current = true;
    setSaving(true);
    const payload = {
      productId: adjustProduct.id,
      type: adjustForm.type,
      quantity: Math.round(quantity * 1000) / 1000,
      note: adjustForm.note.trim() || undefined,
    };
    const fingerprint = JSON.stringify(payload);
    if (!adjustRequestRef.current || adjustRequestRef.current.fingerprint !== fingerprint) {
      adjustRequestRef.current = { fingerprint, key: crypto.randomUUID() };
    }
    try {
      const response = await api.post<{ product: Product }>("/stock/adjust", {
        ...payload,
        requestKey: adjustRequestRef.current.key,
      }, lang);
      if (response?.product?.id !== payload.productId) {
        throw new ApiError(t("auth.error.unexpectedResponse", lang), undefined, 200, undefined, "INVALID_RESPONSE");
      }
      adjustRequestRef.current = null;
      setProducts((current) => current.map((product) => product.id === response.product.id ? response.product : product));
      setAdjustProduct(null);
      toast(lang === "sw" ? "Stock imebadilishwa." : "Stock updated.", "success");
      await fetchProducts(true);
    } catch (e: unknown) {
      const uncertain = e instanceof ApiError && (["NETWORK", "TIMEOUT", "INVALID_RESPONSE"].includes(e.failureType || "") || (e.status || 0) >= 500);
      if (uncertain) {
        toast(lang === "sw"
          ? "Jibu limepotea; mabadiliko yanaweza kuwa yamehifadhiwa. Jaribu tena bila kubadilisha taarifa ili kuangalia salama."
          : "The response was lost; the stock change may already be saved. Retry without changing the details to safely confirm it.", "error");
      } else {
        adjustRequestRef.current = null;
        toast(e instanceof Error ? e.message : t("common.error", lang), "error");
      }
    } finally {
      setSaving(false);
      mutationInFlight.current = false;
    }
  }

  async function toggleCatalogVisibility(product: Product) {
    if (mutationInFlight.current) return;
    const isCatalogVisible = product.isCatalogVisible === false;
    mutationInFlight.current = true;
    setSaving(true);
    try {
      const response = await api.patch<{ product: Product }>(`/products/${product.id}`, { isCatalogVisible });
      setProducts((current) => current.map((item) => item.id === product.id ? response.product : item));
      setActionMenuProductId(null);
      toast(isCatalogVisible
        ? (lang === "sw" ? "Bidhaa sasa inaonekana kwenye orodha ya umma." : "Product is now visible in the public catalog.")
        : (lang === "sw" ? "Bidhaa imefichwa kwenye orodha ya umma." : "Product hidden from the public catalog."), "success");
    } catch (error: unknown) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    } finally {
      setSaving(false);
      mutationInFlight.current = false;
    }
  }

  async function handleDeleteProduct() {
    if (!deleteProduct) return;
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    setSaving(true);
    setDeleteError("");
    try {
      await api.delete(`/products/${deleteProduct.id}`, lang);
      setProducts((prev) => prev.filter((p) => p.id !== deleteProduct.id));
      setDeleteProduct(null);
      toast(t("inventory.deleted", lang), "success");
      await fetchStockSummary();
    } catch (e: unknown) {
      const uncertain = e instanceof ApiError && ["NETWORK", "TIMEOUT"].includes(e.failureType || "");
      if (uncertain) {
        try {
          const result = await api.get<{ product: Product }>(`/products/${deleteProduct.id}`, lang);
          if (result.product.isActive === false) {
            setProducts((prev) => prev.filter((p) => p.id !== deleteProduct.id));
            setDeleteProduct(null);
            toast(t("inventory.deleted", lang), "success");
            await fetchStockSummary();
          } else {
            setDeleteError(lang === "sw"
              ? "Bidhaa bado ipo kwenye inventory. Unaweza kubonyeza Futa bidhaa tena; ombi hili ni salama kurudia."
              : "The product is still in inventory. You can press Delete product again; this operation is safe to retry.");
          }
        } catch (checkError: unknown) {
          if (checkError instanceof ApiError && checkError.status === 404) {
            setProducts((prev) => prev.filter((p) => p.id !== deleteProduct.id));
            setDeleteProduct(null);
            toast(t("inventory.deleted", lang), "success");
          } else {
            setDeleteError(lang === "sw"
              ? "Hatukuweza kuthibitisha kama bidhaa imefutwa. Dirisha limeachwa wazi; jaribu tena ukiwa na mtandao."
              : "We couldn't confirm whether the product was deleted. This dialog is still open; retry when your connection is back.");
          }
        }
      } else {
        setDeleteError(e instanceof Error ? e.message : t("common.error", lang));
      }
    } finally {
      setSaving(false);
      mutationInFlight.current = false;
    }
  }

  function downloadCsvTemplate() {
    const csv = [
      "name,labelName,sku,unit,buyingPrice,sellingPrice,currentStock,minimumStock,barcode,expiryDate,doesNotExpire,wholesaleEnabled,wholesalePrice,wholesaleMinQty,isInternalUse",
      "Sukari 1kg,Sukari 1kg,SKR001,pcs,2500,3000,10,5,,,true,false,,,false",
      "Mchele 1kg,Mchele 1kg,MCH001,kg,2200,2800,20,5,,,true,true,2500,5,false",
      "Layers feed,Layers feed,FEED001,bag,85000,,8,2,,,true,false,,,true",
    ].join("\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "dukapilot-products-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function openCsvExport() {
    setCsvExportFields(INVENTORY_EXPORT_FIELDS
      .filter((field) => field.default && (!field.financial || canViewFinancials))
      .map((field) => field.key));
    setShowCsvExport(true);
  }

  function csvCell(value: unknown) {
    const text = value == null ? "" : String(value);
    const safeText = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  }

  async function exportInventoryCsv() {
    const selectedFields = csvExportFields.filter((key) => canViewFinancials || !INVENTORY_EXPORT_FIELDS.find((field) => field.key === key)?.financial);
    if (!selectedFields.length || csvExporting) return;
    setCsvExporting(true);
    try {
      const pageSize = 200;
      const firstPage = await api.get<{ products: Product[]; pagination?: ProductPagination }>(`/products?page=1&limit=${pageSize}`, lang);
      if (!Array.isArray(firstPage.products)) throw new Error(lang === "sw" ? "Orodha ya bidhaa haijarudi katika muundo sahihi." : "The inventory response was not in the expected format.");
      const allProducts = [...firstPage.products];
      if (firstPage.pagination) {
        for (let page = 2; page <= firstPage.pagination.totalPages; page++) {
          const result = await api.get<{ products: Product[] }>(`/products?page=${page}&limit=${pageSize}`, lang);
          if (!Array.isArray(result.products)) throw new Error(lang === "sw" ? "Haikuwezekana kupakua bidhaa zote." : "Could not download every inventory page.");
          allProducts.push(...result.products);
        }
      } else {
        let page = 2;
        let previousPageSize = firstPage.products.length;
        while (previousPageSize === pageSize) {
          const result = await api.get<{ products: Product[] }>(`/products?page=${page}&limit=${pageSize}`, lang);
          if (!Array.isArray(result.products)) throw new Error(lang === "sw" ? "Haikuwezekana kupakua bidhaa zote." : "Could not download every inventory page.");
          allProducts.push(...result.products);
          previousPageSize = result.products.length;
          page++;
        }
      }

      const fieldByKey = new Map(INVENTORY_EXPORT_FIELDS.map((field) => [field.key, field]));
      const rows = allProducts.map((product) => selectedFields.map((key) => {
        switch (key) {
          case "name": return product.name;
          case "labelName": return product.labelName;
          case "sku": return product.sku;
          case "unit": return product.unit;
          case "buyingPrice": return product.buyingPrice;
          case "sellingPrice": return product.sellingPrice;
          case "wholesalePrice": return product.wholesalePrice;
          case "currentStock": return product.currentStock;
          case "minimumStock": return product.minimumStock;
          case "supplier": return product.supplier?.name;
          case "barcode": return product.barcode;
          case "manufacturerBarcode": return product.manufacturerBarcode;
          case "internalBarcode": return product.internalBarcode;
          case "expiryDate": return product.expiryDate ? product.expiryDate.slice(0, 10) : "";
          case "doesNotExpire": return product.doesNotExpire;
          case "isInternalUse": return Boolean(product.isInternalUse);
          case "isCatalogVisible": return product.isCatalogVisible !== false;
        }
      }));
      const header = selectedFields.map((key) => fieldByKey.get(key)?.header || key);
      const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `dukapilot-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setShowCsvExport(false);
      toast(lang === "sw" ? `Bidhaa ${allProducts.length} zimepakuliwa kwenye CSV.` : `Exported ${allProducts.length} inventory products to CSV.`, "success");
    } catch (exportError: unknown) {
      toast(exportError instanceof Error ? exportError.message : (lang === "sw" ? "Imeshindikana kupakua inventory." : "Could not export inventory."), "error");
    } finally {
      setCsvExporting(false);
    }
  }

  async function importCsv() {
    if (!csvFile || csvImporting) return;
    setCsvErrors([]);
    setCsvImporting(true);
    try {
      const csv = await csvFile.text();
      const result = await api.post<{ count: number }>("/products/import-csv", { csv }, lang);
      setShowCsvImport(false);
      setCsvFile(null);
      toast(lang === "sw" ? `Bidhaa ${result.count} zimeongezwa.` : `${result.count} products imported.`, "success");
      await fetchProducts(true);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === "PRODUCT_CSV_INVALID" && error.details?.length) {
        setCsvErrors(error.details);
        toast(lang === "sw" ? "Kuna makosa kwenye CSV. Angalia row na column hapa chini." : "This CSV has errors. See the row and column below.", "error");
        return;
      }
      toast(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kuingiza CSV." : "Could not import CSV."), "error");
    } finally {
      setCsvImporting(false);
    }
  }

  async function startStockCount() {
    try {
      const data = await api.post<{ count: NonNullable<typeof stockCount> }>("/stock-counts", {});
      setStockCount(data.count);
      toast(lang === "sw" ? "Uhesabuji umeanza. Scan bidhaa." : "Stock count started. Scan items.", "success");
    } catch (error: unknown) { toast(error instanceof Error ? error.message : "Could not start stock count", "error"); }
  }

  async function scanStockCount(barcode: string) {
    if (!stockCount) return;
    try {
      const data = await api.post<{ item: { productId: string; counted: number } }>(`/stock-counts/${stockCount.id}/scan`, { barcode });
      setStockCount((current) => current ? { ...current, items: current.items.map((item) => item.product.id === data.item.productId ? { ...item, counted: data.item.counted } : item) } : current);
      setStockCountCode(""); setStockCountScannerOpen(false);
      if (navigator.vibrate) navigator.vibrate(50);
    } catch (error: unknown) { toast(error instanceof Error ? error.message : "Barcode not found", "error"); }
  }

  async function finishStockCount(applyAdjustments: boolean) {
    if (!stockCount) return;
    try {
      await api.post(`/stock-counts/${stockCount.id}/finish`, { applyAdjustments });
      setStockCount(null); await fetchProducts(true);
      toast(applyAdjustments ? (lang === "sw" ? "Tofauti za stock zimetumika." : "Stock differences applied.") : (lang === "sw" ? "Uhesabuji umekamilika." : "Stock count completed."), "success");
    } catch (error: unknown) { toast(error instanceof Error ? error.message : "Could not finish stock count", "error"); }
  }

  const margin = (p: Product) =>
    p.sellingPrice > 0 ? (((p.sellingPrice - p.buyingPrice) / p.sellingPrice) * 100).toFixed(0) : "0";

  return (
    <>
      <div className="max-w-5xl mx-auto pb-24 lg:pb-6">
        {/* Header */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-gray-900">{t("inventory.title", lang)}</h1>
          <div className="flex flex-wrap gap-2">{canManageCatalog && <a href="/settings#catalog-sharing" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"><Share2 className="h-4 w-4" /><span>{lang === "sw" ? "Shiriki orodha" : "Share catalog"}</span></a>}{canExportInventory && <button onClick={openCsvExport} aria-label={lang === "sw" ? "Pakua inventory CSV" : "Export inventory CSV"} title={lang === "sw" ? "Pakua inventory CSV" : "Export inventory CSV"} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-700 hover:border-brand-300 hover:text-brand-700"><FileDown className="h-4 w-4" /><span>{lang === "sw" ? "Pakua CSV" : "Export CSV"}</span></button>}{canViewFinancials && <button onClick={startStockCount} aria-label="Start stock count" className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-600" title="Stock count"><ScanLine className="h-4 w-4" /></button>}{canViewFinancials && <button onClick={downloadCsvTemplate} aria-label={lang === "sw" ? "Pakua CSV template" : "Download CSV template"} title={lang === "sw" ? "Pakua CSV template" : "Download CSV template"} className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-600 hover:text-brand-700"><Download className="h-4 w-4" /></button>}{canViewFinancials && <button onClick={() => { setCsvFile(null); setCsvErrors([]); setShowCsvImport(true); }} className="flex items-center gap-2 rounded-lg border border-brand-300 bg-white px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"><FileUp className="h-4 w-4" /><span className="hidden sm:inline">{lang === "sw" ? "Ingiza CSV" : "Import CSV"}</span></button>}{canViewFinancials && <button onClick={openAdd} aria-label={t("inventory.addProduct", lang)} className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"><Plus className="w-4 h-4" /><span className="hidden sm:inline">{t("inventory.addProduct", lang)}</span></button>}</div>
        </div>

        {canManageCatalog && <ProductDesigns lang={lang} onSaved={() => { void fetchProducts(true); }} />}
        {canViewSellingPrices && <div className="mb-4 flex justify-end border-b border-gray-200 pb-3">
          <Link href="/inventory/services" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-brand-700"><Plus className="h-4 w-4" />{lang === "sw" ? "Huduma" : "Services"}</Link>
        </div>}

        {stockCount && <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 p-3"><div className="flex items-center justify-between gap-3"><div><p className="font-semibold text-brand-950">{lang === "sw" ? "Uhesabuji wa stock unaendelea" : "Stock count in progress"}</p><p className="text-xs text-brand-700">{stockCount.items.reduce((sum, item) => sum + item.counted, 0)} {lang === "sw" ? "zimescanwa" : "scanned"}</p></div><button onClick={() => setStockCountScannerOpen(true)} className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white">Scan</button></div><div className="mt-3 flex gap-2"><input value={stockCountCode} onChange={(event) => setStockCountCode(event.target.value)} onKeyDown={(event) => event.key === "Enter" && scanStockCount(stockCountCode)} placeholder="Barcode" className="min-w-0 flex-1 rounded-lg border border-brand-200 px-3 py-2 text-sm" /><button onClick={() => scanStockCount(stockCountCode)} className="rounded-lg border border-brand-300 px-3 text-sm font-semibold text-brand-800">Add</button></div><div className="mt-3 max-h-32 overflow-y-auto text-xs">{stockCount.items.filter((item) => item.counted > 0).map((item) => <div key={item.id} className="flex justify-between border-t border-brand-100 py-1"><span>{item.product.name}</span><span>{item.expected} / {item.counted} ({item.counted - item.expected >= 0 ? "+" : ""}{item.counted - item.expected})</span></div>)}</div><div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => finishStockCount(false)} className="rounded-lg border border-brand-300 py-2 text-sm font-semibold text-brand-800">{lang === "sw" ? "Maliza bila kubadili" : "Finish only"}</button><button onClick={() => finishStockCount(true)} className="rounded-lg bg-brand-700 py-2 text-sm font-semibold text-white">{lang === "sw" ? "Tumia tofauti" : "Apply differences"}</button></div></div>}

        {assistantAction && (
          <div className="mb-4 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm text-brand-900">
            <p className="font-semibold">
              {assistantAction === "restock"
                ? (lang === "sw" ? "DukaPilot imekufungua kwenye bidhaa ya kuagiza tena." : "DukaPilot opened the product that needs restocking.")
                : (lang === "sw" ? "DukaPilot imekufungua kwenye bidhaa ya kupromote." : "DukaPilot opened the product to promote.")}
            </p>
            <p className="mt-1 text-xs text-brand-700">
              {assistantAction === "restock"
                ? (lang === "sw" ? "Tumia kuongeza stock, kuunganisha supplier, au kurekebisha minimum stock." : "Use adjust stock, link a supplier, or update minimum stock.")
                : (lang === "sw" ? "Hakiki bei, margin, na stock kabla ya kuiweka mbele kwa wateja." : "Check price, margin, and stock before featuring it for customers.")}
            </p>
          </div>
        )}

        {/* Filters */}
        <div className="mb-4 space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              aria-label={t("inventory.search", lang)}
              placeholder={t("inventory.search", lang)}
              className="w-full border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div
            className="flex gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label={t("inventory.stockFilters", lang)}
          >
            {[
              { value: "ALL" as const, label: t("inventory.allProducts", lang), count: stockSummary?.total, icon: Package, active: "bg-brand-50 border-brand-300 text-brand-800" },
              { value: "LOW" as const, label: t("inventory.lowStockCount", lang), count: stockSummary?.lowStock, icon: AlertTriangle, active: "bg-amber-50 border-amber-300 text-amber-800" },
              { value: "OUT" as const, label: t("inventory.outOfStockCount", lang), count: stockSummary?.outOfStock, icon: X, active: "bg-red-50 border-red-300 text-red-800" },
              { value: "IN_STOCK" as const, label: t("inventory.inStock", lang), count: stockSummary?.inStock, icon: Package, active: "bg-emerald-50 border-emerald-300 text-emerald-800" },
            ].map((filter) => {
              const Icon = filter.icon;
              const isSelected = stockStatus === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => { setStockStatus(filter.value); setCurrentPage(1); }}
                  aria-pressed={isSelected}
                  className={`shrink-0 inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    isSelected ? filter.active : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{filter.label}</span>
                  <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums">{filter.count ?? "-"}</span>
                </button>
              );
            })}
          </div>

          {stockSummaryError && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span>{lang === "sw" ? "Takwimu za stock hazipatikani kwa sasa; namba hazionyeshi sifuri." : "Stock counts are unavailable right now; unavailable does not mean zero."}</span>
              <button type="button" onClick={() => { void fetchStockSummary(); }} className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-amber-950 underline underline-offset-2">
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {lang === "sw" ? "Jaribu tena" : "Retry"}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="min-w-0">
              <span className="sr-only">{lang === "sw" ? "Matumizi ya bidhaa" : "Product use"}</span>
              <select value={usage} onChange={(event) => { setUsage(event.target.value as ProductUsage); setCurrentPage(1); }} aria-label={lang === "sw" ? "Matumizi ya bidhaa" : "Product use"} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500">
                <option value="ALL">{lang === "sw" ? "Bidhaa zote" : "All products"}</option>
                <option value="FOR_SALE">{lang === "sw" ? "Za kuuza" : "For sale"}</option>
                <option value="INTERNAL">{lang === "sw" ? "Matumizi ya ndani" : "Internal use"}</option>
              </select>
            </label>
            {canManageInventory && <label className="min-w-0">
              <span className="sr-only">{t("inventory.supplierFilter", lang)}</span>
              <select
                value={supplierId}
                onChange={(event) => { setSupplierId(event.target.value); setCurrentPage(1); }}
                aria-label={t("inventory.supplierFilter", lang)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="">{t("inventory.allSuppliers", lang)}</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </label>}
            <label className="min-w-0">
              <span className="sr-only">{t("inventory.expiryFilter", lang)}</span>
              <select
                value={expiryFilter}
                onChange={(event) => { setExpiryFilter(event.target.value as ExpiryFilter); setCurrentPage(1); }}
                aria-label={t("inventory.expiryFilter", lang)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="ALL">{t("inventory.allExpiry", lang)}</option>
                <option value="EXPIRING_SOON">{t("inventory.expiringSoon", lang)} ({stockSummary?.expiringSoon ?? "-"})</option>
                <option value="EXPIRED">{t("inventory.expired", lang)} ({stockSummary?.expired ?? "-"})</option>
              </select>
            </label>
          </div>

          {(search || stockStatus !== "ALL" || expiryFilter !== "ALL" || usage !== "ALL" || supplierId) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStockStatus("ALL");
                setExpiryFilter("ALL");
                setUsage("ALL");
                setSupplierId("");
                setCurrentPage(1);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              {t("inventory.clearFilters", lang)}
            </button>
          )}
        </div>

        {/* Product list */}
        {loading ? (
          <div className="text-center py-16 text-gray-400">{t("common.loading", lang)}</div>
        ) : listError ? (
          <div role="alert" className="border border-red-200 bg-red-50 px-4 py-5 text-center">
            <p className="text-sm font-medium text-red-900">{listError}</p>
            <button type="button" onClick={() => { void fetchProducts(true); }} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {lang === "sw" ? "Jaribu tena" : "Retry"}
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="text-center py-16">
            <Package className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500 font-medium">
              {search || stockStatus !== "ALL" || expiryFilter !== "ALL" || usage !== "ALL" || supplierId
                ? t("inventory.noMatchingProducts", lang)
                : t("inventory.noProducts", lang)}
            </p>
            <p className="text-gray-400 text-sm mt-1">
              {search || stockStatus !== "ALL" || expiryFilter !== "ALL" || usage !== "ALL" || supplierId
                ? t("inventory.noMatchingProductsHint", lang)
                : t("inventory.noProductsHint", lang)}
            </p>
          </div>
        ) : (
          <>
          <div className="space-y-2">
            {products.map((p) => {
              const isLow = p.currentStock <= p.minimumStock && p.currentStock > 0;
              const isOut = p.currentStock === 0;
              const expiry = expiryStatus(p, lang);
              const isExpired = expiry?.color === "bg-red-100 text-red-700";
              return (
                <div
                  key={p.id}
                  className={`bg-white rounded-xl border p-4 ${
                    isExpired ? "border-red-300" :
                    isOut ? "border-red-200" :
                    isLow ? "border-amber-200" :
                    "border-gray-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="product-name font-semibold text-gray-900 text-sm">{p.name}</p>
                        {isOut && (
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium">
                            {t("inventory.outOfStockBadge", lang)}
                          </span>
                        )}
                        {isLow && !isOut && (
                          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">
                            {t("inventory.lowStockBadge", lang)}
                          </span>
                        )}
                        {p.isInternalUse && <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800">{lang === "sw" ? "Matumizi ya ndani - haiuzwi" : "Internal use - not for sale"}</span>}
                        {!p.isInternalUse && (p.isCatalogVisible === false || p.batchTracked) && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                            <EyeOff className="h-3 w-3" aria-hidden="true" />
                            {lang === "sw" ? "Haionekani kwenye orodha ya umma" : "Hidden from catalog"}
                          </span>
                        )}
                        {expiry && (
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex items-center gap-1 ${expiry.color}`}>
                            <CalendarClock className="w-3 h-3" />
                            {expiry.label}
                          </span>
                        )}
                      </div>
                      {p.supplier && (
                        <p className="text-xs text-gray-400 mt-0.5">{p.supplier.name}</p>
                      )}
                      <div className="flex items-center gap-4 mt-2 flex-wrap">
                        <div>
                          <p className="text-xs text-gray-400">{t("inventory.stock", lang)}</p>
                          <p className={`text-sm font-bold ${isOut ? "text-red-600" : isLow ? "text-amber-600" : "text-gray-800"}`}>
                            {p.currentStock} {p.unit}
                          </p>
                        </div>
                        {p.batchTracked && <div><p className="text-xs text-gray-500">{lang === "sw" ? "Zinauzika" : "Sellable"}</p><p className="text-sm font-bold text-gray-800">{sellableUnits(p)} {p.unit}</p></div>}
                        {canViewFinancials && <div>
                          <p className="text-xs text-gray-400">{p.batchTracked ? (lang === "sw" ? "Bei ya kumbukumbu" : "Reference purchase cost") : t("inventory.buyingPrice", lang)}</p>
                          <p className="text-sm font-medium text-gray-700">{p.buyingPrice == null ? "-" : formatTZS(p.buyingPrice)}</p>
                        </div>}
                        {canViewSellingPrices && !p.isInternalUse && <div>
                          <p className="text-xs text-gray-400">{t("inventory.sellingPrice", lang)}</p>
                          <p className="text-sm font-medium text-brand-700">{formatTZS(activePromotionPrice(p))}</p>
                          {activePromotionPrice(p) !== p.sellingPrice && <p className="text-xs text-gray-500"><span className="line-through">{formatTZS(p.sellingPrice)}</span> <span className="font-semibold text-emerald-700">{lang === "sw" ? "OFA" : "SALE"}</span></p>}
                        </div>}
                        {canViewFinancials && !p.isInternalUse && !p.batchTracked && <div>
                          <p className="text-xs text-gray-400">{t("inventory.marginLabel", lang)}</p>
                          <p className={`text-sm font-medium ${p.sellingPrice - p.buyingPrice < 0 ? "text-red-600" : "text-green-600"}`}>{formatTZS(p.sellingPrice - p.buyingPrice)} <span className="text-xs">({margin(p)}%)</span></p>
                        </div>}
                      </div>
                    </div>
                    {canManageInventory && <div className="relative flex flex-shrink-0 items-start gap-2">
                      {p.batchTracked ? <Link href="/receiving" className="flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-50 px-3 text-xs font-semibold text-brand-700"><ArrowUp className="h-4 w-4" />{lang === "sw" ? "Pokea stock" : "Receive stock"}</Link> : <button
                        onClick={() => {
                          setAdjustProduct(p);
                          setAdjustForm({ type: "IN", quantity: "", note: "" });
                        }}
                        aria-label={`${t("inventory.adjustStock", lang)} ${p.name}`}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand-50 px-3 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
                        title={t("inventory.adjustStock", lang)}
                      >
                        <ArrowUp className="w-4 h-4" />
                        {lang === "sw" ? "Ongeza stock" : "Restock"}
                      </button>}
                      <button
                        onClick={() => setActionMenuProductId((current) => current === p.id ? null : p.id)}
                        aria-label={`${lang === "sw" ? "Vitendo vya" : "Actions for"} ${p.name}`}
                        aria-expanded={actionMenuProductId === p.id}
                        className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                      {actionMenuProductId === p.id && <div className="absolute right-0 top-12 z-20 w-44 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 shadow-xl">
                        {canManageCatalog && !p.batchTracked && !p.isInternalUse && !p.doesNotExpire && <button type="button" onClick={() => { setOpeningBatchProduct(p); setActionMenuProductId(null); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"><Package className="h-4 w-4" />{lang === "sw" ? "Fuatilia mafungu" : "Enable batch tracking"}</button>}
                        <button onClick={() => { setLabelProduct(p); setActionMenuProductId(null); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"><Printer className="h-4 w-4" />{lang === "sw" ? "Chapisha lebo" : "Print label"}</button>
                        {canManageCatalog && !p.isInternalUse && !p.batchTracked && <button onClick={() => toggleCatalogVisibility(p)} disabled={saving} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">{p.isCatalogVisible === false ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{p.isCatalogVisible === false ? (lang === "sw" ? "Onyesha kwenye orodha" : "Show in catalog") : (lang === "sw" ? "Ficha kwenye orodha" : "Hide from catalog")}</button>}
                        <button onClick={() => { openEdit(p); setActionMenuProductId(null); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"><Edit2 className="h-4 w-4" />{t("common.edit", lang)}</button>
                        <button onClick={() => { setDeleteProduct(p); setActionMenuProductId(null); }} disabled={saving} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 className="h-4 w-4" />{t("inventory.deleteProduct", lang)}</button>
                      </div>}
                    </div>}
                  </div>
                  {p.batchTracked && <InventoryBatchPanel product={p} sw={lang === "sw"} owner={canManageCatalog} onSaved={() => fetchProducts(true)} />}
                </div>
              );
            })}
          </div>
          {pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-200 pt-3">
              <p className="text-xs text-gray-500" aria-live="polite">
                {lang === "sw"
                  ? `Bidhaa ${((pagination.page - 1) * pagination.limit) + 1}-${Math.min(pagination.page * pagination.limit, pagination.total)} kati ya ${pagination.total}`
                  : `${((pagination.page - 1) * pagination.limit) + 1}-${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} products`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  disabled={pagination.page <= 1}
                  aria-label={lang === "sw" ? "Ukurasa uliopita" : "Previous page"}
                  title={lang === "sw" ? "Ukurasa uliopita" : "Previous page"}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.min(pagination.totalPages, page + 1))}
                  disabled={pagination.page >= pagination.totalPages}
                  aria-label={lang === "sw" ? "Ukurasa unaofuata" : "Next page"}
                  title={lang === "sw" ? "Ukurasa unaofuata" : "Next page"}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          </>
        )}
      </div>

      {/* Add/Edit Product Modal */}
      {showForm && (
        <Modal title={editProduct ? t("inventory.editTitle", lang) : t("inventory.addTitle", lang)} onClose={() => setShowForm(false)}>
          <div className="space-y-3">
            {error && <p className="text-red-600 text-sm bg-red-50 rounded-lg p-2">{error}</p>}
            {uncertainEdit && <section role="status" className="space-y-2 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>{lang === "sw" ? "Rasimu yako bado ipo. Angalia toleo la seva; tofauti zinaweza kuwa zimetokana na mabadiliko mengine." : "Your draft is still here. Check the server version; another user may also have changed it."}</p>
              <button type="button" disabled={checkingEdit} onClick={() => void checkUncertainEdit()} className="font-semibold underline disabled:opacity-50">{checkingEdit ? (lang === "sw" ? "Inaangalia..." : "Checking...") : (lang === "sw" ? "Angalia toleo la sasa" : "Check current server version")}</button>
              {uncertainEdit.latest && <div className="space-y-2"><p>{lang === "sw" ? "Toleo la sasa" : "Current server version"}: <strong>{uncertainEdit.latest.name}</strong> · {lang === "sw" ? "Bei ya kuuza" : "Selling price"}: {formatTZS(uncertainEdit.latest.sellingPrice)}{canViewFinancials && uncertainEdit.latest.buyingPrice != null ? ` · ${lang === "sw" ? "Bei ya kununua" : "Buying price"}: ${formatTZS(uncertainEdit.latest.buyingPrice)}` : ""}</p><p>{lang === "sw" ? "Kuendelea na rasimu kunaweza kufunika mabadiliko ya mtu mwingine. Pitia maelezo yote kabla ya kuhifadhi." : "Continuing with your draft can overwrite another user's changes. Review all fields before saving."}</p><div className="flex flex-wrap gap-3"><button type="button" onClick={() => openEdit(uncertainEdit.latest!)} className="font-semibold underline">{lang === "sw" ? "Tupa rasimu na pakia toleo la sasa" : "Discard draft and load server version"}</button><button type="button" onClick={() => setUncertainEdit(null)} className="font-semibold underline">{lang === "sw" ? "Endelea na rasimu yangu" : "Continue with my draft"}</button></div></div>}
            </section>}
            <fieldset disabled={createPendingUncertain.current || Boolean(uncertainEdit)} className="m-0 min-w-0 space-y-3 border-0 p-0">
            <Field label={t("inventory.nameLabel", lang)}>
              <input disabled={Boolean(editProduct?.variantGroupId)} aria-label={t("inventory.nameLabel", lang)} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={INPUT} placeholder={t("inventory.namePlaceholder", lang)} />
            </Field>
            {canManageCatalog && !editProduct?.batchTracked && !editProduct?.variantGroupId && <label className="flex items-start gap-3 border border-blue-200 bg-blue-50 p-3">
              <input type="checkbox" checked={form.isInternalUse} onChange={(event) => setForm((current) => ({ ...current, isInternalUse: event.target.checked, isCatalogVisible: event.target.checked ? false : current.isCatalogVisible, ...(event.target.checked ? { promotionPrice: "", promotionStartsAt: "", promotionEndsAt: "" } : {}) }))} className="mt-0.5 h-5 w-5 border-blue-300 text-brand-600" />
              <span><span className="block text-sm font-semibold text-blue-950">{lang === "sw" ? "Matumizi ya ndani - haiuzwi" : "Internal use - not for sale"}</span><span className="mt-0.5 block text-xs leading-5 text-blue-900">{lang === "sw" ? "Kwa chakula cha mifugo, mbegu, mbolea au viungo vya jikoni. Bado itafuatiliwa kwenye stock na gharama zake zitahesabiwa ikitumika kwenye uzalishaji. Haitapatikana kwenye mauzo au katalogi." : "For feed, seed, fertilizer or kitchen ingredients. Stock remains tracked and its cost moves into production when used. It will not appear in sales or the public catalog."}</span></span>
            </label>}
            {canManageCatalog && !editProduct?.batchTracked && <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
              <input type="checkbox" checked={form.isCatalogVisible && !form.isInternalUse} disabled={form.isInternalUse} onChange={(event) => setForm({ ...form, isCatalogVisible: event.target.checked })} className="mt-0.5 h-5 w-5 rounded border-gray-300 text-brand-600 disabled:opacity-50" />
              <span>
                <span className="block text-sm font-semibold text-gray-800">{lang === "sw" ? "Onyesha bidhaa hii kwenye orodha ya umma" : "Show this product in the public catalog"}</span>
                <span className="mt-0.5 block text-xs leading-5 text-gray-500">{form.isInternalUse ? (lang === "sw" ? "Bidhaa ya matumizi ya ndani hufichwa moja kwa moja." : "Internal-use products are hidden automatically.") : (lang === "sw" ? "Zima ikiwa hutaki wateja waione au waiagize kupitia kiungo cha duka." : "Turn this off to keep customers from seeing or ordering this item through your shop link.")}</span>
              </span>
            </label>}
            <Field label={lang === "sw" ? "Jina fupi kwenye label (hiari)" : "Short label name (optional)"}>
              <input aria-label={lang === "sw" ? "Jina fupi kwenye label" : "Short label name"} value={form.labelName} onChange={(e) => setForm({ ...form, labelName: e.target.value })} className={INPUT} placeholder={lang === "sw" ? "Mfano: Soda 300ml" : "For example: Soda 300ml"} maxLength={100} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("inventory.skuLabel", lang)}>
                <div className="space-y-1.5"><input aria-label={t("inventory.skuLabel", lang)} value={form.sku} disabled={form.generateSku} onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  className={INPUT} placeholder="UNG001" /><label className="flex items-center gap-1.5 text-xs text-gray-600"><input aria-label={lang === "sw" ? "Tengeneza code ya bidhaa moja kwa moja" : "Generate product code automatically"} type="checkbox" checked={form.generateSku} onChange={(e) => setForm({ ...form, generateSku: e.target.checked, sku: e.target.checked ? "" : form.sku })} />{lang === "sw" ? "Tengeneza SKU ya DukaPilot" : "Generate DukaPilot SKU"}</label></div>
              </Field>
              <Field label={t("inventory.unitLabel", lang)}>
                <><input aria-label={t("inventory.unitLabel", lang)} disabled={editProduct?.batchTracked} list="dukapilot-product-units" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className={INPUT} placeholder={lang === "sw" ? "Mfano: nusu ya kuku" : "For example: half chicken"} /><datalist id="dukapilot-product-units">{["pcs", "kg", "litre", "box", "crate", "bag", "pkt", "bar", "bottle", "can", "glass", "plate", "serving", "portion", "nusu ya kuku", "robo ya kuku", "kuku mzima", "skewer"].map((unit) => <option key={unit} value={unit} />)}</datalist></>
              </Field>
            </div>
            {isFoodBusiness && <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-950">{lang === "sw" ? "Kwa restaurant au bar, tumia unit inayouzwa: mfano nusu ya kuku, robo ya kuku, plate, glass au bottle. Kwa kuku 1 mzima inayouzwa nusu, tumia Andaa Chakula baada ya kupokea ingredients; kila mauzo yataondoa portion 1." : "For a restaurant or bar, use the sellable unit: for example half chicken, quarter chicken, plate, glass, or bottle. After receiving ingredients, use Prepare Food; each sale removes one portion."}</p>}
            <div className="space-y-2 rounded-lg border border-gray-200 p-3">
              <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-gray-600">{lang === "sw" ? "Barcode ya mtengenezaji" : "Manufacturer barcode"}</p><button onClick={() => setBarcodeScannerOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700"><ScanLine className="h-4 w-4" />Scan</button></div>
              <input aria-label="Manufacturer barcode" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value.toUpperCase() })} placeholder="EAN or UPC" className={INPUT} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={form.generateBarcode} onChange={(e) => setForm({ ...form, generateBarcode: e.target.checked })} />{lang === "sw" ? "Tengeneza barcode ya DukaPilot pia" : "Also generate a DukaPilot barcode"}</label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {canViewFinancials && <Field label={t("inventory.buyingPriceLabel", lang)}>
                <CurrencyInput aria-label={t("inventory.buyingPriceLabel", lang)} value={form.buyingPrice} onChange={(value) => setForm({ ...form, buyingPrice: value })}
                  className={INPUT} placeholder="2800" />
              </Field>}
              {!form.isInternalUse && <Field label={t("inventory.sellingPriceLabel", lang)}>
                <CurrencyInput disabled={Boolean(editProduct?.variantGroupId)} aria-label={t("inventory.sellingPriceLabel", lang)} value={form.sellingPrice} onChange={(value) => setForm({ ...form, sellingPrice: value })}
                  className={INPUT} placeholder="3200" />
              </Field>}
            </div>
            {canManageCatalog && !form.isInternalUse && !editProduct?.variantGroupId && <section className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">{lang === "sw" ? "Ofa ya muda" : "Scheduled sale price"}</h3>
                <p className="mt-1 text-xs leading-5 text-gray-600">{lang === "sw" ? "Bei ya kawaida haitabadilika. Ofa itatumika kiotomatiki ndani ya muda uliochagua; muda hutumia saa ya simu yako." : "Your regular price stays unchanged. The offer applies automatically during the selected window; times use your device's local time."}</p>
              </div>
              <Field label={lang === "sw" ? "Bei ya ofa (TZS)" : "Promotion price (TZS)"}>
                <CurrencyInput aria-label={lang === "sw" ? "Bei ya ofa" : "Promotion price"} value={form.promotionPrice} onChange={(value) => setForm({ ...form, promotionPrice: value })} className={INPUT} placeholder={lang === "sw" ? "Acha wazi bila ofa" : "Leave blank for no offer"} />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={lang === "sw" ? "Ofa inaanza" : "Starts"}>
                  <input aria-label={lang === "sw" ? "Ofa inaanza" : "Promotion starts"} type="datetime-local" value={form.promotionStartsAt} onChange={(event) => setForm({ ...form, promotionStartsAt: event.target.value })} className={INPUT} />
                </Field>
                <Field label={lang === "sw" ? "Ofa inaisha" : "Ends"}>
                  <input aria-label={lang === "sw" ? "Ofa inaisha" : "Promotion ends"} type="datetime-local" value={form.promotionEndsAt} onChange={(event) => setForm({ ...form, promotionEndsAt: event.target.value })} className={INPUT} />
                </Field>
              </div>
              {form.promotionPrice && <button type="button" onClick={() => setForm({ ...form, promotionPrice: "", promotionStartsAt: "", promotionEndsAt: "" })} className="text-xs font-semibold text-red-700 hover:text-red-900">{lang === "sw" ? "Ondoa ofa" : "Clear scheduled offer"}</button>}
            </section>}
            <div className="grid grid-cols-2 gap-3">
              {editProduct ? (
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <p className="text-xs font-medium text-gray-600">{t("inventory.currentStockLabel", lang)}</p>
                  <p className="mt-1 text-sm font-bold text-gray-950">{editProduct.currentStock} {editProduct.unit}</p>
                  {editProduct.batchTracked ? <Link href="/receiving" className="mt-2 inline-block text-xs font-semibold text-brand-700">{lang === "sw" ? "Pokea stock" : "Receive stock"}</Link> : <button type="button" onClick={() => { setShowForm(false); setAdjustProduct(editProduct); }} className="mt-2 text-xs font-semibold text-brand-700 hover:text-brand-900">{t("inventory.adjustStock", lang)}</button>}
                </div>
              ) : <Field label={t("inventory.currentStockLabel", lang)}>
                <input aria-label={t("inventory.currentStockLabel", lang)} type="number" min="0" step="1" value={form.currentStock} onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
                  className={INPUT} placeholder="0" />
              </Field>}
              <Field label={t("inventory.minimumStockLabel", lang)}>
                <input aria-label={t("inventory.minimumStockLabel", lang)} type="number" min="0" step="1" value={form.minimumStock} onChange={(e) => setForm({ ...form, minimumStock: e.target.value })}
                  className={INPUT} placeholder="5" />
              </Field>
            </div>
            {/* Wholesale section */}
            {!form.isInternalUse && !editProduct?.variantGroupId && <div className="border border-gray-200 rounded-lg p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{t("inventory.wholesaleSection", lang)}</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("inventory.wholesalePriceLabel", lang)}>
                  <CurrencyInput aria-label={t("inventory.wholesalePriceLabel", lang)} value={form.wholesalePrice}
                    onChange={(value) => setForm({ ...form, wholesalePrice: value })}
                    className={INPUT} placeholder="2900" />
                </Field>
                <Field label={t("inventory.wholesaleMinQtyLabel", lang)}>
                  <input aria-label={t("inventory.wholesaleMinQtyLabel", lang)} type="number" min="1" step="1" value={form.wholesaleMinQty}
                    onChange={(e) => setForm({ ...form, wholesaleMinQty: e.target.value })}
                    className={INPUT} placeholder="5" />
                </Field>
              </div>
            </div>}

            <Field label={t("inventory.supplierLabel", lang)}>
              <select aria-label={t("inventory.supplierLabel", lang)} value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className={INPUT}>
                <option value="">{t("inventory.selectSupplier", lang)}</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>

            {/* Expiry section */}
            <fieldset disabled={editProduct?.batchTracked} className="border border-gray-200 rounded-lg p-3 space-y-2 disabled:opacity-60">
              <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5" /> {t("inventory.expirySection", lang)}
              </p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={t("inventory.doesNotExpire", lang)}
                  checked={form.doesNotExpire}
                  onChange={(e) => setForm({ ...form, doesNotExpire: e.target.checked, expiryDate: "" })}
                  className="w-4 h-4 rounded border-gray-300 text-brand-600"
                />
                <span className="text-sm text-gray-700">{t("inventory.doesNotExpire", lang)}</span>
              </label>
              {!form.doesNotExpire && (
                <Field label={t("inventory.expiryDateLabel", lang)}>
                  <input
                    type="date"
                    aria-label={t("inventory.expiryDateLabel", lang)}
                    value={form.expiryDate}
                    onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                    className={INPUT}
                  />
                </Field>
              )}
            </fieldset>
            </fieldset>

            <div className="flex gap-2 pt-2">
              <button onClick={() => setShowForm(false)} className="flex-1 border border-gray-300 text-gray-600 py-2.5 rounded-lg text-sm font-medium">
                {t("common.cancel", lang)}
              </button>
              <button aria-label={t("common.save", lang)} onClick={handleSave} disabled={saving || Boolean(uncertainEdit)} className="flex-1 bg-brand-600 text-white py-2.5 rounded-lg text-sm font-medium disabled:opacity-60">
                {saving ? t("inventory.saving", lang) : createPendingUncertain.current ? (lang === "sw" ? "Thibitisha uhifadhi" : "Confirm save") : t("common.save", lang)}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Product Confirmation */}
      {deleteProduct && (
        <Modal title={t("inventory.deleteProduct", lang)} onClose={() => { setDeleteProduct(null); setDeleteError(""); }}>
          <div className="space-y-4">
            <div className="rounded-xl border border-red-100 bg-red-50 p-4">
              <div className="flex gap-3">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-white text-red-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-semibold text-red-950">
                    {lang === "sw" ? `Futa/fiche ${deleteProduct.name}?` : `Delete/hide ${deleteProduct.name}?`}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-red-800">
                    {lang === "sw"
                      ? "Haitaonekana tena kwenye inventory au mauzo mapya. Historia ya mauzo ya zamani itabaki salama."
                      : "It will no longer appear in inventory or new sales. Existing sales history will stay safe."}
                  </p>
                </div>
              </div>
            </div>
            {deleteError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-900">{deleteError}</p>}
            <div className="flex gap-2">
              <button
                onClick={() => { setDeleteProduct(null); setDeleteError(""); }}
                className="flex-1 rounded-lg border border-gray-300 py-2.5 text-sm font-medium text-gray-600"
              >
                {t("common.cancel", lang)}
              </button>
              <button
                onClick={handleDeleteProduct}
                disabled={saving}
                className="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {saving ? t("inventory.saving", lang) : t("inventory.deleteProduct", lang)}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {openingBatchProduct && <Modal title={`${lang === "sw" ? "Fuatilia mafungu" : "Enable batch tracking"}: ${openingBatchProduct.name}`} onClose={() => setOpeningBatchProduct(null)}>
        <OpenBatchForm product={openingBatchProduct} sw={lang === "sw"} onSaved={async () => { await fetchProducts(true); setOpeningBatchProduct(null); }} />
      </Modal>}

      {/* Adjust Stock Modal */}
      {adjustProduct && (
        <Modal title={`${t("inventory.adjustStock", lang)}: ${adjustProduct.name}`} onClose={() => setAdjustProduct(null)}>
          <div className="space-y-3">
            <p className="text-sm text-gray-500">
              {t("inventory.currentStockOf", lang)} <strong>{adjustProduct.currentStock} {adjustProduct.unit}</strong>
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { v: "IN", labelKey: "inventory.adjustIn", icon: <ArrowUp className="w-4 h-4" />, color: "green" },
                { v: "OUT", labelKey: "inventory.adjustOut", icon: <ArrowDown className="w-4 h-4" />, color: "red" },
                { v: "ADJUSTMENT", labelKey: "inventory.adjustSet", icon: <Edit2 className="w-4 h-4" />, color: "blue" },
              ].map(({ v, labelKey, icon, color }) => (
                <button
                  key={v}
                  onClick={() => setAdjustForm({ ...adjustForm, type: v })}
                  aria-label={t(labelKey, lang)}
                  className={`flex flex-col items-center gap-1 py-2 rounded-lg border text-xs font-medium transition-colors min-h-0 ${
                    adjustForm.type === v
                      ? `bg-${color}-50 border-${color}-300 text-${color}-700`
                      : "border-gray-200 text-gray-500"
                  }`}
                >
                  {icon}{t(labelKey, lang)}
                </button>
              ))}
            </div>
            {adjustForm.type === "IN" && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs leading-5 text-blue-900">
                {lang === "sw" ? "Hii ndiyo njia ya kupokea bidhaa mpya. Usirekodi ununuzi huu tena kwenye Matumizi; bei ya kununua itatumika kwenye faida bidhaa inapouzwa." : "Use this to receive new stock. Do not record the purchase again in Expenses; the buying price is used when the product sells."}
              </div>
            )}
            <Field label={adjustForm.type === "ADJUSTMENT" ? t("inventory.adjustNewQty", lang) : t("inventory.adjustQty", lang)}>
              <input aria-label={adjustForm.type === "ADJUSTMENT" ? t("inventory.adjustNewQty", lang) : t("inventory.adjustQty", lang)} type="number" min="0" step="0.001" value={adjustForm.quantity}
                onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
                className={INPUT} placeholder="0" />
            </Field>
            <Field label={t("inventory.adjustNote", lang)}>
              <input aria-label={t("inventory.adjustNote", lang)} value={adjustForm.note}
                onChange={(e) => setAdjustForm({ ...adjustForm, note: e.target.value })}
                className={INPUT} placeholder={t("inventory.adjustNotePlaceholder", lang)} />
            </Field>
            <div className="flex gap-2 pt-2">
              <button onClick={() => setAdjustProduct(null)} className="flex-1 border border-gray-300 text-gray-600 py-2.5 rounded-lg text-sm font-medium">
                {t("common.cancel", lang)}
              </button>
              <button aria-label={t("common.save", lang)} onClick={handleAdjust} disabled={saving || adjustForm.quantity === ""}
                className="flex-1 bg-brand-600 text-white py-2.5 rounded-lg text-sm font-medium disabled:opacity-60">
                {saving ? "..." : t("common.save", lang)}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {barcodeScannerOpen && <BarcodeScanner onClose={() => setBarcodeScannerOpen(false)} onDetected={(barcode) => { setForm({ ...form, barcode: barcode.toUpperCase() }); setBarcodeScannerOpen(false); }} />}
      {showCsvExport && <Modal title={lang === "sw" ? "Pakua inventory kwa CSV" : "Export inventory to CSV"} onClose={() => { if (!csvExporting) setShowCsvExport(false); }}><div className="space-y-4">
        <p className="text-sm leading-5 text-gray-600">{lang === "sw" ? "Itapakua bidhaa zote zinazotumika kwenye inventory, si ukurasa au vichujio vinavyoonekana sasa." : "Exports every active inventory product, not just the current page or visible filters."}</p>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-gray-800">{lang === "sw" ? "Chagua taarifa" : "Choose information"}</p><div className="flex gap-3 text-sm"><button type="button" onClick={() => setCsvExportFields(INVENTORY_EXPORT_FIELDS.filter((field) => !field.financial || canViewFinancials).map((field) => field.key))} className="font-semibold text-brand-700 hover:text-brand-900">{lang === "sw" ? "Chagua zote" : "Select all"}</button><button type="button" onClick={() => setCsvExportFields([])} className="font-semibold text-gray-600 hover:text-gray-900">{lang === "sw" ? "Ondoa zote" : "Clear all"}</button></div></div>
        <fieldset className="grid max-h-[48vh] grid-cols-1 gap-1 overflow-y-auto border-y border-gray-100 py-2 sm:grid-cols-2">
          <legend className="sr-only">{lang === "sw" ? "Sehemu za CSV" : "CSV fields"}</legend>
          {INVENTORY_EXPORT_FIELDS.filter((field) => !field.financial || canViewFinancials).map((field) => <label key={field.key} className="flex min-h-10 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-gray-50"><input type="checkbox" checked={csvExportFields.includes(field.key)} onChange={(event) => setCsvExportFields((current) => event.target.checked ? [...current, field.key] : current.filter((key) => key !== field.key))} className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" /><span className="text-sm text-gray-700">{lang === "sw" ? field.sw : field.en}</span></label>)}
        </fieldset>
        {csvExportFields.length === 0 && <p role="alert" className="text-sm text-amber-800">{lang === "sw" ? "Chagua angalau sehemu moja." : "Select at least one field."}</p>}
        <div className="flex gap-2"><button type="button" onClick={() => setShowCsvExport(false)} disabled={csvExporting} className="flex-1 rounded-lg border border-gray-300 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-60">{t("common.cancel", lang)}</button><button type="button" onClick={exportInventoryCsv} disabled={!csvExportFields.length || csvExporting} className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white disabled:opacity-60"><FileDown className="h-4 w-4" />{csvExporting ? (lang === "sw" ? "Inapakua..." : "Exporting...") : (lang === "sw" ? "Pakua CSV" : "Download CSV")}</button></div>
      </div></Modal>}
      {showCsvImport && <Modal title={lang === "sw" ? "Ingiza bidhaa kwa CSV" : "Import products from CSV"} onClose={() => setShowCsvImport(false)}><div className="space-y-4"><ol className="space-y-2 text-sm leading-6 text-gray-700"><li>{lang === "sw" ? "1. Pakua template, kisha ifungue kwa Excel au Google Sheets." : "1. Download the template and open it in Excel or Google Sheets."}</li><li>{lang === "sw" ? "2. Jaza jina na bei ya kununua. Bei ya kuuza inahitajika tu kwa bidhaa za kuuza." : "2. Add each name and buying price. Selling price is required only for products for sale."}</li><li>{lang === "sw" ? "3. Weka isInternalUse kuwa true kwa chakula cha mifugo, mbegu au viungo visivyouzwa. Bei ya jumla itumike kwa bidhaa zinazouzwa tu." : "3. Set isInternalUse to true for feed, seed or ingredients not sold to customers. Wholesale pricing is only for saleable products."}</li><li>{lang === "sw" ? "4. Hifadhi kama CSV, kisha chagua file hapa chini." : "4. Save as CSV, then choose the file below."}</li></ol><button type="button" onClick={downloadCsvTemplate} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-900"><Download className="h-4 w-4" />{lang === "sw" ? "Pakua CSV template" : "Download CSV template"}</button><label className="grid gap-2 rounded-lg border border-dashed border-gray-300 p-4 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Chagua CSV file" : "Choose CSV file"}</span><input type="file" accept=".csv,text/csv" onChange={(event) => { setCsvFile(event.target.files?.[0] || null); setCsvErrors([]); }} className="block w-full text-sm" />{csvFile && <span className="text-xs font-normal text-gray-500">{csvFile.name}</span>}</label><p className="text-xs leading-5 text-gray-500">{lang === "sw" ? "SKU, stock ya kuanzia, minimum stock, barcode na expiry date ni hiari. wholesaleMinQty pia ni hiari; ukiweka jumla bila idadi, mfumo utatumia 5. Stock ya kuanzia ni 0 na minimum stock ni 5 ukiiacha wazi. Bei za TZS zinaweza kuandikwa 12500, 12,500, 12 500, au TZS 12,500." : "SKU, opening stock, minimum stock, barcode, and expiry date are optional. wholesaleMinQty is also optional; enabled wholesale products default to 5 units. Blank opening stock is 0 and minimum stock is 5. TZS prices can be written as 12500, 12,500, 12 500, or TZS 12,500."}</p>{csvErrors.length > 0 && <section aria-live="polite" className="max-h-48 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-3"><p className="text-sm font-bold text-red-900">{lang === "sw" ? "Rekebisha makosa haya, kisha chagua file tena:" : "Fix these errors, then choose the file again:"}</p><ul className="mt-2 space-y-1.5 text-xs leading-5 text-red-800">{csvErrors.map((item, index) => <li key={`${item.row}-${item.field}-${index}`}><strong>{lang === "sw" ? "Mstari" : "Row"} {item.row || 1}{item.field ? ` - ${item.field}` : ""}:</strong> {item.message}</li>)}</ul></section>}<div className="flex gap-2"><button type="button" onClick={() => setShowCsvImport(false)} className="flex-1 rounded-lg border border-gray-300 py-2.5 text-sm font-semibold text-gray-700">{t("common.cancel", lang)}</button><button type="button" onClick={importCsv} disabled={!csvFile || csvImporting} className="flex-1 rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{csvImporting ? (lang === "sw" ? "Inaingiza..." : "Importing...") : (lang === "sw" ? "Ingiza bidhaa" : "Import products")}</button></div></div></Modal>}
      {stockCountScannerOpen && <BarcodeScanner onClose={() => setStockCountScannerOpen(false)} onDetected={scanStockCount} />}
      {labelProduct && <Modal title={lang === "sw" ? "Chapisha label" : "Print label"} onClose={() => setLabelProduct(null)}><LabelComposer products={[labelProduct]} initialProductIds={[labelProduct.id]} compact /></Modal>}
    </>
  );
}

const INPUT = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      {children}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 min-h-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
