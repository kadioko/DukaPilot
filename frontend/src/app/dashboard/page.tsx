"use client";
import { useState, useEffect } from "react";
import AppShell from "@/components/layout/AppShell";
import { ApiError, api, formatTZS } from "@/lib/api";
import { t, useLang } from "@/lib/i18n";
import Link from "next/link";
import {
  TrendingUp,
  ShoppingCart,
  AlertTriangle,
  Clock,
  BarChart2,
  ArrowRight,
  Package,
  Sparkles,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

interface DashboardData {
  period: string;
  periodBounds?: { from: string; to: string; timeZone: string } | null;
  features?: { staff: boolean; assistant: boolean; exports: boolean };
  summary: {
    totalSales: number;
    returnedSales: number;
    netSales: number;
    cashCollected: number;
    creditSales: number;
    missingCostSalesRevenue: number;
    costComplete: boolean;
    totalProfit: number;
    totalExpenses: number;
    netProfit: number;
    expenseCount: number;
    salesCount: number;
    pendingOrders: number;
    totalProducts: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  comparison: Record<string, { current: number; previous: number; change: number; changePercent: number | null }> | null;
  allTimeSummary: {
    totalSales: number;
    returnedSales: number;
    totalProfit: number;
    totalExpenses: number;
    netProfit: number;
    missingCostSalesRevenue: number;
    costComplete: boolean;
    expenseCount: number;
    salesCount: number;
    firstSaleAt: string | null;
  };
  lowStockAlerts: Array<{ id: string; name: string; currentStock: number; minimumStock: number; unit: string; buyingPrice: number; sellingPrice: number }>;
  recentSales: Array<{ id: string; totalAmount: number; profit: number; paymentMethod: string; createdAt: string }>;
  dailyChart: Array<{ date: string; sales: number; profit: number }>;
  paymentBreakdown: Array<{ paymentMethod: string; totalAmount: number; salesCount: number }>;
  historyTimeline: Array<{ period: string; sales: number; profit: number; salesCount: number }>;
  topProducts: Array<{ product: { name: string; unit: string }; totalQuantity: number; totalRevenue: number }>;
}

const PERIODS = [
  { key: "today", labelKey: "common.today" },
  { key: "yesterday", labelKey: "common.yesterday" },
  { key: "week", labelKey: "common.week" },
  { key: "month", labelKey: "common.month" },
  { key: "lastMonth", labelKey: "common.lastMonth" },
  { key: "all", labelKey: "common.all" },
] as const;

const PAYMENT_LABELS: Record<string, string> = {
  CASH: "Taslimu",
  MPESA: "M-Pesa",
  TIGOPESA: "Tigo Pesa",
  AIRTEL_MONEY: "Airtel",
  HALOPESA: "HaloPesa",
  BANK: "Benki",
  CREDIT: "Mkopo",
};

export default function DashboardPage() {
  const lang = useLang();
  const [data, setData] = useState<DashboardData | null>(null);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("today");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setLoadError(null);
    api.get<DashboardData>(`/dashboard?period=${period}`, lang)
      .then((result) => {
        if (!active) return;
        if ((period === "yesterday" || period === "lastMonth") && (result.period !== period || !result.periodBounds || result.periodBounds.timeZone !== "Africa/Dar_es_Salaam")) {
          setLoadError(lang === "sw" ? "Takwimu za kipindi hiki hazipatikani bado. Tafadhali jaribu tena baadaye." : "Figures for this period are not available yet. Please try again later.");
          return;
        }
        setData(result);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof ApiError ? error.message : t("api.error.unavailable", lang));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, retryAttempt, lang]);

  if (loading && !data) {
    return (
      <AppShell>
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
        </div>
      </AppShell>
    );
  }

  if (loadError && !data) {
    return (
      <AppShell>
        <section className="mx-auto mt-12 max-w-lg rounded-lg border border-amber-200 bg-amber-50 p-5 text-amber-950" role="alert">
          <h1 className="text-base font-semibold">{lang === "sw" ? "Muhtasari haujapakia" : "Dashboard couldn't load"}</h1>
          <p className="mt-2 text-sm">{loadError}</p>
          <button onClick={() => setRetryAttempt((attempt) => attempt + 1)} className="mt-4 min-h-10 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
            {t("common.retry", lang)}
          </button>
        </section>
      </AppShell>
    );
  }

  const s = data?.summary;
  const allTime = data?.allTimeSummary;
  const currentPeriodLabel = t(PERIODS.find((p) => p.key === period)?.labelKey || "common.today", lang);
  const noPeriodData = (lang === "sw" ? `Hakuna mauzo ya ${currentPeriodLabel.toLowerCase()} bado.` : `No sales recorded for ${currentPeriodLabel.toLowerCase()} yet.`);
  const hasPeriodActivity = Boolean((s?.salesCount || 0) > 0 || (s?.totalExpenses || 0) > 0 || (s?.pendingOrders || 0) > 0);
  const hasChartActivity = Boolean(data?.dailyChart.some((item) => item.sales !== 0 || item.profit !== 0));

  function paymentLabel(paymentMethod: string) {
    if (paymentMethod === "BANK") return t("sales.bank", lang);
    if (paymentMethod === "CASH") return t("sales.cash", lang);
    if (paymentMethod === "MPESA") return t("sales.mpesa", lang);
    if (paymentMethod === "TIGOPESA") return t("sales.tigopesa", lang);
    if (paymentMethod === "AIRTEL_MONEY") return t("sales.airtel", lang);
    if (paymentMethod === "HALOPESA") return t("sales.halopesa", lang);
    if (paymentMethod === "CREDIT") return t("sales.credit", lang);
    return PAYMENT_LABELS[paymentMethod] || paymentMethod;
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl pb-20 lg:pb-6">
        <section className="mb-6 overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm">
          <div className="grid gap-0 lg:grid-cols-[1fr_320px]">
            <div className="p-5 sm:p-6 lg:p-7">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-brand-700">DukaPilot</p>
                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-gray-950 sm:text-3xl">
                    {t("dashboard.title", lang)}
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-600">
                    {lang === "sw"
                      ? `Muhtasari wa ${currentPeriodLabel.toLowerCase()} na hatua muhimu za duka lako.`
                      : `${period === "today" ? "Today's" : period === "yesterday" ? "Yesterday's" : currentPeriodLabel} performance and the next actions your shop needs.`}
                  </p>
                </div>
                <Link
                  href="/sales"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-800"
                >
                  <ShoppingCart className="h-4 w-4" />
                  {t("sales.startSale", lang)}
                </Link>
                <Link
                  href="/analytics"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50"
                >
                  <BarChart2 className="h-4 w-4" />
                  {lang === "sw" ? "Uchambuzi" : "Analytics"}
                </Link>
              </div>

              <div className="mt-6 grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 sm:grid-cols-6">
                {PERIODS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => setPeriod(p.key)}
                    aria-pressed={period === p.key}
                    className={`min-h-10 rounded-lg px-1 py-2 text-sm font-semibold transition-colors ${
                      period === p.key
                        ? "bg-white text-brand-800 shadow-sm"
                        : "text-gray-500 hover:text-gray-800"
                    }`}
                  >
                    {t(p.labelKey, lang)}
                  </button>
                ))}
              </div>

              <div className="mt-5">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">{lang === "sw" ? `Kipindi hiki: ${currentPeriodLabel}` : `This period: ${currentPeriodLabel}`}</p>
                {!hasPeriodActivity && (
                  <div className="mb-3 flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold">{noPeriodData}</p>
                      <p className="mt-1 text-xs text-sky-800">{lang === "sw" ? "Chagua kipindi kingine au rekodi mauzo ya kwanza katika kipindi hiki." : "Choose another period or record the first sale for this period."}</p>
                    </div>
                    {period !== "all" && allTime?.salesCount ? (
                      <button onClick={() => setPeriod("all")} className="rounded-lg bg-white px-4 py-2 font-semibold text-sky-800 shadow-sm">{lang === "sw" ? "Ona muda wote" : "View all time"}</button>
                    ) : (
                      <Link href="/sales" className="rounded-lg bg-sky-800 px-4 py-2 text-center font-semibold text-white">{t("sales.startSale", lang)}</Link>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-gray-200 bg-gray-50 xl:grid-cols-4">
                  <PeriodStat label={lang === "sw" ? "Mauzo baada ya marejesho" : "Sales after returns"} value={formatTZS(s?.netSales || 0)} sub={lang === "sw" ? `Mauzo ${formatTZS(s?.totalSales || 0)} · marejesho ${formatTZS(s?.returnedSales || 0)}` : `Gross ${formatTZS(s?.totalSales || 0)} · returns ${formatTZS(s?.returnedSales || 0)}`} />
                  <PeriodStat label={lang === "sw" ? "Pesa zilizokusanywa baada ya refund" : "Cash after refunds"} value={formatTZS(s?.cashCollected || 0)} sub={lang === "sw" ? "Mauzo yasiyo ya mkopo + malipo ya madeni - refunds" : "Non-credit sales + debt payments - refunds"} />
                  <PeriodStat label={lang === "sw" ? "Mauzo ya mkopo" : "Credit sales"} value={formatTZS(s?.creditSales || 0)} />
                  <PeriodStat label={period === "today" ? (lang === "sw" ? "Faida ghafi ya leo" : "Today's gross profit") : (lang === "sw" ? "Faida ghafi" : "Gross profit")} value={formatTZS(s?.totalProfit || 0)} danger={(s?.totalProfit || 0) < 0} sub={s && s.totalSales > 0 ? `${((s.totalProfit / s.totalSales) * 100).toFixed(0)}% ${t("dashboard.margin", lang)}` : undefined} comparison={data?.comparison?.grossProfit} sw={lang === "sw"} />
                  <PeriodStat label={lang === "sw" ? "Matumizi" : "Expenses"} value={formatTZS(s?.totalExpenses || 0)} />
                  <PeriodStat label={lang === "sw" ? "Faida halisi" : "Net profit"} value={formatTZS(s?.netProfit || 0)} danger={(s?.netProfit || 0) < 0} comparison={data?.comparison?.netProfit} sw={lang === "sw"} />
                  <PeriodStat label={t("dashboard.salesCount", lang)} value={String(s?.salesCount || 0)} comparison={data?.comparison?.salesCount} sw={lang === "sw"} />
                  <PeriodStat label={t("dashboard.pendingOrders", lang)} value={String(s?.pendingOrders || 0)} />
                </div>
                {(s?.missingCostSalesRevenue || 0) > 0 && <p role="status" className="mt-3 border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">{lang === "sw" ? `Bei ya gharama haipo kwa mauzo yenye thamani ya ${formatTZS(s?.missingCostSalesRevenue || 0)}. Faida inayoonyeshwa inahusu bidhaa zenye gharama iliyorekodiwa pekee.` : `${formatTZS(s?.missingCostSalesRevenue || 0)} of sales has no recorded item cost. Profit shown covers costed items only and is incomplete.`}</p>}
              </div>
            </div>
            <div className="border-t border-gray-100 bg-gray-950 p-5 text-white lg:border-l lg:border-t-0 sm:p-6 lg:p-7">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-brand-300" />
                <p className="text-sm font-bold">{lang === "sw" ? "Kinachohitaji hatua" : "Needs attention"}</p>
              </div>
              {data?.features?.assistant && period === "today" && s && (
                <div className="mt-4 rounded-xl bg-white/10 p-3 text-sm leading-6">
                  <p className="font-bold">{lang === "sw" ? "Muhtasari wa leo" : "Today’s briefing"}</p>
                  <p>{lang === "sw" ? "Mauzo halisi" : "Net sales"} · {formatTZS(s.netSales ?? (s.totalSales - (s.returnedSales || 0)))}</p>
                  <p>{lang === "sw" ? "Matumizi" : "Expenses"} · {formatTZS(s.totalExpenses)}</p>
                  {s.outOfStockCount > 0 ? (
                    <Link href="/inventory?stockStatus=OUT" className="font-semibold text-brand-200 underline">
                      {lang === "sw" ? `Kagua bidhaa ${s.outOfStockCount} zilizoisha` : `Review ${s.outOfStockCount} out of stock`}
                    </Link>
                  ) : s.lowStockCount > 0 ? (
                    <Link href="/inventory?stockStatus=LOW" className="font-semibold text-brand-200 underline">
                      {lang === "sw" ? `Kagua bidhaa ${s.lowStockCount} zinazopungua` : `Review ${s.lowStockCount} low on stock`}
                    </Link>
                  ) : s.pendingOrders > 0 ? (
                    <Link href="/orders" className="font-semibold text-brand-200 underline">{lang === "sw" ? "Kagua oda zinazosubiri" : "Check pending orders"}</Link>
                  ) : null}
                </div>
              )}
              <div className="mt-5 space-y-3">
                <QuickAction
                  href="/inventory"
                  icon={<Package className="h-4 w-4" />}
                  label={lang === "sw" ? "Bidhaa zinazohitaji hatua" : "Items needing attention"}
                  value={String((s?.lowStockCount || 0) + (s?.outOfStockCount || 0))}
                />
                <QuickAction
                  href="/orders"
                  icon={<Clock className="h-4 w-4" />}
                  label={t("dashboard.pendingOrders", lang)}
                  value={String(s?.pendingOrders || 0)}
                />
                {data?.features?.assistant !== false ? (
                  <QuickAction
                    href="/assistant"
                    icon={<Sparkles className="h-4 w-4" />}
                    label={lang === "sw" ? "AI hatua za leo" : "AI next actions"}
                    value={lang === "sw" ? "Fungua" : "Open"}
                  />
                ) : (
                  <QuickAction
                    href="/billing"
                    icon={<Sparkles className="h-4 w-4" />}
                    label={lang === "sw" ? "Fungua AI kwa Pro" : "Unlock AI with Pro"}
                    value="Pro"
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">{lang === "sw" ? "Tangu kuanza kutumia DukaPilot" : "All time"}</p>
        <div className="mb-6 grid gap-3 lg:grid-cols-5">
          <KpiCard
            label={t("dashboard.allTime", lang)}
            value={formatTZS((allTime?.totalSales || 0) - (allTime?.returnedSales || 0))}
            icon={<ShoppingCart className="w-5 h-5 text-sky-600" />}
            color="blue"
            sub={`${formatTZS(allTime?.returnedSales || 0)} ${lang === "sw" ? "marejesho" : "returns"}`}
          />
          <KpiCard
            label={lang === "sw" ? "Faida kabla ya matumizi" : "Gross profit"}
            value={formatTZS(allTime?.totalProfit || 0)}
            icon={<TrendingUp className="w-5 h-5 text-emerald-600" />}
            color="green"
            danger={(allTime?.totalProfit || 0) < 0}
          />
          <KpiCard
            label={lang === "sw" ? "Faida halisi" : "Net profit"}
            value={formatTZS(allTime?.netProfit || 0)}
            icon={<TrendingUp className="w-5 h-5 text-green-600" />}
            color="green"
            danger={(allTime?.netProfit || 0) < 0}
            sub={`${formatTZS(allTime?.totalExpenses || 0)} ${lang === "sw" ? "matumizi" : "expenses"}`}
          />
          <KpiCard
            label={t("dashboard.salesCount", lang)}
            value={String(allTime?.salesCount || 0)}
            icon={<BarChart2 className="w-5 h-5 text-violet-600" />}
            color="purple"
          />
          <KpiCard
            label={t("dashboard.started", lang)}
            value={allTime?.firstSaleAt ? new Date(allTime.firstSaleAt).toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-US", { month: "short", year: "numeric" }) : "-"}
            icon={<Clock className="w-5 h-5 text-amber-600" />}
            color="orange"
          />
        </div>
        {(allTime?.missingCostSalesRevenue || 0) > 0 && <p role="status" className="mb-6 border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">{lang === "sw" ? `Kwa muda wote, gharama haipo kwa mauzo yenye thamani ya ${formatTZS(allTime?.missingCostSalesRevenue || 0)}. Faida inaonyesha bidhaa zenye gharama iliyorekodiwa pekee.` : `Across all time, ${formatTZS(allTime?.missingCostSalesRevenue || 0)} in sales has no recorded cost. Profit includes costed items only.`}</p>}

        {data && data.lowStockAlerts.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2 className="font-semibold text-amber-800 text-sm">
                {lang === "sw" ? "Bidhaa zinazohitaji hatua" : "Items needing attention"} ({data.lowStockAlerts.length})
              </h2>
            </div>
            <div className="space-y-2">
              {data.lowStockAlerts.slice(0, 5).map((p) => (
                <div key={p.id} className="flex items-center justify-between">
                  <span className="product-name text-sm text-amber-900 font-medium">{p.name}</span>
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-bold ${p.currentStock === 0 ? "text-red-600" : "text-amber-700"}`}>
                      {p.currentStock === 0 ? t("inventory.outOfStockBadge", lang).toUpperCase() : `${p.currentStock} ${p.unit} ${t("dashboard.remaining", lang)}`}
                    </span>
                  </div>
                </div>
              ))}
              {data.lowStockAlerts.length > 5 && (
                <p className="text-amber-600 text-xs">+{data.lowStockAlerts.length - 5} {t("dashboard.more", lang)}...</p>
              )}
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-800 mb-4 text-sm">{t("dashboard.weeklyChart", lang)}</h2>
            {hasChartActivity ? <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data?.dailyChart || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => {
                    const d = new Date(v);
                    return d.toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-US", { weekday: "short" });
                  }}
                />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} domain={["auto", "auto"]} tickFormatter={(v) => v === 0 ? "0" : `${Math.round(v / 1000)}k`} />
                <Tooltip
                  formatter={(value, name) => [
                    formatTZS(typeof value === "number" ? value : 0),
                    name === "sales" ? t("dashboard.sales", lang) : t("dashboard.profit", lang),
                  ]}
                />
                <Bar dataKey="sales" fill="#16a34a" radius={[4, 4, 0, 0]} name="sales" />
                <Bar dataKey="profit" fill="#86efac" radius={[4, 4, 0, 0]} name="profit" />
              </BarChart>
            </ResponsiveContainer> : <div className="flex h-[200px] items-center justify-center rounded-lg bg-gray-50 px-4 text-center text-sm text-gray-500">{noPeriodData}</div>}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-800 mb-4 text-sm">{t("dashboard.topProducts", lang)} - {currentPeriodLabel}</h2>
            {data?.topProducts.length === 0 ? (
              <div className="py-8 text-center"><p className="text-sm text-gray-400">{data?.allTimeSummary.salesCount ? noPeriodData : t("dashboard.noData", lang)}</p>{period !== "all" && data?.allTimeSummary.salesCount ? <button onClick={() => setPeriod("all")} className="mt-2 text-sm font-semibold text-brand-700 hover:underline">{lang === "sw" ? "Ona muda wote" : "View all time"}</button> : null}</div>
            ) : (
              <div className="space-y-3">
                {data?.topProducts.map((tp, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="w-5 h-5 rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex items-center justify-center flex-shrink-0">
                      {i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="product-name text-sm font-medium text-gray-800 truncate">{tp.product?.name}</p>
                      <p className="text-xs text-gray-500">
                        {tp.totalQuantity} {tp.product?.unit} {t("dashboard.transactions", lang)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-brand-700">
                      {formatTZS(tp.totalRevenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-6 mt-6">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-800 mb-4 text-sm">{t("dashboard.paymentMix", lang)} - {currentPeriodLabel}</h2>
            {data?.paymentBreakdown.length === 0 ? (
              <div className="py-8 text-center"><p className="text-sm text-gray-400">{data?.allTimeSummary.salesCount ? noPeriodData : t("dashboard.noData", lang)}</p>{period !== "all" && data?.allTimeSummary.salesCount ? <button onClick={() => setPeriod("all")} className="mt-2 text-sm font-semibold text-brand-700 hover:underline">{lang === "sw" ? "Ona muda wote" : "View all time"}</button> : null}</div>
            ) : (
              <div className="space-y-3">
                {data?.paymentBreakdown.map((item) => (
                  <div key={item.paymentMethod} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-gray-800">{paymentLabel(item.paymentMethod)}</p>
                      <p className="text-xs text-gray-500">{item.salesCount} {t("dashboard.transactions", lang)}</p>
                    </div>
                    <p className="text-sm font-semibold text-brand-700">{formatTZS(item.totalAmount)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-800 mb-4 text-sm">{t("dashboard.businessHistory", lang)}</h2>
            {data?.historyTimeline.length === 0 ? (
              <p className="text-gray-400 text-sm text-center py-8">{t("dashboard.noData", lang)}</p>
            ) : (
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {data?.historyTimeline.slice().reverse().map((item) => (
                  <div key={item.period} className="flex items-start justify-between border-b border-gray-100 pb-3">
                    <div>
                      <p className="text-sm font-medium text-gray-800">{new Date(`${item.period}-01T12:00:00Z`).toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-TZ", { month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}</p>
                      <p className="text-xs text-gray-500">{item.salesCount} {t("dashboard.transactions", lang)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-gray-900">{formatTZS(item.sales)}</p>
                      <p className={`text-xs ${item.profit < 0 ? "font-semibold text-red-600" : "text-green-600"}`}>{item.profit >= 0 ? "+" : ""}{formatTZS(item.profit)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {data && data.recentSales.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-4 mt-6">
            <h2 className="font-semibold text-gray-800 mb-4 text-sm">{t("dashboard.recentSales", lang)}</h2>
            <div className="divide-y divide-gray-100">
              {data.recentSales.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{formatTZS(s.totalAmount)}</p>
                    <p className="text-xs text-gray-500">
                      {paymentLabel(s.paymentMethod)} •{" "}
                      {new Date(s.createdAt).toLocaleTimeString(lang === "sw" ? "sw-TZ" : "en-US", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${s.profit < 0 ? "text-red-600" : "text-brand-600"}`}>{s.profit >= 0 ? "+" : ""}{formatTZS(s.profit)}</p>
                    <p className="text-xs text-gray-400">{t("dashboard.profit", lang).toLowerCase()}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function PeriodStat({ label, value, sub, danger = false, comparison, sw = false }: { label: string; value: string; sub?: string; danger?: boolean; comparison?: { change: number; changePercent: number | null }; sw?: boolean }) {
  return (
    <div className="min-w-0 border-b border-r border-gray-200 px-3 py-3 last:border-r-0 xl:border-b-0">
      <p className={`break-words text-base font-bold leading-tight ${danger ? "text-red-700" : "text-gray-950"}`}>{value}</p>
      <p className="mt-1 text-xs font-medium leading-4 text-gray-600">{label}</p>
      {sub && <p className="mt-1 text-[11px] leading-4 text-gray-500">{sub}</p>}
      {comparison && <p className={`mt-1 text-[11px] leading-4 ${comparison.change >= 0 ? "text-emerald-700" : "text-red-700"}`}>{comparison.change >= 0 ? "+" : ""}{comparison.changePercent === null ? formatTZS(comparison.change) : `${comparison.changePercent}%`} {sw ? "dhidi ya kipindi kilichopita" : "vs previous period"}</p>}
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon,
  color,
  sub,
  danger = false,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: string;
  sub?: string;
  danger?: boolean;
}) {
  const bgMap: Record<string, string> = {
    blue: "bg-sky-50 text-sky-700 ring-sky-100",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    purple: "bg-violet-50 text-violet-700 ring-violet-100",
    orange: "bg-amber-50 text-amber-700 ring-amber-100",
  };
  return (
    <div className={`rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md ${danger ? "border-red-300" : "border-gray-200 hover:border-brand-200"}`}>
      <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${bgMap[color]}`}>
        {icon}
      </div>
      <p className={`break-words text-lg font-bold leading-tight ${danger ? "text-red-700" : "text-gray-950"}`}>{value}</p>
      <p className="mt-1 text-xs font-medium text-gray-500">{label}</p>
      {sub && <p className="mt-1 text-xs text-gray-400">{sub}</p>}
    </div>
  );
}

function QuickAction({
  href,
  icon,
  label,
  value,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/10 p-3 text-sm transition hover:bg-white/15">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-200">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block whitespace-normal break-words font-medium leading-5 text-gray-100">{label}</span>
      </span>
      <span className="flex flex-shrink-0 items-center gap-1 font-bold text-white">
        {value}
        <ArrowRight className="h-3.5 w-3.5 text-gray-400 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
