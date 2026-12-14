"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, Languages, MessageCircle, PackagePlus, Settings, Share2, ShoppingCart, Users } from "lucide-react";
import AppShell from "@/components/layout/AppShell";
import { getCurrentSession } from "@/lib/api";
import { useLang } from "@/lib/i18n";

const defaultSteps = [
  {
    icon: Settings,
    href: "/settings",
    sw: "Kamilisha taarifa za duka/biashara",
    en: "Complete business setup",
    swBody: "Weka jina la duka/biashara, eneo, aina ya biashara, lugha na mawasiliano.",
    enBody: "Set your shop or business name, location, business type, language, and contact details.",
  },
  {
    icon: PackagePlus,
    href: "/inventory",
    sw: "Ongeza bidhaa za kwanza",
    en: "Add first products",
    swBody: "Weka bei ya kununua, bei ya kuuza, stock na kiwango cha chini.",
    enBody: "Add buying price, selling price, stock level, and low-stock threshold.",
  },
  {
    icon: Users,
    href: "/staff",
    sw: "Ongeza mfanyakazi wa kwanza",
    en: "Add first staff member",
    swBody: "Weka cashier au manager na PIN yake ili majukumu yasichanganyike.",
    enBody: "Add a cashier or manager with a PIN so responsibilities stay clear.",
  },
  {
    icon: ShoppingCart,
    href: "/sales",
    sw: "Rekodi mauzo ya kwanza",
    en: "Record first sale",
    swBody: "Rekodi mauzo halisi na njia ya malipo ya mteja. Tumia akaunti ya demo kufanya mazoezi.",
    enBody: "Record a real sale and how the customer paid. Use a demo account for practice.",
  },
  {
    icon: Share2,
    href: "/catalog",
    sw: "Share catalog link",
    en: "Share catalog link",
    swBody: "Tumia catalog kupokea order kutoka kwa wateja bila kuandika kila bidhaa WhatsApp.",
    enBody: "Use the catalog to receive customer orders without typing every product on WhatsApp.",
  },
  {
    icon: Languages,
    href: "/pricing",
    sw: "Chagua mpango na lugha",
    en: "Set pricing and language",
    swBody: "Hakiki mpango unaofaa, kisha tumia Kiswahili au English kwenye app.",
    enBody: "Review the right plan, then run the app in Swahili or English.",
  },
];

function stepsFor(category: string) {
  const [settings, inventory, staff, sale, catalog, pricing] = defaultSteps;
  const start = { ...inventory, href: "/inventory?action=add" };
  if (category === "beauty") {
    Object.assign(start, { href: "/inventory/services", en: "Add a service", sw: "Ongeza huduma",
      enBody: "Set the name and price for a service such as a haircut. Add cosmetics separately under Inventory.",
      swBody: "Weka jina na bei ya huduma kama kukata nywele. Ongeza vipodozi kama bidhaa tofauti." });
  } else if (category === "livestock" || category === "farm") {
    Object.assign(start, { href: category === "farm" ? "/crops" : "/farm",
      en: category === "farm" ? "Start a crop cycle" : "Set up a livestock group",
      sw: category === "farm" ? "Anza mzunguko wa mazao" : "Weka kundi la mifugo",
      enBody: "Choose your production activity and record its inputs before selling the output.",
      swBody: "Chagua shughuli yako na uweke pembejeo kabla ya kuuza mazao." });
  } else if (category === "restaurant" || category === "bar") {
    Object.assign(start, { en: "Add your first menu item", sw: "Ongeza chakula au kinywaji",
      enBody: "Set a selling price and unit per portion. Record ingredients separately for food preparation.",
      swBody: "Weka bei na kipimo cha kila sahani au kinywaji. Rekodi viungo vya mapishi kando." });
  } else if (category === "pharmacy") {
    Object.assign(start, { en: "Add a product with an expiry date", sw: "Ongeza bidhaa na tarehe ya kuisha",
      enBody: "Check the expiry date on the package, then enter quantity, buying price and selling price.",
      swBody: "Kagua tarehe ya mwisho wa matumizi kwenye kifurushi. Weka idadi, bei ya kununua na bei ya kuuza." });
  } else if (category === "hardware") {
    Object.assign(start, { en: "Set units and selling prices", sw: "Weka vipimo na bei za kuuza",
      enBody: "Choose the unit you sell, such as a bag or piece. Add a wholesale price if needed.",
      swBody: "Chagua kipimo cha mauzo kama mfuko au kipande. Ongeza bei ya jumla ikihitajika." });
  }
  return [start, sale, settings, staff, catalog, pricing];
}

export default function OnboardingPage() {
  const lang = useLang();
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [referralCode, setReferralCode] = useState("");
  const [scope, setScope] = useState("");
  const [category, setCategory] = useState("");
  const steps = stepsFor(category);

  useEffect(() => {
    getCurrentSession<{ user: { id: string; staff?: { id: string }; shop?: { id: string; category?: string; referralCode?: string } | null } }>()
      .then(({ user }) => {
        setReferralCode(user.shop?.referralCode || "");
        setCategory(user.shop?.category || "");
        if (!user.shop?.id || !user.id) return;
        const key = "dukapilot_onboarding_done:" + user.shop.id + ":" + (user.staff?.id || user.id);
        setScope(key);
        try { setDone(JSON.parse(localStorage.getItem(key) || "{}") || {}); }
        catch { setDone({}); }
      })
      .catch(() => {});
  }, []);

  function toggleDone(href: string) {
    setDone((current) => {
      const next = { ...current, [href]: !current[href] };
      try { if (scope) localStorage.setItem(scope, JSON.stringify(next)); }
      catch { /* Keep checklist usable when device storage is unavailable. */ }
      return next;
    });
  }

  const completeCount = steps.filter((step) => done[step.href]).length;
  const referralUrl = referralCode ? `https://www.dukapilot.com/register?ref=${encodeURIComponent(referralCode)}` : "";
  const referralText = encodeURIComponent(
    lang === "sw"
      ? `Nimeanza kutumia DukaPilot kufuatilia stock, mauzo na madeni ya biashara. Kama una duka au biashara, jiunge kupitia link yangu: ${referralUrl}. Ukirekodi mauzo 10, nitapata wiki 1 bure.`
      : `I started using DukaPilot to track business stock, sales, and customer debts. If you run a shop or business, join through my link: ${referralUrl}. After 10 completed sales, I receive one free week.`
  );

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="rounded-2xl bg-brand-700 p-6 text-white">
          <p className="text-sm font-semibold text-brand-100">DukaPilot</p>
          <h1 className="mt-2 text-2xl font-bold">
            {lang === "sw" ? `Anzisha duka/biashara yako kwa hatua ${steps.length}` : `Set up your business in ${steps.length} steps`}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-brand-100">
            {lang === "sw"
              ? "Ukimaliza hatua hizi, DukaPilot itaweza kukuonyesha mauzo, stock, madeni, matumizi na mapendekezo ya AI."
              : "Once these steps are done, DukaPilot can show sales, stock, debts, expenses, and AI recommendations."}
          </p>
          <div className="mt-4 h-2 rounded-full bg-white/20">
            <div className="h-2 rounded-full bg-white" style={{ width: `${Math.round((completeCount / steps.length) * 100)}%` }} />
          </div>
          <p className="mt-2 text-xs font-semibold text-brand-100">
            {lang === "sw" ? `${completeCount}/${steps.length} zimekamilika` : `${completeCount}/${steps.length} complete`}
          </p>
        </section>

        <div className="grid gap-3">
          {steps.map((step, index) => (
            <div
              key={step.href}
              className={`group flex items-start gap-4 rounded-xl border bg-white p-4 transition-colors ${done[step.href] ? "border-green-200" : "border-gray-200 hover:border-brand-300"}`}
            >
              <button
                type="button"
                onClick={() => toggleDone(step.href)}
                aria-label={lang === "sw" ? (done[step.href] ? "Ondoa alama" : "Weka alama ya kukamilika") : (done[step.href] ? "Mark incomplete" : "Mark complete")}
                className={`mt-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border min-h-0 ${done[step.href] ? "border-green-600 bg-green-600 text-white" : "border-gray-300 text-transparent"}`}
              >
                <CheckCircle2 className="h-4 w-4" />
              </button>
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <step.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-gray-400">
                  {lang === "sw" ? `Hatua ${index + 1}` : `Step ${index + 1}`}
                </p>
                <h2 className="mt-1 font-semibold text-gray-950">{lang === "sw" ? step.sw : step.en}</h2>
                <p className="mt-1 text-sm leading-6 text-gray-600">{lang === "sw" ? step.swBody : step.enBody}</p>
              </div>
              <Link href={step.href} aria-label={lang === "sw" ? step.sw : step.en} className="mt-1 inline-flex rounded-lg p-2 text-gray-300 hover:bg-brand-50 hover:text-brand-600">
                <ExternalLink className="h-4 w-4" />
              </Link>
            </div>
          ))}
        </div>

        <section className="rounded-xl border border-green-200 bg-green-50 p-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 text-green-700" />
            <p className="text-sm leading-6 text-green-900">
              {lang === "sw"
                ? "Tip: ukiwa na bidhaa na mauzo machache tu, AI Assistant itaanza kutoa ushauri wa kuagiza bidhaa, kufuatilia madeni na kupunguza gharama."
                : "Tip: with just a few products and sales, the AI Assistant starts giving advice on restocking, debt follow-up, and cost control."}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-brand-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Share2 className="mt-0.5 h-5 w-5 text-brand-700" />
              <div>
                <h2 className="font-semibold text-gray-950">
                  {lang === "sw" ? "Mlete mfanyabiashara mwenzako" : "Refer another business owner"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-gray-600">
                  {lang === "sw"
                    ? "Link yako inaweka referral moja kwa moja. Rafiki yako akijiandikisha kwa link hii na kurekodi mauzo 10, admin ataona na kukupa wiki 1 bure."
                    : "Your link tracks the referral automatically. When your friend registers with it and records 10 sales, an admin can see it and give you one free week."}
                </p>
              </div>
            </div>
            {referralUrl ? (
              <a
                href={`https://wa.me/?text=${referralText}`}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-bold text-white hover:bg-brand-800"
              >
                <MessageCircle className="h-4 w-4" />
                {lang === "sw" ? "Share WhatsApp" : "Share on WhatsApp"}
              </a>
            ) : (
              <span className="inline-flex items-center justify-center rounded-xl bg-gray-100 px-5 py-3 text-sm font-semibold text-gray-500">{lang === "sw" ? "Inaandaa link..." : "Preparing link..."}</span>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
