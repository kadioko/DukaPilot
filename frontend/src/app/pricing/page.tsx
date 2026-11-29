"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Star, Zap, Shield, Phone } from "lucide-react";
import ProductProofSection from "@/components/marketing/ProductProofSection";
import PublicHeader from "@/components/marketing/PublicHeader";
import WhatsAppCTA from "@/components/marketing/WhatsAppCTA";
import { TextReveal } from "@/components/ui/cascade-text";
import { t, useLang, setLanguage as setAppLanguage, type Lang } from "@/lib/i18n";

type LocalizedText = Record<Lang, string>;

interface Plan {
  id: "FREE_TRIAL" | "BASIC" | "PRO";
  name: LocalizedText;
  price: number;
  period: LocalizedText;
  color: string;
  badge?: LocalizedText;
  features: LocalizedText[];
  bestFor: LocalizedText;
  cta: LocalizedText;
  highlight: boolean;
}

const plans: Plan[] = [
  {
    id: "FREE_TRIAL",
    name: { sw: "Jaribio Bure", en: "Free Trial" },
    price: 0,
    period: { sw: "siku 14", en: "14 days" },
    color: "border-gray-200",
    features: [
      { sw: "Vipengele vyote vya Pro kwa siku 14, pamoja na maeneo 4 kwa jumla (biashara kuu ikiwemo)", en: "All Pro features for 14 days, including up to 4 locations total (main business included)" },
      { sw: "Hifadhi ya bidhaa kamili", en: "Full inventory management" },
      { sw: "Mauzo dukani na mtandaoni", en: "POS and online sales" },
      { sw: "Nukuu za bei za huduma, kazi na miradi", en: "Quotations for services, work, and projects" },
      { sw: "Ripoti za msingi", en: "Basic reports" },
      { sw: "Maagizo ya wasambazaji", en: "Supplier orders" },
      { sw: "Kiswahili na English", en: "Swahili and English" },
    ],
    bestFor: { sw: "Duka linalotaka kujaribu mfumo kabla ya kulipia.", en: "A shop that wants to try the system before paying." },
    cta: { sw: "Anza Bure", en: "Start Free" },
    highlight: false,
  },
  {
    id: "BASIC",
    name: { sw: "Msingi", en: "Basic" },
    price: 15000,
    period: { sw: "kwa mwezi", en: "per month" },
    color: "border-brand-300",
    badge: { sw: "Maarufu", en: "Popular" },
    features: [
      { sw: "Kila kitu katika Jaribio", en: "Everything in Trial" },
      { sw: "Bidhaa zisizo na kikomo", en: "Unlimited products" },
      { sw: "Dashibodi ya faida, mauzo na malipo", en: "Profit, sales, and payment dashboard" },
      { sw: "Pakua mauzo na bidhaa (CSV)", en: "Sales and inventory export (CSV)" },
      { sw: "Akaunti 1 ya mfanyakazi", en: "1 staff account" },
      { sw: "Msaada wa WhatsApp", en: "WhatsApp support" },
    ],
    bestFor: { sw: "Duka au biashara ya huduma inayofuatilia bidhaa, mauzo, madeni, matumizi na nukuu za bei.", en: "A shop or service business tracking products, sales, debts, expenses, and quotations." },
    cta: { sw: "Chagua Msingi", en: "Choose Basic" },
    highlight: true,
  },
  {
    id: "PRO",
    name: { sw: "Pro", en: "Pro" },
    price: 35000,
    period: { sw: "kwa mwezi", en: "per month" },
    color: "border-purple-300",
    badge: { sw: "Bora Zaidi", en: "Best Value" },
    features: [
      { sw: "Kila kitu katika Msingi", en: "Everything in Basic" },
      { sw: "Maeneo 4 pamoja na duka kuu; TZS 10,000 kwa eneo la ziada kwa mwezi", en: "4 locations including the main shop; TZS 10,000 per extra location/month" },
      { sw: "Akaunti za wafanyakazi zisizo na kikomo na ruhusa", en: "Unlimited staff accounts and permissions" },
      { sw: "Ufuatiliaji wa wafanyakazi na historia ya hatua za AI", en: "Staff oversight and AI action history" },
      { sw: "Vipaumbele vya kila siku kutoka kwa AI", en: "AI priority workflows for daily actions" },
      { sw: "Msaada wa kipaumbele WhatsApp", en: "Priority WhatsApp support" },
    ],
    bestFor: { sw: "Biashara inayokua yenye wafanyakazi, miradi/nukuu za bei, ripoti na msaidizi wa AI kwa maamuzi ya kila siku.", en: "A growing business with staff, projects/quotations, reports, and an AI assistant for daily decisions." },
    cta: { sw: "Chagua Pro", en: "Choose Pro" },
    highlight: false,
  },
];
const paidPlans = [plans[1], plans[2]];
const displayPlans = [...paidPlans, plans[0]];

const competitors = [
  {
    name: "DukaPilot",
    price: { sw: "TZS 15,000/mwezi", en: "TZS 15,000/month" },
    highlight: true,
    source: "/pricing",
  },
  {
    name: "QuickBooks POS",
    price: { sw: "Ilisitishwa 3 Okt 2023", en: "Discontinued 3 Oct 2023" },
    highlight: false,
    source: "https://quickbooks.intuit.com/learn-support/en-us/help-article/accounting-bookkeeping/activate-merchant-services-quickbooks-point-sale/L5v8QFwdY_US_en_US",
  },
  {
    name: "TallyPrime International",
    price: { sw: "USD 630 mara moja", en: "USD 630 one-time" },
    highlight: false,
    source: "https://tallysolutions.com/global/buy-tally/",
  },
  {
    name: "iKhokha",
    price: { sw: "Hakuna ada ya mwezi; vifaa/miamala (Afrika Kusini)", en: "No monthly fee; hardware/transaction fees (South Africa)" },
    highlight: false,
    source: "https://www.ikhokha.com/pricing",
  },
];

const faqs = [
  {
    q: { sw: "Je, ninahitaji kadi ya benki kuanza?", en: "Do I need a bank card to start?" },
    a: { sw: "Hapana. Jaribu siku 14 bila malipo yoyote.", en: "No. Try free for 14 days with no payment required." },
  },
  {
    q: { sw: "Malipo yanafanywa vipi?", en: "How do I pay?" },
    a: { sw: "Tumia M-Pesa 52806296, Mix by Yas 18214626, AzamPesa 293726045, au Selcom 7006 3589. Jina ni Necuva Group Limited isipokuwa Mix by Yas ni Necuva. Au tuma pesa 0743910580, kisha weka reference au tuma WhatsApp.", en: "Use M-Pesa 52806296, Mix by Yas 18214626, AzamPesa 293726045, or Selcom 7006 3589. Recipient name is Necuva Group Limited except Mix by Yas, which is Necuva. Or send money to 0743910580, then submit the reference or WhatsApp proof." },
  },
  {
    q: { sw: "Ninaweza kubadilisha mpango?", en: "Can I upgrade or downgrade?" },
    a: { sw: "Ndiyo. Wasiliana na support kubadilisha mpango unaoendelea; tutaweka muda uliolipiwa sawa kabla ya mabadiliko.", en: "Yes. Contact support to change an active plan; we will reconcile the prepaid period before switching it." },
  },
  {
    q: { sw: "Data yangu iko salama?", en: "Is my data safe?" },
    a: { sw: "Ndiyo. Data inahifadhiwa kwenye seva salama na ina backup.", en: "Yes. Your data is stored securely and backed up." },
  },
];

const copy = {
  home: { sw: "Nyumbani", en: "Home" },
  signIn: { sw: "Ingia", en: "Sign in" },
  freeBadge: { sw: "Jaribio la siku 14 BURE - hakuna kadi ya benki", en: "14-day FREE trial - no bank card needed" },
  title: { sw: "Bei Rahisi kwa Biashara ya Tanzania", en: "Simple Pricing for Tanzanian Businesses" },
  subtitle: { sw: "Hakuna gharama zilizofichwa. Chagua mpango unaolingana na duka lako.", en: "No hidden fees. Choose the plan that fits your shop." },
  free: { sw: "BURE", en: "FREE" },
  for: { sw: "kwa", en: "for" },
  comparison: { sw: "DukaPilot dhidi ya washindani", en: "DukaPilot compared to competitors" },
  app: { sw: "Programu", en: "App" },
  price: { sw: "Bei", en: "Price" },
  swahili: { sw: "Kiswahili", en: "Swahili" },
  tanzania: { sw: "Tanzania", en: "Tanzania" },
  us: { sw: "Sisi", en: "Us" },
  no: { sw: "Hapana", en: "No" },
  ctaTitle: { sw: "Anza Leo - Bure kwa Siku 14", en: "Start Today - Free for 14 Days" },
  ctaSubtitle: { sw: "Fungua akaunti bila kadi ya benki.", en: "Create an account with no bank card needed." },
  register: { sw: "Jisajili Bure", en: "Register Free" },
  contactSales: { sw: "Ongea WhatsApp", en: "Talk on WhatsApp" },
  bestFor: { sw: "Inafaa kwa", en: "Best for" },
  includes: { sw: "Inajumuisha", en: "Includes" },
};

function getPricingInitialLang(): Lang | null {
  if (typeof window === "undefined") {
    return null;
  }

  const requestedLang = new URLSearchParams(window.location.search).get("lang");
  return requestedLang === "sw" || requestedLang === "en" ? requestedLang : null;
}

export default function PricingPage() {
  const globalLang = useLang();
  const [selectedLang, setSelectedLang] = useState<Lang | null>(() => {
    return null;
  });
  const [hydrated, setHydrated] = useState(false);
  // Keep the server and the first browser render identical. Safari can retain
  // a saved language while the server always starts in Kiswahili; applying the
  // preference after hydration avoids a mismatched public page tree.
  const lang: Lang = hydrated ? selectedLang || globalLang : "sw";
  const formatTZS = (amount: number) => `TZS ${amount.toLocaleString("en-TZ")}`;

  useEffect(() => {
    const requestedLang = getPricingInitialLang();
    if (requestedLang) {
      setSelectedLang(requestedLang);
      setAppLanguage(requestedLang);
    }
    setHydrated(true);
  }, []);

  function updateLanguage(nextLang: Lang) {
    setSelectedLang(nextLang);
    setAppLanguage(nextLang);
    const url = new URL(window.location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", nextLang);
      window.history.replaceState(window.history.state, "", url);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-white">
      <PublicHeader lang={lang} onLanguageChange={updateLanguage} />

      <div className="max-w-5xl mx-auto px-4 pb-16">
        <div className="text-center py-12">
          <div className="inline-flex items-center gap-2 bg-green-100 text-green-800 text-xs font-semibold px-3 py-1 rounded-full mb-4">
            <Zap className="w-3 h-3" />
            {copy.freeBadge[lang]}
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            <TextReveal text={lang === "sw" ? "Bei Rahisi" : "Simple Pricing"} fontSize="inherit" hoverColor="#15803d" />
            <span className="block sm:inline">
              {lang === "sw" ? " kwa Biashara ya Tanzania" : " for Tanzanian Businesses"}
            </span>
          </h1>
          <p className="text-gray-500 text-sm">{copy.subtitle[lang]}</p>
        </div>

        <section aria-labelledby="plan-compare-title" className="mb-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
          <h2 id="plan-compare-title" className="border-b border-gray-200 px-4 py-3 text-sm font-bold text-gray-950">
            {lang === "sw" ? "Linganisha mipango" : "Compare plans"}
          </h2>
          <div className="grid grid-cols-2 divide-x divide-gray-200">
            {paidPlans.map((plan) => (
              <div key={plan.id} className={`min-w-0 p-3 sm:p-4 ${plan.id === "PRO" ? "bg-brand-50/50" : ""}`}>
                <p className="text-sm font-bold text-gray-950">{plan.name[lang]}</p>
                <p className="mt-1 text-sm font-bold text-brand-800">{formatTZS(plan.price)}<span className="font-normal text-gray-500">/{lang === "sw" ? "mwezi" : "mo"}</span></p>
                <p className="mt-2 min-h-10 text-xs leading-5 text-gray-600">
                  {plan.id === "BASIC"
                    ? lang === "sw" ? "Duka moja, mfanyakazi 1 na ripoti." : "One shop, 1 staff account, and reports."
                    : lang === "sw" ? "AI, staff bila kikomo na maeneo 4 pamoja na duka kuu." : "AI, unlimited staff, and 4 locations including the main shop."}
                </p>
                <a href={`#plan-${plan.id.toLowerCase()}`} className="mt-2 inline-flex min-h-9 items-center text-xs font-bold text-brand-800 underline decoration-brand-300 underline-offset-2 hover:text-brand-950">
                  {lang === "sw" ? "Angalia maelezo" : "See details"}
                </a>
              </div>
            ))}
          </div>
        </section>
        <p className="-mt-3 mb-5 text-center text-xs text-gray-500">
          {lang === "sw" ? "Unaanza na jaribio la siku 14 bila malipo wala kadi ya benki." : "Every new shop starts with a free 14-day trial. No bank card required."}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-12">
          {displayPlans.map((plan) => (
            <div
              key={plan.id}
              id={`plan-${plan.id.toLowerCase()}`}
              className={`bg-white rounded-2xl border-2 ${plan.color} p-6 relative ${
                plan.highlight ? "shadow-lg shadow-brand-100" : ""
              }`}
            >
              {plan.badge && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="bg-brand-600 text-white text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1">
                    <Star className="w-3 h-3" />
                    {plan.badge[lang]}
                  </span>
                </div>
              )}

              <div className="mb-4">
                <h2 className="text-lg font-bold text-gray-900">{plan.name[lang]}</h2>
                <p className="mt-1 text-xs leading-5 text-gray-500">
                  <span className="font-semibold text-gray-700">{copy.bestFor[lang]}:</span> {plan.bestFor[lang]}
                </p>
              </div>

              <div className="mb-6">
                {plan.price === 0 ? (
                  <div>
                    <span className="text-3xl font-bold text-gray-900">{copy.free[lang]}</span>
                    <p className="text-xs text-gray-500 mt-1">
                      {copy.for[lang]} {plan.period[lang]}
                    </p>
                  </div>
                ) : (
                  <div>
                    <span className="text-3xl font-bold text-gray-900">{formatTZS(plan.price)}</span>
                    <p className="text-xs text-gray-500 mt-1">{plan.period[lang]}</p>
                  </div>
                )}
              </div>

              <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-gray-400">{copy.includes[lang]}</p>
              <ul className="space-y-2.5 mb-6">
                {plan.features.map((feature) => (
                  <li key={feature.en} className="flex items-start gap-2 text-sm text-gray-700">
                    <Check className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                    <span>{feature[lang]}</span>
                  </li>
                ))}
              </ul>

              <Link
                href="/register"
                className={`block w-full rounded-xl py-2.5 text-center text-sm font-semibold transition-colors ${
                  plan.id === "BASIC"
                    ? "bg-brand-600 text-white hover:bg-brand-700"
                    : plan.id === "PRO"
                      ? "bg-gray-900 text-white hover:bg-gray-800"
                      : "border border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100"
                }`}
              >
                {plan.cta[lang]}
              </Link>
              <a
                href={`https://wa.me/255743910580?text=${encodeURIComponent(`Nataka kujua kuhusu mpango wa ${plan.name.sw} wa DukaPilot`)}`}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:border-green-300 hover:text-green-700"
              >
                <Phone className="h-4 w-4" />
                {copy.contactSales[lang]}
              </a>
            </div>
          ))}
        </div>

        <div className="mb-12">
          <ProductProofSection lang={lang} />
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-6 mb-10">
          <h2 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Shield className="w-4 h-4 text-brand-600" />
            {copy.comparison[lang]}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-2 pr-4 text-gray-600 font-medium">{copy.app[lang]}</th>
                  <th className="text-left py-2 text-gray-600 font-medium">{copy.price[lang]}</th>
                  <th className="text-left py-2 text-gray-600 font-medium">{copy.swahili[lang]}</th>
                  <th className="text-left py-2 text-gray-600 font-medium">{copy.tanzania[lang]}</th>
                </tr>
              </thead>
              <tbody>
                {competitors.map((competitor) => (
                  <tr key={competitor.name} className={`border-b border-gray-50 ${competitor.highlight ? "bg-brand-50" : ""}`}>
                    <td className="py-2 pr-4 font-medium text-gray-900">
                      <a href={competitor.source} target={competitor.source.startsWith("http") ? "_blank" : undefined} rel={competitor.source.startsWith("http") ? "noreferrer" : undefined} className="underline decoration-gray-300 underline-offset-2 hover:text-brand-700">{competitor.name}</a>
                      {competitor.highlight && (
                        <span className="ml-2 text-xs bg-brand-600 text-white px-1.5 py-0.5 rounded">{copy.us[lang]}</span>
                      )}
                    </td>
                    <td className={`py-2 ${competitor.highlight ? "text-brand-700 font-bold" : "text-gray-600"}`}>
                      {competitor.price[lang]}
                    </td>
                    <td className="py-2">
                      {competitor.highlight ? <Check className="w-4 h-4 text-green-500" /> : <span className="text-red-400 text-xs">{copy.no[lang]}</span>}
                    </td>
                    <td className="py-2">
                      {competitor.highlight ? <Check className="w-4 h-4 text-green-500" /> : <span className="text-red-400 text-xs">{copy.no[lang]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-5 text-gray-500">{lang === "sw" ? "Vyanzo rasmi vimekaguliwa 5 Agosti 2026. Bei za fedha za kigeni, VAT, vifaa na ada za miamala hazijabadilishwa kuwa TZS; thibitisha na muuzaji kabla ya kununua." : "Official sources checked 5 August 2026. Foreign-currency prices, VAT, hardware, and transaction fees are not converted to TZS; confirm with the vendor before purchase."}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 mb-10">
          <section className="bg-white rounded-2xl border border-green-200 p-6">
            <h2 className="text-base font-bold text-gray-900 mb-2">{lang === "sw" ? "Jinsi ya kulipa" : "How payment works"}</h2>
            <p className="text-sm leading-6 text-gray-600">
              {lang === "sw"
                ? "Chagua plan, lipa kwa Lipa Number rasmi, kisha weka reference kwenye Billing au tuma screenshot WhatsApp. Admin atahakiki na kuactivate mpango wako."
                : "Choose a plan, pay through an official Lipa Number, then submit the reference in Billing or send a WhatsApp screenshot. Admin verifies and activates your plan."}
            </p>
            <div className="mt-4 grid gap-2 text-sm">
              <div className="rounded-xl border border-green-100 bg-green-50 p-3">
                <p className="font-bold text-gray-950">1. M-Pesa Lipa Number: 52806296</p>
                <p className="text-gray-600">{lang === "sw" ? "Jina" : "Name"}: Necuva Group Limited</p>
              </div>
              <div className="rounded-xl border border-green-100 bg-green-50 p-3">
                <p className="font-bold text-gray-950">2. Mix by Yas Lipa Number: 18214626</p>
                <p className="text-gray-600">{lang === "sw" ? "Jina" : "Name"}: Necuva</p>
              </div>
              <div className="rounded-lg border border-green-100 bg-green-50 p-3">
                <p className="font-bold text-gray-950">3. AzamPesa Lipa Number: 293726045</p>
                <p className="font-bold text-gray-950">4. Selcom Lipa Number: 7006 3589</p>
                <p className="text-gray-600">{lang === "sw" ? "Jina" : "Name"}: Necuva Group Limited</p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                <p className="font-bold text-gray-950">5. {lang === "sw" ? "Tuma pesa" : "Send money"}: 0743910580</p>
                <p className="text-gray-600">{lang === "sw" ? "Weka reference au tuma ujumbe WhatsApp 0743910580." : "Submit the reference or send a WhatsApp message to 0743910580."}</p>
              </div>
            </div>
            <Link href="/billing" className="mt-4 inline-flex rounded-xl bg-green-600 px-5 py-3 text-sm font-bold text-white hover:bg-green-700">
              {lang === "sw" ? "Weka namba ya kumbukumbu ya malipo" : "Submit payment reference"}
            </Link>
          </section>
          <section className="bg-white rounded-2xl border border-brand-200 p-6">
            <h2 className="text-base font-bold text-gray-900 mb-2">{lang === "sw" ? "Kwa nini DukaPilot" : "Why DukaPilot"}</h2>
            <p className="text-sm leading-6 text-gray-600">
              {lang === "sw"
                ? "DukaPilot si POS tu. Ni AI assistant inayokuambia cha kufanya: agiza bidhaa, fuatilia deni, punguza gharama, na promote bidhaa yenye margin."
                : "DukaPilot is not just POS. It is an AI assistant that tells you what to do: restock, collect debt, reduce costs, and promote high-margin products."}
            </p>
            <Link href="/assistant" className="mt-4 inline-flex rounded-xl border border-brand-200 px-5 py-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
              {lang === "sw" ? "Ona Msaidizi wa AI" : "See AI Assistant"}
            </Link>
          </section>
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-10">
          {faqs.map((faq) => (
            <div key={faq.q.en} className="bg-gray-50 rounded-xl p-4">
              <p className="font-semibold text-gray-900 text-sm mb-2">{faq.q[lang]}</p>
              <p className="text-sm text-gray-700">{faq.a[lang]}</p>
            </div>
          ))}
        </div>

        <div className="bg-brand-600 rounded-2xl p-8 text-center text-white">
          <h2 className="text-xl font-bold mb-2">
            <TextReveal text={copy.ctaTitle[lang]} fontSize="inherit" hoverColor="#dcfce7" />
          </h2>
          <p className="text-brand-200 text-sm mb-6">{copy.ctaSubtitle[lang]}</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/register"
              className="bg-white text-brand-700 font-bold px-6 py-3 rounded-xl hover:bg-brand-50 transition-colors"
            >
              {copy.register[lang]}
            </Link>
            <WhatsAppCTA
              intent="pricing"
              lang={lang}
              label="WhatsApp: +255 743 910 580"
              className="bg-green-500 hover:bg-green-600"
            />
          </div>
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-4 text-sm text-gray-500">
          <Link href="/about" className="hover:text-brand-700">{lang === "sw" ? "Kuhusu" : "About"}</Link>
          <Link href="/contact" className="hover:text-brand-700">{lang === "sw" ? "Mawasiliano" : "Contact"}</Link>
          <Link href="/help" className="hover:text-brand-700">{lang === "sw" ? "Msaada" : "Help"}</Link>
          <Link prefetch={false} href="/demo" className="hover:text-brand-700">{lang === "sw" ? "Onyesho" : "Demo"}</Link>
          <Link href="/terms" className="hover:text-brand-700">{lang === "sw" ? "Masharti" : "Terms"}</Link>
          <Link href="/privacy" className="hover:text-brand-700">{lang === "sw" ? "Faragha" : "Privacy"}</Link>
        </div>
      </div>
    </div>
  );
}
