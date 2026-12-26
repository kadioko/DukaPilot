"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { QRCodeCanvas } from "qrcode.react";
import AppShell from "@/components/layout/AppShell";
import { api, invalidateCurrentSession } from "@/lib/api";
import { t, useLang, setLanguage as setAppLanguage } from "@/lib/i18n";
import { Store, User, Lock, Globe, Check, ChevronDown, Bell, ScanLine, Copy, Download, ExternalLink, QrCode, Share2, Tags, Sparkles } from "lucide-react";
import NotificationSettings from "@/components/notifications/NotificationSettings";

interface UserSettings {
  id: string;
  phone: string;
  name: string;
  role: string;
  language: string;
  isStaff?: boolean;
  externalAi?: { available: boolean; enabled: boolean; canManage: boolean; consentAt?: string | null; dailyLimit: number };
  shop?: {
    id: string;
    name: string;
    location: string;
    district?: string | null;
    category: string;
    isCatalogPublished: boolean;
    allowVariableSalePrices?: boolean;
    productNameCase?: "ORIGINAL" | "UPPERCASE" | "LOWERCASE";
    allowUsdPurchaseCosts?: boolean;
    productVariantsEnabled?: boolean;
    hiddenMenuItems?: string[];
  };
}

const SHOP_CATEGORIES = [
  { value: "grocery", sw: "Mboga na Vyakula", en: "Grocery" },
  { value: "pharmacy", sw: "Duka la Dawa", en: "Pharmacy" },
  { value: "beauty", sw: "Urembo", en: "Beauty & Cosmetics" },
  { value: "bar", sw: "Bar", en: "Bar" },
  { value: "restaurant", sw: "Mgahawa", en: "Restaurant" },
  { value: "hardware", sw: "Vifaa vya Ujenzi", en: "Hardware" },
  { value: "electronics", sw: "Umeme / Simu", en: "Electronics" },
  { value: "clothing", sw: "Nguo", en: "Clothing" },
  { value: "livestock", sw: "Ufugaji wa Mifugo na Kuku", en: "Livestock & Poultry Farm" },
  { value: "farm", sw: "Mazao na Ufugaji", en: "Crop & Livestock Farm" },
  { value: "general", sw: "Bidhaa Mchanganyiko", en: "General / Mixed" },
];

const OPTIONAL_MENU_ITEMS = [
  ["/assistant", "Msaidizi wa AI", "AI assistant"], ["/daily-close", "Shift na kufunga siku", "Shifts and daily close"],
  ["/debts", "Madeni", "Debts"], ["/orders/customers", "Maagizo ya wateja", "Customer orders"],
  ["/quotations", "Nukuu", "Quotations"], ["/receiving", "Kupokea bidhaa", "Receive stock"],
  ["/food-preparation", "Maandalizi ya chakula", "Food preparation"], ["/farm", "Ufugaji", "Livestock"],
  ["/crops", "Mazao", "Crops"], ["/barcodes", "Barcode na lebo", "Barcodes and labels"],
  ["/suppliers", "Wasambazaji", "Suppliers"], ["/orders", "Manunuzi", "Purchases"],
  ["/expenses", "Matumizi", "Expenses"], ["/analytics", "Uchambuzi", "Analytics"],
  ["/wallet", "Wallet ya biashara", "Business wallet"], ["/billing", "Usajili na malipo", "Subscription and billing"],
  ["/staff", "Wafanyakazi", "Staff"], ["/branches", "Matawi", "Branches"], ["/referrals", "Rufaa", "Referrals"],
] as const;

function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 bg-gray-50">
        <span className="text-brand-600">{icon}</span>
        <h2 className="font-semibold text-gray-800 text-sm">{title}</h2>
      </div>
      <div className="p-4 space-y-4">{children}</div>
    </div>
  );
}

function SuccessBanner({ msg }: { msg: string }) {
  return (
    <div className="flex items-center gap-2 bg-green-50 border border-green-200 text-green-700 rounded-lg px-3 py-2 text-sm">
      <Check className="w-4 h-4 flex-shrink-0" />
      {msg}
    </div>
  );
}

function ProductVariantsToggle({ enabled, lang, onSaved }: { enabled: boolean; lang: ReturnType<typeof useLang>; onSaved: (enabled: boolean) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return <div className="space-y-2">
    <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
      <input type="checkbox" checked={enabled} disabled={saving} onChange={async (event) => {
        const next = event.target.checked;
        setSaving(true);
        setError("");
        try {
          const result = await api.patch<{ productVariantsEnabled: boolean }>("/settings/product-variants", { enabled: next }, lang);
          onSaved(result.productVariantsEnabled);
        } catch (cause) { setError(cause instanceof Error ? cause.message : (lang === "sw" ? "Imeshindikana kuhifadhi." : "Could not save the setting.")); }
        finally { setSaving(false); }
      }} />
      {lang === "sw" ? "Ruhusu bidhaa zenye saizi au rangi tofauti" : "Enable sizes and colours"}
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}

export default function SettingsPage() {
  const lang = useLang();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [languageError, setLanguageError] = useState(false);

  // Shop form
  const [shopName, setShopName] = useState("");
  const [shopLocation, setShopLocation] = useState("");
  const [shopDistrict, setShopDistrict] = useState("");
  const [shopCategory, setShopCategory] = useState("general");
  const [catalogPublished, setCatalogPublished] = useState(true);
  const [shopSaving, setShopSaving] = useState(false);
  const [shopMsg, setShopMsg] = useState("");
  const [shopError, setShopError] = useState("");
  const [catalogOrigin, setCatalogOrigin] = useState("");
  const [catalogShareMsg, setCatalogShareMsg] = useState("");
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  // Profile form
  const [displayName, setDisplayName] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");

  // PIN form
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinSaving, setPinSaving] = useState(false);
  const [pinMsg, setPinMsg] = useState("");
  const [pinError, setPinError] = useState("");
  const [barcodeSettings, setBarcodeSettings] = useState<Record<string, boolean> | null>(null);
  const [hiddenMenuItems, setHiddenMenuItems] = useState<string[]>([]);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuError, setMenuError] = useState("");
  const [variablePricesEnabled, setVariablePricesEnabled] = useState(false);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingError, setPricingError] = useState("");
  const [pricingMsg, setPricingMsg] = useState("");
  const [nameCaseSaving, setNameCaseSaving] = useState(false);
  const [purchaseCurrencySaving, setPurchaseCurrencySaving] = useState(false);
  const [purchaseCurrencyError, setPurchaseCurrencyError] = useState("");
  const [nameCaseError, setNameCaseError] = useState("");
  const [nameCaseMessage, setNameCaseMessage] = useState("");
  const [externalAiSaving, setExternalAiSaving] = useState(false);
  const [externalAiError, setExternalAiError] = useState("");
  const [externalAiMsg, setExternalAiMsg] = useState("");

  useEffect(() => {
    setCatalogOrigin(window.location.origin);
    api.get<{ settings: UserSettings }>("/settings")
      .then((d) => {
        const s = d.settings;
        setSettings(s);
        setDisplayName(s.name);
        if (s.shop) {
          setShopName(s.shop.name);
          setShopLocation(s.shop.location);
          setShopDistrict(s.shop.district || "");
          setShopCategory(s.shop.category);
          setCatalogPublished(s.shop.isCatalogPublished !== false);
          setVariablePricesEnabled(s.shop.allowVariableSalePrices === true);
          setHiddenMenuItems(s.shop.hiddenMenuItems || []);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
    api.get<{ settings: Record<string, boolean> }>("/barcodes/settings").then((data) => setBarcodeSettings(data.settings)).catch(() => {});
  }, []);

  async function saveShop(e: React.FormEvent) {
    e.preventDefault();
    setShopError("");
    setShopMsg("");
    if (!shopName.trim() || !shopLocation.trim()) {
      setShopError(lang === "sw" ? "Jina la duka/biashara na jiji lazima yajazwe" : "Shop/business name and city are required");
      return;
    }
    setShopSaving(true);
    try {
      await api.patch("/settings/shop", {
        name: shopName.trim(),
        location: shopLocation.trim(),
        district: shopDistrict.trim() || null,
        category: shopCategory,
        isCatalogPublished: catalogPublished,
      });
      setShopMsg(t("settings.saved", lang));
      setSettings((prev) => prev ? {
        ...prev,
        shop: prev.shop ? { ...prev.shop, name: shopName.trim(), location: shopLocation.trim(), district: shopDistrict.trim() || null, category: shopCategory, isCatalogPublished: catalogPublished } : prev.shop,
      } : prev);
      setTimeout(() => setShopMsg(""), 3000);
    } catch (err: unknown) {
      setShopError(err instanceof Error ? err.message : t("common.error", lang));
    } finally {
      setShopSaving(false);
    }
  }

  async function updateVariablePrices(enabled: boolean) {
    const previous = variablePricesEnabled;
    setVariablePricesEnabled(enabled);
    setPricingSaving(true);
    setPricingError("");
    setPricingMsg("");
    try {
      const result = await api.patch<{ allowVariableSalePrices: boolean }>("/settings/sale-pricing", { allowVariableSalePrices: enabled }, lang);
      setVariablePricesEnabled(result.allowVariableSalePrices);
      setPricingMsg(lang === "sw" ? "Mpangilio wa bei umehifadhiwa." : "Sale pricing setting saved.");
    } catch (error) {
      setVariablePricesEnabled(previous);
      setPricingError(error instanceof Error ? error.message : (lang === "sw" ? "Bei haikuhifadhiwa." : "Could not save sale pricing."));
    } finally {
      setPricingSaving(false);
    }
  }

  async function updateProductNameCase(value: "ORIGINAL" | "UPPERCASE" | "LOWERCASE") {
    setNameCaseSaving(true);
    setNameCaseError("");
    setNameCaseMessage("");
    try {
      const result = await api.patch<{ productNameCase: "ORIGINAL" | "UPPERCASE" | "LOWERCASE" }>("/settings/product-name-case", { productNameCase: value }, lang);
      setSettings((current) => current?.shop ? { ...current, shop: { ...current.shop, productNameCase: result.productNameCase } } : current);
      invalidateCurrentSession();
      window.dispatchEvent(new CustomEvent("dukapilot:product-name-case", { detail: result.productNameCase }));
      setNameCaseMessage(lang === "sw" ? "Mpangilio umehifadhiwa." : "Setting saved.");
    } catch (error) {
      setNameCaseError(error instanceof Error ? error.message : t("common.error", lang));
    } finally {
      setNameCaseSaving(false);
    }
  }

  async function updateExternalAi(enabled: boolean) {
    if (!settings?.externalAi?.canManage || externalAiSaving) return;
    setExternalAiSaving(true);
    setExternalAiError("");
    setExternalAiMsg("");
    try {
      const result = await api.patch<{ externalAi: NonNullable<UserSettings["externalAi"]> }>("/settings/external-ai", { enabled }, lang);
      setSettings((current) => current ? { ...current, externalAi: result.externalAi } : current);
      setExternalAiMsg(lang === "sw" ? (enabled ? "Umeruhusu Cloudflare AI kwa biashara hii." : "Cloudflare AI imezimwa.") : (enabled ? "Cloudflare AI is enabled for this business." : "Cloudflare AI is turned off."));
    } catch (error) {
      setExternalAiError(error instanceof Error ? error.message : (lang === "sw" ? "Mpangilio haukuhifadhiwa." : "Could not save this setting."));
    } finally {
      setExternalAiSaving(false);
    }
  }

  const catalogUrl = settings?.shop && catalogOrigin ? `${catalogOrigin}/catalog/${settings.shop.id}` : "";
  const catalogHasUnsavedChange = settings?.shop?.isCatalogPublished !== catalogPublished;

  async function copyCatalogUrl() {
    if (!catalogUrl) return;
    try {
      await navigator.clipboard.writeText(catalogUrl);
      setCatalogShareMsg(lang === "sw" ? "Link imenakiliwa." : "Link copied.");
    } catch {
      setCatalogShareMsg(lang === "sw" ? "Link haikunakiliwa. Nakili kutoka kwenye kisanduku." : "Could not copy the link. Copy it from the field.");
    }
  }

  async function shareCatalogUrl() {
    if (!catalogUrl) return;
    const text = lang === "sw"
      ? `Karibu ${shopName}. Angalia bidhaa na tuma agizo hapa: ${catalogUrl}`
      : `Welcome to ${shopName}. Browse products and place an order here: ${catalogUrl}`;
    try {
      if (navigator.share) await navigator.share({ title: shopName, text, url: catalogUrl });
      else await copyCatalogUrl();
      setCatalogShareMsg(lang === "sw" ? "Link iko tayari kushare." : "Shop link ready to share.");
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") setCatalogShareMsg(lang === "sw" ? "Imeshindikana kushare link." : "Could not share the shop link.");
    }
  }

  function downloadCatalogQr() {
    const canvas = qrCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    const filename = (shopName.trim() || "dukapilot-shop").replace(/[^a-z0-9]+/gi, "-").replace(/(^-|-$)/g, "").toLowerCase();
    link.href = canvas.toDataURL("image/png");
    link.download = `${filename || "dukapilot-shop"}-qr.png`;
    link.click();
    setCatalogShareMsg(lang === "sw" ? "QR code imepakuliwa." : "QR code downloaded.");
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError("");
    setProfileMsg("");
    if (!displayName.trim()) {
      setProfileError(lang === "sw" ? "Jina linahitajika" : "Name is required");
      return;
    }
    setProfileSaving(true);
    try {
      await api.patch("/settings/profile", { name: displayName.trim() });
      setProfileMsg(t("settings.saved", lang));
      setSettings((prev) => prev ? { ...prev, name: displayName.trim() } : prev);
      setTimeout(() => setProfileMsg(""), 3000);
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : t("common.error", lang));
    } finally {
      setProfileSaving(false);
    }
  }

  async function savePin(e: React.FormEvent) {
    e.preventDefault();
    setPinError("");
    setPinMsg("");
    if (newPin !== confirmPin) {
      setPinError(t("settings.pinMismatch", lang));
      return;
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setPinError(t("auth.error.invalidPin", lang));
      return;
    }
    setPinSaving(true);
    try {
      await api.patch("/settings/pin", { currentPin, newPin });
      setPinMsg(t("settings.pinChanged", lang));
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setTimeout(() => setPinMsg(""), 3000);
    } catch (err: unknown) {
      setPinError(err instanceof Error ? err.message : t("common.error", lang));
    } finally {
      setPinSaving(false);
    }
  }

  async function changeLanguage(newLang: "sw" | "en") {
    if (languageSaving) return;
    const previousLanguage = lang;
    setLanguageSaving(true);
    setLanguageError(false);
    setAppLanguage(newLang);
    try {
      await api.patch("/settings/language", { language: newLang });
      invalidateCurrentSession();
      window.dispatchEvent(new CustomEvent("dukapilot:language-preference", { detail: newLang }));
    } catch {
      setAppLanguage(previousLanguage);
      invalidateCurrentSession();
      setLanguageError(true);
    } finally {
      setLanguageSaving(false);
    }
  }

  async function toggleBarcodeSetting(key: string) {
    if (!barcodeSettings) return;
    const next = { ...barcodeSettings, [key]: !barcodeSettings[key] };
    setBarcodeSettings(next);
    try { await api.patch("/barcodes/settings", { [key]: next[key] }); } catch { setBarcodeSettings(barcodeSettings); }
  }

  async function toggleMenuItem(href: string) {
    const next = hiddenMenuItems.includes(href) ? hiddenMenuItems.filter((item) => item !== href) : [...hiddenMenuItems, href];
    setMenuSaving(true);
    setMenuError("");
    try {
      const result = await api.patch<{ hiddenMenuItems: string[] }>("/settings/menu", { hiddenMenuItems: next }, lang);
      setHiddenMenuItems(result.hiddenMenuItems);
      setSettings((current) => current?.shop ? { ...current, shop: { ...current.shop, hiddenMenuItems: result.hiddenMenuItems } } : current);
      window.dispatchEvent(new CustomEvent("dukapilot:menu-preferences", { detail: result.hiddenMenuItems }));
    } catch (error) {
      setMenuError(error instanceof Error ? error.message : t("common.error", lang));
    } finally {
      setMenuSaving(false);
    }
  }

  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto pb-24 lg:pb-6 space-y-6">
        <h1 className="text-xl font-bold text-gray-900">{t("settings.title", lang)}</h1>

        {/* Profile */}
        <SectionCard title={t("settings.profileSection", lang)} icon={<User className="w-4 h-4" />}>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-gray-500 mb-0.5">{t("settings.phone", lang)}</p>
              <p className="font-medium text-gray-800">{settings?.phone}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-0.5">{t("settings.role", lang)}</p>
              <p className="font-medium text-gray-800 capitalize">
                {settings?.role === "MERCHANT" ? t("app.merchant", lang) : settings?.role === "SUPPLIER" ? t("app.supplier", lang) : settings?.role}
              </p>
            </div>
          </div>
          <form onSubmit={saveProfile} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.displayName", lang)}</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            {profileMsg && <SuccessBanner msg={profileMsg} />}
            {profileError && <p className="text-red-600 text-sm">{profileError}</p>}
            <button
              type="submit"
              disabled={profileSaving}
              className="bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
            >
              {profileSaving ? "..." : t("common.save", lang)}
            </button>
          </form>
        </SectionCard>

        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Sarafu ya manunuzi" : "Purchase currency"} icon={<Tags className="h-4 w-4" />}>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={settings.shop.allowUsdPurchaseCosts === true} disabled={purchaseCurrencySaving} onChange={async (event) => {
                const enabled = event.target.checked;
                setPurchaseCurrencySaving(true);
                setPurchaseCurrencyError("");
                try {
                  const result = await api.patch<{ allowUsdPurchaseCosts: boolean }>("/settings/purchase-currency", { enabled }, lang);
                  setSettings((current) => current?.shop ? { ...current, shop: { ...current.shop, allowUsdPurchaseCosts: result.allowUsdPurchaseCosts } } : current);
                } catch (error) {
                  setPurchaseCurrencyError(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kuhifadhi." : "Could not save the setting."));
                } finally { setPurchaseCurrencySaving(false); }
              }} />
              {lang === "sw" ? "Ruhusu gharama za manunuzi kwa USD" : "Allow USD purchase costs"}
            </label>
            {purchaseCurrencyError && <p role="alert" className="text-sm text-red-700">{purchaseCurrencyError}</p>}
          </SectionCard>
        )}
        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Saizi na rangi za bidhaa" : "Product variants"} icon={<Tags className="h-4 w-4" />}>
            <ProductVariantsToggle enabled={settings.shop.productVariantsEnabled === true} lang={lang} onSaved={(enabled) => {
              setSettings((current) => current?.shop ? { ...current, shop: { ...current.shop, productVariantsEnabled: enabled } } : current);
            }} />
          </SectionCard>
        )}
        {/* Shop Details — merchant only */}
        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Muonekano wa majina ya bidhaa" : "Product name display"} icon={<Tags className="h-4 w-4" />}>
            <label className="grid gap-2 text-sm font-semibold text-gray-800">
              {lang === "sw" ? "Herufi za majina" : "Letter case"}
              <select aria-label={lang === "sw" ? "Herufi za majina ya bidhaa" : "Product name letter case"} value={settings.shop.productNameCase || "ORIGINAL"} disabled={nameCaseSaving} onChange={(event) => updateProductNameCase(event.target.value as "ORIGINAL" | "UPPERCASE" | "LOWERCASE")} className="min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm">
                <option value="ORIGINAL">{lang === "sw" ? "Kama ilivyoandikwa" : "As entered (custom)"}</option>
                <option value="UPPERCASE">{lang === "sw" ? "HERUFI KUBWA" : "UPPERCASE"}</option>
                <option value="LOWERCASE">{lang === "sw" ? "herufi ndogo" : "lowercase"}</option>
              </select>
            </label>
            <p className="text-xs leading-5 text-gray-600">{lang === "sw" ? "Hubadilisha muonekano katika orodha kuu za bidhaa. Baadhi ya sehemu, katalogi, lebo na risiti bado hutumia jina lililohifadhiwa. Majina hayabadilishwi kwenye kumbukumbu." : "Changes the display in the main product lists. Some views, the public catalog, labels and receipts still use the saved name. Stored names are never changed."}</p>
            {nameCaseSaving && <p role="status" className="text-xs">{lang === "sw" ? "Inahifadhi..." : "Saving..."}</p>}
            {nameCaseMessage && <SuccessBanner msg={nameCaseMessage} />}
            {nameCaseError && <p role="alert" className="text-sm text-red-700">{nameCaseError}</p>}
          </SectionCard>
        )}

        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={t("settings.shopSection", lang)} icon={<Store className="w-4 h-4" />}>
            <form onSubmit={saveShop} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.shopName", lang)}</label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>
              <label id="catalog-sharing" className="scroll-mt-24 flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                <input
                  type="checkbox"
                  checked={catalogPublished}
                  onChange={(event) => setCatalogPublished(event.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-gray-300 text-brand-600"
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-800">
                    {lang === "sw" ? "Onyesha duka kwenye catalog ya umma" : "Publish shop in the public catalog"}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-gray-500">
                    {lang === "sw" ? "Zima hii wakati unasafisha bidhaa au bei kabla ya kushare link." : "Turn this off while cleaning products or prices before sharing your shop link."}
                  </span>
                </span>
              </label>
              {catalogPublished && catalogUrl && (
                <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-brand-700 shadow-sm">
                      <QrCode className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">{lang === "sw" ? "Link ya duka lako" : "Your shop link"}</p>
                      <p className="mt-0.5 text-xs leading-5 text-gray-600">
                        {lang === "sw" ? "Wateja wanaweza kuangalia bidhaa na kutuma agizo moja kwa moja." : "Customers can browse products and send an order directly to your shop."}
                      </p>
                    </div>
                  </div>
                  {catalogHasUnsavedChange && (
                    <p className="mt-3 rounded-md bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-800">
                      {lang === "sw" ? "Hifadhi mabadiliko ya duka ili link hii ianze kupokea maagizo." : "Save your shop changes before this link can receive orders."}
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      aria-label={lang === "sw" ? "Link ya catalog ya duka" : "Shop catalog link"}
                      value={catalogUrl}
                      readOnly
                      onFocus={(event) => event.currentTarget.select()}
                      className="min-w-0 flex-1 rounded-lg border border-brand-200 bg-white px-3 py-2 text-xs text-gray-700 outline-none"
                    />
                    <button type="button" onClick={copyCatalogUrl} title={lang === "sw" ? "Nakili link" : "Copy link"} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-200 bg-white text-brand-700 hover:bg-brand-100" aria-label={lang === "sw" ? "Nakili link" : "Copy link"}>
                      <Copy className="h-4 w-4" />
                    </button>
                    <a href={catalogUrl} target="_blank" rel="noopener noreferrer" title={lang === "sw" ? "Fungua duka" : "Open shop"} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-200 bg-white text-brand-700 hover:bg-brand-100" aria-label={lang === "sw" ? "Fungua duka" : "Open shop"}>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                  <button type="button" onClick={shareCatalogUrl} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800 hover:bg-green-100">
                    <Share2 className="h-4 w-4" />
                    {lang === "sw" ? "Shiriki link ya kuagiza" : "Share ordering link"}
                  </button>
                  <div className="mt-4 flex flex-col items-center gap-3 border-t border-brand-100 pt-4 sm:flex-row sm:items-center">
                    <div className="shrink-0 rounded-lg bg-white p-2 shadow-sm">
                      <QRCodeCanvas ref={qrCanvasRef} value={catalogUrl} size={148} level="M" includeMargin aria-label={lang === "sw" ? "QR code ya duka" : "Shop QR code"} />
                    </div>
                    <div className="min-w-0 text-center sm:text-left">
                      <p className="text-xs leading-5 text-gray-600">{lang === "sw" ? "Pakua picha ya QR kwa WhatsApp Status, print au kuweka kaunta ya duka." : "Download the QR image for WhatsApp Status, print, or your shop counter."}</p>
                      <button type="button" onClick={downloadCatalogQr} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700">
                        <Download className="h-3.5 w-3.5" />
                        {lang === "sw" ? "Pakua QR" : "Download QR"}
                      </button>
                    </div>
                  </div>
                  {catalogShareMsg && <p role="status" className="mt-3 flex items-center gap-1.5 text-xs text-green-700"><Check className="h-3.5 w-3.5" />{catalogShareMsg}</p>}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.location", lang)}</label>
                  <input
                    type="text"
                    value={shopLocation}
                    onChange={(e) => setShopLocation(e.target.value)}
                    placeholder="Dar es Salaam"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.district", lang)}</label>
                  <input
                    type="text"
                    value={shopDistrict}
                    onChange={(e) => setShopDistrict(e.target.value)}
                    placeholder="Kariakoo"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.category", lang)}</label>
                <div className="relative">
                  <select
                    value={shopCategory}
                    onChange={(e) => setShopCategory(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 appearance-none bg-white"
                  >
                    {SHOP_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {lang === "sw" ? c.sw : c.en}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                </div>
              </div>
              {shopMsg && <SuccessBanner msg={shopMsg} />}
              {shopError && <p className="text-red-600 text-sm">{shopError}</p>}
              <button
                type="submit"
                disabled={shopSaving}
                className="bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
              >
                {shopSaving ? "..." : t("common.save", lang)}
              </button>
            </form>
          </SectionCard>
        )}

        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Bei za mauzo" : "Sale prices"} icon={<Tags className="h-4 w-4" />}>
            <label className="flex min-h-12 cursor-pointer items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-semibold text-gray-900">{lang === "sw" ? "Ruhusu kubadili bei wakati wa kuuza" : "Allow price changes at checkout"}</span>
                <span className="mt-1 block text-xs leading-5 text-gray-600">{lang === "sw" ? "Kwa bei za rejareja au jumla zinazobadilika, mmiliki na wafanyakazi wenye ruhusa ya kuuza wanaweza kuweka bei halisi ya mauzo hayo. Bei ya bidhaa kwenye stock na katalogi haibadiliki." : "For changing retail or wholesale prices, the owner and staff allowed to sell can enter the actual price for that sale. The product's listed inventory and catalog prices stay unchanged."}</span>
              </span>
              <input type="checkbox" checked={variablePricesEnabled} disabled={pricingSaving} onChange={(event) => updateVariablePrices(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-brand-600" />
            </label>
            {pricingSaving && <p role="status" className="text-xs text-gray-600">{lang === "sw" ? "Inahifadhi..." : "Saving..."}</p>}
            {pricingMsg && <SuccessBanner msg={pricingMsg} />}
            {pricingError && <p role="alert" className="text-sm text-red-700">{pricingError}</p>}
          </SectionCard>
        )}

        {process.env.NEXT_PUBLIC_CASH_HOLDING_ENABLED === "true" && settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Fedha zilizopo" : "Cash on hand"} icon={<Store className="h-4 w-4" />}>
            <Link href="/cash-on-hand#tracking-settings" className="text-sm font-semibold text-brand-700 underline">{lang === "sw" ? "Chagua njia ya kufuatilia na hesabu fedha" : "Choose a tracking mode and count cash"}</Link>
          </SectionCard>
        )}

        {settings?.role === "MERCHANT" && settings.externalAi?.canManage && (
          <SectionCard title={lang === "sw" ? "AI ya mazungumzo" : "Conversational AI"} icon={<Sparkles className="h-4 w-4" />}>
            <label className="flex min-h-12 items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-semibold text-gray-900">{lang === "sw" ? "Ruhusu maswali yasiyojibiwa na msaidizi wa ndani kwenda Cloudflare AI" : "Allow unsupported questions to use Cloudflare AI"}</span>
                <span className="mt-1 block text-xs leading-5 text-gray-600">{lang === "sw" ? `Ukiwasha, maswali tu ambayo msaidizi wa ndani hawezi kujibu hutumwa Cloudflare AI; maswali yanayoungwa mkono hubaki ndani ya DukaPilot. Swali linalotumwa hukaguliwa na kuondolewa namba za simu/barua pepe zinazotambulika; usiandike majina au taarifa binafsi. Kwa maswali ya biashara, muhtasari mdogo wenye jumla, aina ya biashara na kipindi kutoka sehemu ulizoruhusiwa unaweza pia kutumwa. Rekodi ghafi au majina kutoka kwenye hifadhidata hayaongezwi. Mmiliki anaweza kuzima wakati wowote. Kikomo cha DukaPilot ni maswali ${settings.externalAi.dailyLimit} kwa biashara na 50 kwa akaunti ya uzalishaji kwa siku; kikomo na masharti ya malipo ya Cloudflare hutegemea mpango wa akaunti yako.` : `Only questions the local assistant cannot answer are sent to Cloudflare AI; supported factual questions stay in DukaPilot. Detectable phone numbers and email addresses are redacted from the question; do not enter names or personal details. Business questions may also include a small summary with totals, business type, and period from sections you are allowed to access. DukaPilot does not attach raw records or names. The owner can turn this off anytime. DukaPilot caps usage at ${settings.externalAi.dailyLimit} questions per shop and 50 across production per day; Cloudflare limits and billing depend on your account plan.`}</span>
                <a href="https://developers.cloudflare.com/workers-ai/platform/pricing/" target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-medium text-brand-700 underline">{lang === "sw" ? "Kikomo cha matumizi cha Cloudflare" : "Cloudflare usage and pricing"}</a>
              </span>
              <input type="checkbox" checked={settings.externalAi.enabled} disabled={(!settings.externalAi.available && !settings.externalAi.enabled) || externalAiSaving} onChange={(event) => updateExternalAi(event.target.checked)} aria-label={lang === "sw" ? "Washa Cloudflare AI" : "Enable Cloudflare AI"} className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-brand-600 disabled:opacity-50" />
            </label>
            {!settings.externalAi.available && <p className="text-xs leading-5 text-amber-800">{lang === "sw" ? "AI ya nje haipatikani. Msaidizi wa ndani ataendelea kufanya kazi." : "External AI is unavailable. The local assistant will continue to work."}</p>}
            {externalAiSaving && <p role="status" className="text-xs text-gray-600">{lang === "sw" ? "Inahifadhi..." : "Saving..."}</p>}
            {externalAiMsg && <SuccessBanner msg={externalAiMsg} />}
            {externalAiError && <p role="alert" className="text-sm text-red-700">{externalAiError}</p>}
          </SectionCard>
        )}

        {settings?.role === "MERCHANT" && !settings.isStaff && settings.shop && (
          <SectionCard title={lang === "sw" ? "Vipengele vya menyu" : "Menu modules"} icon={<Store className="w-4 h-4" />}>
            <p className="text-sm leading-5 text-gray-600">{lang === "sw" ? "Ficha maeneo ambayo biashara yako haitumii. Hii hubadilisha menyu tu; ruhusa na data havibadilishwi." : "Hide areas your business does not use. This changes the menu only; it does not change permissions or delete data."}</p>
            {OPTIONAL_MENU_ITEMS.map(([href, sw, en]) => <label key={href} className="flex min-h-11 items-center justify-between gap-3 border-b border-gray-100 py-2 last:border-0">
              <span className="text-sm text-gray-700">{lang === "sw" ? sw : en}</span>
              <input type="checkbox" checked={!hiddenMenuItems.includes(href)} disabled={menuSaving} onChange={() => toggleMenuItem(href)} aria-label={`${lang === "sw" ? sw : en} ${lang === "sw" ? "ionekane kwenye menyu" : "visible in menu"}`} className="h-5 w-5 rounded border-gray-300 text-brand-600" />
            </label>)}
            {menuError && <p role="alert" className="text-sm text-red-700">{menuError}</p>}
          </SectionCard>
        )}

        {settings?.role === "MERCHANT" && (
          <SectionCard title={lang === "sw" ? "Notifications" : "Notifications"} icon={<Bell className="w-4 h-4" />}>
            <NotificationSettings owner={!settings.isStaff} />
          </SectionCard>
        )}

        {barcodeSettings && settings?.role === "MERCHANT" && (
          <SectionCard title={lang === "sw" ? "Mipangilio ya Barcode" : "Barcode settings"} icon={<ScanLine className="w-4 h-4" />}>
            {[
              ["barcodeScanningEnabled", lang === "sw" ? "Ruhusu kuscan barcode" : "Enable barcode scanning"],
              ["bluetoothScannerEnabled", lang === "sw" ? "Ruhusu scanner ya Bluetooth/USB" : "Enable Bluetooth/USB scanners"],
              ["barcodeGenerationEnabled", lang === "sw" ? "Ruhusu kutengeneza barcode" : "Enable barcode generation"],
              ["barcodeAutoFocus", lang === "sw" ? "Lenga scanner moja kwa moja" : "Auto-focus scanner"],
              ["barcodeSuccessSound", lang === "sw" ? "Sauti baada ya scan" : "Play success sound"],
              ["barcodeVibrate", lang === "sw" ? "Tetemesha simu baada ya scan" : "Vibrate after scan"],
              ["barcodeAutoAddToCart", lang === "sw" ? "Ongeza cart moja kwa moja" : "Automatically add scanned products to cart"],
            ].map(([key, label]) => <label key={key} className="flex items-center justify-between gap-3 border-b border-gray-100 py-2 last:border-0"><span className="text-sm text-gray-700">{label}</span><input type="checkbox" checked={Boolean(barcodeSettings[key])} onChange={() => toggleBarcodeSetting(key)} className="h-5 w-5 rounded border-gray-300 text-brand-600" /></label>)}
          </SectionCard>
        )}

        {/* Language */}
        <SectionCard title={t("settings.languageSection", lang)} icon={<Globe className="w-4 h-4" />}>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => changeLanguage("sw")}
              disabled={languageSaving}
              aria-pressed={lang === "sw"}
              className={`py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                lang === "sw" ? "bg-brand-600 text-white border-brand-600" : "bg-white text-gray-600 border-gray-300 hover:border-brand-400"
              }`}
            >
              Kiswahili
            </button>
            <button
              type="button"
              onClick={() => changeLanguage("en")}
              disabled={languageSaving}
              aria-pressed={lang === "en"}
              className={`py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                lang === "en" ? "bg-brand-600 text-white border-brand-600" : "bg-white text-gray-600 border-gray-300 hover:border-brand-400"
              }`}
            >
              English
            </button>
          </div>
          {languageError && <p role="alert" className="text-sm text-red-700">{lang === "sw" ? "Hatukuweza kuthibitisha lugha. Fungua upya au jaribu tena." : "Could not confirm the language change. Refresh or try again."}</p>}
        </SectionCard>

        {/* Change PIN */}
        <SectionCard title={t("settings.pinSection", lang)} icon={<Lock className="w-4 h-4" />}>
          <form onSubmit={savePin} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.currentPin", lang)}</label>
              <input
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                placeholder="••••"
                maxLength={8}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.newPin", lang)}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="••••"
                  maxLength={8}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t("settings.confirmNewPin", lang)}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="••••"
                  maxLength={8}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>
            </div>
            {pinMsg && <SuccessBanner msg={pinMsg} />}
            {pinError && <p className="text-red-600 text-sm">{pinError}</p>}
            <button
              type="submit"
              disabled={pinSaving}
              className="bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
            >
              {pinSaving ? "..." : t("settings.pinSection", lang)}
            </button>
          </form>
        </SectionCard>
      </div>
    </AppShell>
  );
}
