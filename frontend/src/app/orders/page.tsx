"use client";
import Link from "next/link";
import SentQuoteRequests, { type SentRequest } from "./SentQuoteRequests";
import SupplierPerformance from "./SupplierPerformance";
import PurchaseRequests from "./PurchaseRequests";
import QuoteComparison, { type Selection } from "./QuoteComparison";
import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { ApiError, api, formatTZS } from "@/lib/api";
import { t, useLang } from "@/lib/i18n";
import { Plus, MessageCircle, RotateCcw, Check, X, Truck, Clock, ChevronDown, ChevronUp, PackagePlus, Search, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

interface Supplier {
  id: string;
  name: string;
  phone: string;
}

interface SupplierCatalogProduct {
  id: string;
  name: string;
  sku?: string | null;
  unit: string;
  price: number;
  minOrderQty: number;
  note?: string | null;
}

interface SupplierDetails {
  id: string;
  name: string;
  catalogProducts: SupplierCatalogProduct[];
}

interface Product {
  id: string;
  name: string;
  sku?: string | null;
  unit: string;
  buyingPrice: number;
  currentStock: number;
  minimumStock: number;
  supplier?: { id: string };
  supplierCatalogProductId?: string | null;
}

interface OrderItem {
  productId: string;
  product: { id: string; name: string; unit: string };
  quantity: number;
  receivedQuantity: number;
  unitPrice?: number;
}

interface Order {
  purchaseRequest?: { id: string } | null;
  id: string;
  status: string;
  invoiceNumber?: string | null;
  totalAmount?: number;
  note?: string;
  createdAt: string;
  supplier: { id: string; name: string; phone: string };
  items: OrderItem[];
}

const STATUS_COLOR: Record<string, string> = {
  PENDING: "bg-yellow-100 text-yellow-700",
  CONFIRMED: "bg-blue-100 text-blue-700",
  OUT_FOR_DELIVERY: "bg-purple-100 text-purple-700",
  PARTIALLY_RECEIVED: "bg-orange-100 text-orange-800",
  DELIVERED: "bg-green-100 text-green-700",
  CANCELLED: "bg-gray-100 text-gray-500",
};

export default function OrdersPage() {
  const router = useRouter();
  const lang = useLang();
  const { toast } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState("");
  const [supplierCatalog, setSupplierCatalog] = useState<SupplierCatalogProduct[]>([]);
  const [catalogImport, setCatalogImport] = useState<SupplierCatalogProduct | null>(null);
  const [retailPriceDraft, setRetailPriceDraft] = useState("");
  const [minimumStockDraft, setMinimumStockDraft] = useState("5");
  const [orderItems, setOrderItems] = useState<{ productId: string; name: string; unit: string; quantity: number; unitPrice?: number }[]>([]);
  const [chosen, setChosen] = useState<Selection | null>(null);
  const [offers, setOffers] = useState<Selection[]>([]);
  const [staff, setStaff] = useState(false);
  const [required, setRequired] = useState(false);
  const [staffLimit, setStaffLimit] = useState<number | null>(null);
  const [requireOrder, setRequireOrder] = useState(false);
  const [revision, setRevision] = useState(0);
  const retry = useRef<{ details: string; key: string } | null>(null);
  const requestOnly = staff && required;
  const goodsTotal = orderItems.reduce((sum, item) => {
    const price = chosen?.prices[item.productId] ?? item.unitPrice ?? products.find(p => p.id === item.productId)?.buyingPrice;
    return sum + (price ?? 0) * item.quantity;
  }, 0);
  const overLimit = staff && staffLimit !== null && goodsTotal > staffLimit;
  const catalogRequest = useRef(0);
  const cartKey = JSON.stringify(orderItems.map(item => [item.productId, item.quantity]));
  const [note, setNote] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [whatsappMsg, setWhatsappMsg] = useState<{ message: string; whatsappUrl: string | null } | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [invoiceDrafts, setInvoiceDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, string>>({});
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const params = statusFilter !== "all" ? `?status=${statusFilter}` : "";
    try {
      const data = await api.get<{ orders: Order[]; isStaff?: boolean; approvalRequired?: boolean; staffPurchaseLimit?: number | null; requireOrderForStaffReceiving?: boolean }>(`/orders${params}`);
      setOrders(data.orders);
      setStaff(data.isStaff === true);
      setRequired(data.approvalRequired === true);
      setStaffLimit(data.staffPurchaseLimit ?? null);
      setRequireOrder(data.requireOrderForStaffReceiving === true);
      setInvoiceDrafts(Object.fromEntries(data.orders.map((order) => [order.id, order.invoiceNumber || ""])));
      setStatusDrafts(Object.fromEntries(data.orders.map((order) => [order.id, order.status])));
    } catch (error) {
      // AppShell redirects expired or missing sessions. Keep this page's initial
      // load from surfacing the same request as an unhandled browser rejection.
      setOrders([]);
      if (!(error instanceof ApiError && error.status === 401)) {
        const message = error instanceof Error ? error.message : t("common.error", lang);
        setLoadError(message);
        toast(message, "error");
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toast, lang]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  useEffect(() => {
    let active = true;
    api.get<{ suppliers: Supplier[] }>("/suppliers")
      .then((data) => { if (active) setSuppliers(data.suppliers); })
      .catch((error) => {
        if (!active) return;
        setSuppliers([]);
        if (!(error instanceof ApiError && error.status === 401)) {
          toast(error instanceof Error ? error.message : t("common.error", lang), "error");
        }
      });
    return () => { active = false; };
  }, [toast, lang]);

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({ limit: "100" });
    if (productSearch.trim()) query.set("search", productSearch.trim());
    api.get<{ products: Product[] }>(`/products?${query.toString()}`)
      .then((data) => { if (!cancelled) setProducts(data.products); })
      .catch((error) => {
        if (cancelled) return;
        setProducts([]);
        if (!(error instanceof ApiError && error.status === 401)) {
          toast(error instanceof Error ? error.message : t("common.error", lang), "error");
        }
      });
    return () => { cancelled = true; };
  }, [productSearch, toast, lang]);

  function clearChosen() {
    if (!chosen) return;
    setChosen(null);
    void selectSupplier("");
  }

  function addItem(product: Product) {
    const { id: productId, name, unit } = product;
    if (orderItems.some(item => item.productId === productId)) return;
    clearChosen();
    setOrderItems((prev) => {
      if (prev.find((i) => i.productId === productId)) return prev;
      return [...prev, { productId, name, unit, quantity: 1 }];
    });
  }

  async function selectSupplier(supplierId: string) {
    const attempt = ++catalogRequest.current;
    setSelectedSupplier(supplierId);
    setSupplierCatalog([]);
    if (!supplierId) return;
    try {
      const data = await api.get<{ supplier: SupplierDetails }>(`/suppliers/${supplierId}`);
      if (attempt === catalogRequest.current) setSupplierCatalog(data.supplier.catalogProducts || []);
    } catch (error) {
      if (attempt !== catalogRequest.current) return;
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    }
  }

  function openCatalogImport(product: SupplierCatalogProduct) {
    setCatalogImport(product);
    setRetailPriceDraft(String(product.price));
    setMinimumStockDraft("5");
  }

  async function importCatalogProduct() {
    if (!catalogImport || !selectedSupplier) return;
    const sellingPrice = Number(retailPriceDraft);
    const minimumStock = Number(minimumStockDraft);
    if (!Number.isInteger(sellingPrice) || sellingPrice < 0 || !Number.isInteger(minimumStock) || minimumStock < 0) {
      toast(lang === "sw" ? "Weka bei na kiwango cha stock kwa namba kamili." : "Enter whole-number selling price and minimum stock.", "error");
      return;
    }
    setSaving(true);
    try {
      const data = await api.post<{ product: Product }>(`/suppliers/${selectedSupplier}/catalog/${catalogImport.id}/import`, { sellingPrice, minimumStock });
      setProducts((current) => {
        const withoutCurrent = current.filter((product) => product.id !== data.product.id);
        return [...withoutCurrent, data.product];
      });
      addItem(data.product);
      setCatalogImport(null);
      toast(lang === "sw" ? "Bidhaa imeongezwa kwenye inventory na order." : "Product added to inventory and this order.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    } finally {
      setSaving(false);
    }
  }

  function updateItemQty(productId: string, qty: number) {
    clearChosen();
    setOrderItems((prev) =>
      prev.map((i) => i.productId === productId ? { ...i, quantity: Math.min(2147483647, Math.max(1, Math.trunc(qty))) } : i)
    );
  }

  function removeItem(productId: string) {
    clearChosen();
    setOrderItems((prev) => prev.filter((i) => i.productId !== productId));
  }

  function fillLowStock() {
    clearChosen();
    const lowItems = products
      .filter((p) => p.currentStock <= p.minimumStock)
      .map((p) => ({
        productId: p.id, name: p.name, unit: p.unit,
        quantity: Math.ceil(Math.max(p.minimumStock - p.currentStock + 5, 5)),
      }));
    setOrderItems(lowItems);
  }

  async function handleCreate(submitRequest = false) {
    if (!selectedSupplier || orderItems.length === 0) return;
    setSaving(true);
    try {
      const payload = {
        supplierId: selectedSupplier,
        items: orderItems.map(({ productId, quantity, unitPrice }) => ({
          productId, quantity, unitPrice: chosen?.prices[productId] ?? unitPrice,
        })),
        quoteExpiresOn: chosen?.expiresOn,
        note: note || undefined,
        invoiceNumber: invoiceNumber.trim() || undefined,
      };
      if (submitRequest) {
        const request = { ...payload, offers: chosen ? offers : [] };
        const details = JSON.stringify(request);
        if (details !== retry.current?.details) retry.current = { details, key: crypto.randomUUID() };
        await api.post("/orders/requests", { ...request, requestKey: retry.current.key });
        retry.current = null;
        setRevision(current => current + 1);
        setShowForm(false);
        setOrderItems([]);
        toast(lang === "sw" ? "Ombi limetumwa kwa mmiliki." : "Request submitted to the owner.", "success");
        return;
      }
      const data = editOrder
        ? await api.patch<{ order: Order; whatsappMessage: { message: string; whatsappUrl: string | null } }>(`/orders/${editOrder.id}`, payload)
        : await api.post<{ order: Order; whatsappMessage: { message: string; whatsappUrl: string | null } }>("/orders", payload);
      setWhatsappMsg(data.whatsappMessage);
      setShowForm(false);
      setEditOrder(null);
      setOrderItems([]);
      setNote("");
      setInvoiceNumber("");
      fetchOrders();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : t("common.error", lang), "error");
    } finally {
      setSaving(false);
    }
  }

  function confirmDelivery(orderId: string) {
    router.push(`/receiving?order=${encodeURIComponent(orderId)}`);
  }

  async function handleReorder(orderId: string) {
    const data = await api.post<{ order: Order; whatsappMessage: { message: string; whatsappUrl: string | null } }>(
      `/orders/${orderId}/reorder`, {}
    );
    setWhatsappMsg(data.whatsappMessage);
    fetchOrders();
  }

  async function showWhatsApp(orderId: string) {
    const data = await api.get<{ whatsappMessage: { message: string; whatsappUrl: string | null } }>(`/orders/${orderId}`);
    setWhatsappMsg(data.whatsappMessage);
  }

  function openNewOrder() {
    setChosen(null);
    retry.current = null;
    catalogRequest.current++;
    setEditOrder(null);
    setShowForm(true);
    setOrderItems([]);
    setNote("");
    setInvoiceNumber("");
    setSelectedSupplier("");
    setSupplierCatalog([]);
    setProductSearch("");
  }

  function useSavedQuote(request: SentRequest) {
    if (!request.response) return;
    const { response } = request;
    const prices = Object.fromEntries(request.lines.map((line, i) => [line.productId, response.prices[i]]));
    const offer = { supplierId: request.supplierId, prices, delivery: response.delivery, total: response.total,
      expiresOn: response.expiresOn || undefined };
    openNewOrder();
    setOrderItems(request.lines.map(line => ({ ...line, unitPrice: prices[line.productId] })));
    setChosen(offer);
    setOffers([offer]);
    void selectSupplier(request.supplierId);
  }

  async function openEditOrder(order: Order) {
    setChosen(null);
    setEditOrder(order);
    setShowForm(true);
    setOrderItems(order.items.map((item) => ({ productId: item.productId, name: item.product.name, unit: item.product.unit, quantity: item.quantity, unitPrice: item.unitPrice })));
    setProducts((current) => {
      const known = new Set(current.map((product) => product.id));
      const missing = order.items
        .filter((item) => !known.has(item.productId))
        .map((item) => ({ id: item.product.id, name: item.product.name, unit: item.product.unit, buyingPrice: item.unitPrice || 0, currentStock: 0, minimumStock: 0 }));
      return [...current, ...missing];
    });
    setNote(order.note || "");
    setInvoiceNumber(order.invoiceNumber || "");
    setProductSearch("");
    await selectSupplier(order.supplier.id);
  }

  async function saveInvoiceNumber(order: Order) {
    setUpdatingOrderId(order.id);
    try {
      await api.patch(`/orders/${order.id}/invoice-number`, { invoiceNumber: invoiceDrafts[order.id] || null });
      toast(lang === "sw" ? "Namba ya invoice imehifadhiwa." : "Invoice reference saved.", "success");
      await fetchOrders();
    } catch (error) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function saveTrackingStatus(order: Order) {
    const status = statusDrafts[order.id] || order.status;
    if (status === order.status) return;
    setUpdatingOrderId(order.id);
    try {
      await api.patch(`/orders/${order.id}/tracking-status`, { status });
      toast(lang === "sw" ? "Hali ya order imesasishwa." : "Order status updated.", "success");
      await fetchOrders();
    } catch (error) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function handleDelete(order: Order) {
    const prompt = lang === "sw" ? "Futa order hii? Hii haiwezi kurejeshwa." : "Delete this order? This cannot be undone.";
    if (!window.confirm(prompt)) return;
    try {
      await api.delete(`/orders/${order.id}`);
      if (expandedOrder === order.id) setExpandedOrder(null);
      toast(lang === "sw" ? "Order imefutwa." : "Order deleted.", "success");
      await fetchOrders();
    } catch (error) {
      toast(error instanceof Error ? error.message : t("common.error", lang), "error");
    }
  }

  const filtered = statusFilter === "all" ? orders : orders.filter((o) => o.status === statusFilter);

  const STATUS_FILTERS = [
    { v: "all", labelKey: "orders.all" },
    { v: "PENDING", labelKey: "orders.status.PENDING" },
    { v: "CONFIRMED", labelKey: "orders.status.CONFIRMED" },
    { v: "OUT_FOR_DELIVERY", labelKey: "orders.status.OUT_FOR_DELIVERY" },
    { v: "PARTIALLY_RECEIVED", labelKey: "orders.status.PARTIALLY_RECEIVED" },
    { v: "DELIVERED", labelKey: "orders.status.DELIVERED" },
  ];

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto pb-24 lg:pb-6">
        <div className="flex items-center justify-between mb-5">
          <div><h1 className="text-xl font-bold text-gray-900">{t("orders.title", lang)}</h1>
            <Link href="/help#purchasing-guide" className="text-sm font-semibold text-brand-800 underline">{lang === "sw" ? "Msaada wa manunuzi" : "Purchasing help"}</Link>
          </div>
          <button aria-label={t("orders.newOrder", lang)} onClick={openNewOrder}
            className="flex items-center gap-2 bg-brand-600 text-white text-sm font-medium px-4 py-2 rounded-lg">
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">{t("orders.newOrder", lang)}</span>
          </button>
        </div>

        {!loadError && <SupplierPerformance />}
        {!loadError && <SentQuoteRequests onUse={useSavedQuote} />}
        {!loadError && <PurchaseRequests sw={lang === "sw"} staff={staff} required={required} staffLimit={staffLimit} requireOrder={requireOrder} revision={revision} refresh={fetchOrders} />}

        {/* Status filter */}
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
          {STATUS_FILTERS.map(({ v, labelKey }) => (
            <button key={v} onClick={() => setStatusFilter(v)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors min-h-0 ${
                statusFilter === v ? "bg-brand-600 text-white" : "bg-white border border-gray-200 text-gray-600"
              }`}>
              {t(labelKey, lang)}
            </button>
          ))}
        </div>

        {loadError ? (
          <div role="alert" className="flex flex-col items-center gap-3 border border-red-200 bg-red-50 px-4 py-10 text-center">
            <AlertTriangle className="h-8 w-8 text-red-600" />
            <p className="max-w-md text-sm font-medium text-red-800">{loadError}</p>
            <button type="button" onClick={fetchOrders} className="min-h-0 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">
              {lang === "sw" ? "Jaribu tena" : "Try again"}
            </button>
          </div>
        ) : loading ? (
          <div className="text-center py-16 text-gray-400">{t("common.loading", lang)}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <Truck className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500">{t("orders.none", lang)}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((order) => (
              <div key={order.id} className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-gray-800">{order.supplier.name}</p>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[order.status]}`}>
                        {t(`orders.status.${order.status}`, lang)}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">
                      #{order.id.slice(-8).toUpperCase()} •{" "}
                      {new Date(order.createdAt).toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-US", { day: "numeric", month: "short" })}
                    </p>
                    {order.invoiceNumber && <p className="mt-1 text-xs text-gray-500">{lang === "sw" ? "Invoice" : "Invoice"}: {order.invoiceNumber}</p>}
                    {order.totalAmount && (
                      <p className="text-sm font-bold text-brand-700 mt-1">{formatTZS(order.totalAmount)}</p>
                    )}
                  </div>
                  <button onClick={() => setExpandedOrder(expandedOrder === order.id ? null : order.id)}
                    className="text-gray-400 min-h-0">
                    {expandedOrder === order.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>

                {expandedOrder === order.id && (
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <div className="space-y-1 mb-3">
                      {order.items.map((item) => (
                        <div key={item.productId} className="flex justify-between text-sm">
                          <span className="product-name text-gray-600">{item.product.name}</span>
                          <span className="font-medium">{item.receivedQuantity || 0} / {item.quantity} {item.product.unit}</span>
                        </div>
                      ))}
                    </div>
                    {order.note && <p className="text-xs text-gray-400 italic mb-3">"{order.note}"</p>}

                    {!["PARTIALLY_RECEIVED", "DELIVERED", "CANCELLED"].includes(order.status) && (
                      <div className="mb-3 grid gap-2 border-y border-gray-100 py-3 sm:grid-cols-2">
                        <label className="grid gap-1 text-xs font-medium text-gray-600">
                          <span>{lang === "sw" ? "Namba ya invoice ya supplier" : "Supplier invoice number"}</span>
                          <input value={invoiceDrafts[order.id] ?? order.invoiceNumber ?? ""} onChange={(event) => setInvoiceDrafts((current) => ({ ...current, [order.id]: event.target.value }))} maxLength={120} className="min-h-10 rounded-lg border border-gray-300 px-3 text-sm" placeholder="INV-001" />
                        </label>
                        <button type="button" disabled={updatingOrderId === order.id || (invoiceDrafts[order.id] || "") === (order.invoiceNumber || "")} onClick={() => saveInvoiceNumber(order)} className="self-end rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium disabled:opacity-50">
                          {lang === "sw" ? "Hifadhi invoice" : "Save invoice"}
                        </button>
                      </div>
                    )}

                    {["PENDING", "CONFIRMED", "OUT_FOR_DELIVERY"].includes(order.status) && (
                      <div className="mb-3 flex flex-wrap items-end gap-2 border-b border-gray-100 pb-3">
                        <label className="grid flex-1 gap-1 text-xs font-medium text-gray-600">
                          <span>{lang === "sw" ? "Hali ya ufuatiliaji wa supplier" : "Supplier order status"}</span>
                          <select value={statusDrafts[order.id] || order.status} onChange={(event) => setStatusDrafts((current) => ({ ...current, [order.id]: event.target.value }))} className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm">
                            {order.status === "PENDING" && <>
                              <option value="PENDING" disabled>{lang === "sw" ? "Inasubiri" : "Pending"}</option>
                              <option value="CONFIRMED">{lang === "sw" ? "Imethibitishwa" : "Confirmed"}</option>
                              <option value="OUT_FOR_DELIVERY">{lang === "sw" ? "Ipo njiani" : "Out for delivery"}</option>
                            </>}
                            {order.status === "CONFIRMED" && <>
                              <option value="CONFIRMED">{lang === "sw" ? "Imethibitishwa" : "Confirmed"}</option>
                              <option value="OUT_FOR_DELIVERY">{lang === "sw" ? "Ipo njiani" : "Out for delivery"}</option>
                            </>}
                            {order.status === "OUT_FOR_DELIVERY" && <option value="OUT_FOR_DELIVERY">{lang === "sw" ? "Ipo njiani" : "Out for delivery"}</option>}
                          </select>
                        </label>
                        <button type="button" disabled={updatingOrderId === order.id || (statusDrafts[order.id] || order.status) === order.status} onClick={() => saveTrackingStatus(order)} className="min-h-10 rounded-lg bg-brand-700 px-3 text-sm font-semibold text-white disabled:opacity-50">
                          {lang === "sw" ? "Sasisha hali" : "Update status"}
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => showWhatsApp(order.id)}
                        className="flex items-center gap-1.5 text-xs bg-green-50 text-green-700 border border-green-200 px-3 py-1.5 rounded-lg font-medium min-h-0">
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </button>
                      {!requestOnly && (order.status === "DELIVERED" || order.status === "CANCELLED") ? (
                        <button onClick={() => handleReorder(order.id)}
                          className="flex items-center gap-1.5 text-xs bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-lg font-medium min-h-0">
                          <RotateCcw className="w-3.5 h-3.5" /> {t("orders.reorder", lang)}
                        </button>
                      ) : null}
                      {!requestOnly && !order.purchaseRequest && order.status === "PENDING" && (
                        <button onClick={() => openEditOrder(order)} className="flex items-center gap-1.5 text-xs bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-lg font-medium min-h-0">
                          <Pencil className="w-3.5 h-3.5" /> {lang === "sw" ? "Hariri" : "Edit"}
                        </button>
                      )}
                      {!requestOnly && !order.purchaseRequest && (order.status === "PENDING" || (order.status === "CANCELLED" && !order.items.some((item) => item.receivedQuantity > 0))) && (
                        <button onClick={() => handleDelete(order)} className="flex items-center gap-1.5 text-xs bg-red-50 text-red-700 border border-red-200 px-3 py-1.5 rounded-lg font-medium min-h-0">
                          <Trash2 className="w-3.5 h-3.5" /> {lang === "sw" ? "Futa" : "Delete"}
                        </button>
                      )}
                      {(order.status === "CONFIRMED" || order.status === "OUT_FOR_DELIVERY" || order.status === "PARTIALLY_RECEIVED") && (
                        <button onClick={() => confirmDelivery(order.id)}
                          className="flex items-center gap-1.5 text-xs bg-brand-50 text-brand-700 border border-brand-200 px-3 py-1.5 rounded-lg font-medium min-h-0">
                          <Check className="w-3.5 h-3.5" /> {t("orders.confirmDelivery", lang)}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Order Form */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="font-semibold text-gray-900">{editOrder ? (lang === "sw" ? "Hariri order" : "Edit order") : t("orders.newOrderTitle", lang)}</h3>
              <button aria-label={lang === "sw" ? "Funga" : "Close order form"} onClick={() => { setShowForm(false); setEditOrder(null); }} className="text-gray-400 min-h-0"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1 block">{t("orders.supplierLabel", lang)}</label>
                <select aria-label={t("orders.supplierLabel", lang)} value={selectedSupplier} onChange={(e) => { setChosen(null); void selectSupplier(e.target.value); }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
                  <option value="">{t("orders.selectSupplier", lang)}</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.phone})</option>)}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium text-gray-600">{lang === "sw" ? "Bidhaa kwenye inventory yako" : "Products in your inventory"}</label>
                  <button onClick={fillLowStock}
                    className="text-xs text-brand-600 hover:underline min-h-0 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {t("orders.fillLowStock", lang)}
                  </button>
                </div>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} aria-label={lang === "sw" ? "Tafuta bidhaa kwenye inventory" : "Search inventory products"} placeholder={lang === "sw" ? "Tafuta bidhaa kwenye inventory" : "Search inventory products"} className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto mb-2">
                  {products.map((p) => {
                    const inOrder = orderItems.find((i) => i.productId === p.id);
                    return (
                      <button key={p.id} onClick={() => addItem(p)}
                        className={`text-left p-2 rounded-lg border text-xs transition-all ${inOrder ? "border-brand-400 bg-brand-50" : "border-gray-200 hover:border-brand-300"}`}>
                        <p className="product-name font-medium text-gray-800">{p.name}</p>
                        <p className="text-gray-400">{p.currentStock} {t("orders.remaining", lang)}</p>
                      </button>
                    );
                  })}
                </div>
                {orderItems.length > 0 && (
                  <div className="space-y-2 mt-2">
                    {orderItems.map((item) => {
                      const p = item;
                      return (
                        <div key={item.productId} className="flex items-center gap-2 bg-gray-50 rounded-lg p-2">
                          <span className="product-name flex-1 text-xs font-medium text-gray-700">{p?.name}</span>
                          <input aria-label={`${p?.name || "Product"} ${lang === "sw" ? "idadi" : "quantity"}`} type="number" value={item.quantity} min={1}
                            onChange={(e) => updateItemQty(item.productId, Number(e.target.value))}
                            className="w-16 border border-gray-300 rounded px-2 py-1 text-xs text-center focus:outline-none" />
                          <span className="text-xs text-gray-400">{p?.unit}</span>
                          <button aria-label={(lang === "sw" ? "Ondoa " : "Remove ") + item.name} onClick={() => removeItem(item.productId)} className="text-gray-300 hover:text-red-400 min-h-0">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {!editOrder && orderItems.length > 0 && <QuoteComparison key={cartKey} sw={lang === "sw"}
                lines={orderItems} suppliers={suppliers} onChoose={(selection, quotes) => {
                  setOffers(quotes || []);
                  if (!selection) return clearChosen();
                  setChosen(selection);
                  void selectSupplier(selection.supplierId);
                }} />}
              {chosen && <div role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
                <strong>{lang === "sw" ? "Bei zilizochaguliwa" : "Selected quote"} · {suppliers.find(s => s.id === chosen.supplierId)?.name}</strong>
                <p>{lang === "sw" ? "Bidhaa" : "Goods"} · {formatTZS(chosen.total - chosen.delivery)}</p>
                <p>{lang === "sw" ? "Weka usafiri huu unapopokea bidhaa" : "Enter this delivery cost when receiving stock"} · {formatTZS(chosen.delivery)}</p>
              </div>}

              {selectedSupplier && supplierCatalog.length > 0 && (
                <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <PackagePlus className="h-4 w-4 text-brand-700" />
                    <p className="text-xs font-semibold text-brand-900">{lang === "sw" ? "Bidhaa za catalog ya supplier" : "Supplier catalog products"}</p>
                  </div>
                  <div className="grid max-h-44 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                    {supplierCatalog.map((product) => (
                      <button key={product.id} type="button" onClick={() => openCatalogImport(product)} className="rounded-lg border border-brand-100 bg-white p-2 text-left hover:border-brand-400">
                        <p className="product-name text-xs font-semibold text-gray-900">{product.name}</p>
                        <p className="mt-0.5 text-xs text-gray-500">{formatTZS(product.price)} / {product.unit} - {product.minOrderQty}+ {lang === "sw" ? "kwa order" : "per order"}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-gray-600 mb-1 block">{lang === "sw" ? "Namba ya invoice ya supplier (hiari)" : "Supplier invoice number (optional)"}</label>
                <input aria-label={lang === "sw" ? "Namba ya invoice ya supplier" : "Supplier invoice number"} value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} maxLength={120}
                  placeholder="INV-001" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
              </div>

              <div>
                <label className="text-xs font-medium text-gray-600 mb-1 block">{t("orders.noteLabel", lang)}</label>
                <input aria-label={t("orders.noteLabel", lang)} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder={t("orders.notePlaceholder", lang)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
              </div>

              {staff && staffLimit !== null && <p className="text-xs text-gray-700">
                {lang === "sw" ? "Oda yenye thamani inayozidi kikomo hiki inahitaji idhini." : "Orders above this goods total require owner approval."} {formatTZS(staffLimit)}
                {overLimit && <strong className="block">{lang === "sw" ? "Jumla ya bidhaa imezidi kikomo. Omba idhini." : "The goods total is over the limit. Request approval."}</strong>}
              </p>}
              <div className="flex gap-2">
                <button onClick={() => { setShowForm(false); setEditOrder(null); }} className="flex-1 border border-gray-300 text-gray-600 py-2.5 rounded-lg text-sm">{t("common.cancel", lang)}</button>
                {staff && !editOrder && <button type="button" onClick={() => void handleCreate(true)} disabled={saving || !selectedSupplier || !orderItems.length}
                  className="flex-1 rounded-lg border border-brand-600 p-2 text-sm font-semibold text-brand-800 disabled:opacity-50">
                  {lang === "sw" ? "Omba idhini" : "Request approval"}
                </button>}
                {!requestOnly && <button onClick={() => void handleCreate()} disabled={overLimit || saving || !selectedSupplier || orderItems.length === 0}
                  className="flex-1 bg-brand-600 text-white py-2.5 rounded-lg text-sm font-medium disabled:opacity-60">
                  {saving ? "..." : (editOrder ? (lang === "sw" ? "Hifadhi mabadiliko" : "Save changes") : t("orders.submit", lang))}
                </button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Modal */}
      {whatsappMsg && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b">
              <h3 className="font-semibold text-gray-900 flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-green-600" /> {t("orders.whatsappTitle", lang)}
              </h3>
              <button onClick={() => setWhatsappMsg(null)} className="text-gray-400 min-h-0"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4">
              <pre className="bg-gray-50 rounded-xl p-3 text-xs text-gray-700 whitespace-pre-wrap mb-4 font-sans max-h-48 overflow-y-auto">
                {whatsappMsg.message}
              </pre>
              <div className="flex gap-2">
                <button onClick={() => navigator.clipboard.writeText(whatsappMsg.message)}
                  className="flex-1 border border-gray-300 text-gray-600 py-2.5 rounded-lg text-sm">
                  {t("orders.copyMessage", lang)}
                </button>
                {whatsappMsg.whatsappUrl && (
                  <a href={whatsappMsg.whatsappUrl} target="_blank" rel="noreferrer"
                    className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-lg text-sm font-medium text-center flex items-center justify-center gap-2">
                    <MessageCircle className="w-4 h-4" /> {t("orders.openWhatsApp", lang)}
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {catalogImport && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b p-4">
              <div>
                <h3 className="font-semibold text-gray-950">{catalogImport.name}</h3>
                <p className="text-xs text-gray-500">{lang === "sw" ? "Gharama ya supplier" : "Supplier cost"}: {formatTZS(catalogImport.price)} / {catalogImport.unit}</p>
              </div>
              <button type="button" onClick={() => setCatalogImport(null)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <label className="block text-sm font-medium text-gray-700">
                {lang === "sw" ? "Bei yako ya kuuza (TZS)" : "Your retail price (TZS)"}
                <CurrencyInput value={retailPriceDraft} onChange={setRetailPriceDraft} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {lang === "sw" ? "Kiwango cha tahadhari ya stock" : "Low-stock alert level"}
                <input value={minimumStockDraft} onChange={(event) => setMinimumStockDraft(event.target.value)} type="number" min="0" step="1" inputMode="numeric" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
              <p className="text-xs leading-5 text-gray-500">{lang === "sw" ? "Bidhaa itaongezwa kwenye inventory yako ikiwa na stock sifuri, kisha itaongezwa kwenye order hii. Stock itaingia ukithibitisha delivery." : "This adds a zero-stock item to your inventory and to this order. Stock is added only when delivery is confirmed."}</p>
              <button type="button" disabled={saving} onClick={importCatalogProduct} className="min-h-11 w-full rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                {saving ? "..." : (lang === "sw" ? "Ongeza kwenye inventory na order" : "Add to inventory and order")}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
