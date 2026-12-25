"use client";

import { useEffect, useRef, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { api, ApiError, isNetworkError } from "@/lib/api";
import { useLang } from "@/lib/i18n";

interface StaffMember {
  id: string;
  name: string;
  phone: string | null;
  role: string;
  canSell: boolean;
  canManageStock: boolean;
  canViewStock: boolean;
  canViewSalePrices: boolean;
  canCorrectStock: boolean;
  canManageFarm: boolean;
  canManageStaff: boolean;
  canViewReports: boolean;
  canRecordExpenses: boolean;
  canManageExpenseSchedules: boolean;
  canManageCashSessions: boolean;
  canUseAssistant: boolean;
  canViewQuotations: boolean;
  canCreateQuotations: boolean;
  canEditSentQuotations: boolean;
  canViewQuotationCosts: boolean;
  canApproveQuotationDiscounts: boolean;
  canSendQuotations: boolean;
  canAcceptQuotations: boolean;
  canConvertQuotations: boolean;
  canRecordQuotationPayments: boolean;
  canArchiveQuotations: boolean;
  canDeleteQuotationDrafts: boolean;
  isActive: boolean;
  pin?: string | null;
}

interface SubscriptionStatus {
  plan: string;
  status: string;
}

const roles = ["MANAGER", "CASHIER", "STOCK_CLERK", "OWNER"];
const roleGuides = {
  OWNER: { en: "Full shop access, including staff, reports, stock, sales, and expenses.", sw: "Anaweza kila kitu: staff, ripoti, stock, mauzo na matumizi." },
  MANAGER: { en: "Runs day-to-day operations and can review or close team shifts by default.", sw: "Anaendesha shughuli za kila siku na anaweza kukagua au kufunga shift za timu kwa chaguo la msingi." },
  CASHIER: { en: "Records sales and handles the POS. Cannot view reports, stock, staff, or expenses.", sw: "Anauza kwa POS. Haoni ripoti, stock, staff au matumizi." },
  STOCK_CLERK: { en: "Manages inventory, receiving, and stock counts. Cannot sell or view finances.", sw: "Anasimamia inventory, kupokea bidhaa na stock count. Hauzi wala haoni fedha." },
};

export default function StaffPage() {
  const lang = useLang();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", role: "CASHIER", pin: "", canRecordExpenses: false, canManageExpenseSchedules: false, canManageFarm: false, canUseAssistant: false });
  const [accessPreset, setAccessPreset] = useState<"role" | "stock" | "prices">("role");
  const [actionError, setActionError] = useState("");
  const [addFeedback, setAddFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [addingStaff, setAddingStaff] = useState(false);
  const [savingStaffAction, setSavingStaffAction] = useState(false);
  const addStaffLock = useRef(false);
  const staffActionLock = useRef(false);

  async function load() {
    const [data, subscriptionStatus] = await Promise.all([
      api.get<{ staff: StaffMember[] }>("/staff", lang),
      api.get<SubscriptionStatus>("/subscription/status", lang),
    ]);
    setStaff(data.staff);
    setSubscription(subscriptionStatus);
  }

  useEffect(() => {
    load().catch(console.error);
  }, []);

  async function addStaff(event: React.FormEvent) {
    event.preventDefault();
    if (basicLimitReached || addStaffLock.current) return;
    const viewOnly = accessPreset === "role" ? {} : {
      canSell: false, canManageStock: false, canCorrectStock: false, canManageFarm: false,
      canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageExpenseSchedules: false, canManageCashSessions: false, canUseAssistant: false,
      canViewQuotations: false, canCreateQuotations: false, canEditSentQuotations: false, canViewQuotationCosts: false,
      canApproveQuotationDiscounts: false, canSendQuotations: false, canAcceptQuotations: false,
      canConvertQuotations: false, canRecordQuotationPayments: false, canArchiveQuotations: false, canDeleteQuotationDrafts: false,
      canViewStock: accessPreset === "stock", canViewSalePrices: accessPreset === "prices",
    };
    addStaffLock.current = true;
    setAddingStaff(true);
    setAddFeedback(null);
    try {
      await api.post("/staff", { ...form, ...viewOnly, ...(accessPreset === "role" ? {} : { role: "CASHIER" }) }, lang);
      setForm({ name: "", phone: "", role: "CASHIER", pin: "", canRecordExpenses: false, canManageExpenseSchedules: false, canManageFarm: false, canUseAssistant: false });
      setAccessPreset("role");
      setAddFeedback({ message: lang === "sw" ? "Mfanyakazi ameongezwa." : "Staff member added.", error: false });
      await load().catch(() => setAddFeedback({
        message: lang === "sw" ? "Mfanyakazi ameongezwa. Sasisha ukurasa ili kuona orodha mpya." : "Staff member added. Refresh the page to see the updated list.", error: false,
      }));
    } catch (error) {
      let message = error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kuongeza mfanyakazi." : "Could not add staff member.");
      if (error instanceof ApiError && (error.code === "STAFF_PHONE_IN_USE" || (error.status === 409 && error.message === "This phone number already belongs to another DukaPilot login"))) {
        message = lang === "sw"
          ? "Namba hii tayari inatumika kuingia DukaPilot. Tumia namba tofauti kwa mfanyakazi huyu."
          : "This number is already used for a DukaPilot login. Enter a different phone number for this staff member.";
      } else if (error instanceof ApiError && error.code === "BASIC_STAFF_LIMIT") {
        message = lang === "sw" ? "Basic inaruhusu mfanyakazi mmoja aliye hai. Zima akaunti ya mfanyakazi wa sasa au chagua Pro." : "Basic allows one active staff member. Deactivate the current staff member or upgrade to Pro.";
      } else if (isNetworkError(error) || (error instanceof ApiError && error.failureType === "INVALID_RESPONSE")) {
        message = lang === "sw" ? "Hatukuweza kuthibitisha kama mfanyakazi ameongezwa. Sasisha ukurasa na kagua orodha kabla ya kujaribu tena." : "We couldn't confirm whether the staff member was added. Refresh the page and check the staff list before trying again.";
      }
      setAddFeedback({ message, error: true });
    } finally {
      addStaffLock.current = false;
      setAddingStaff(false);
    }
  }

  async function togglePermission(member: StaffMember, field: keyof Pick<StaffMember, "canSell" | "canManageStock" | "canViewStock" | "canViewSalePrices" | "canCorrectStock" | "canManageFarm" | "canManageStaff" | "canViewReports" | "canRecordExpenses" | "canManageExpenseSchedules" | "canManageCashSessions" | "canUseAssistant" | "canViewQuotations" | "canCreateQuotations" | "canEditSentQuotations" | "canViewQuotationCosts" | "canApproveQuotationDiscounts" | "canSendQuotations" | "canAcceptQuotations" | "canConvertQuotations" | "canRecordQuotationPayments" | "canArchiveQuotations" | "canDeleteQuotationDrafts" | "isActive">) {
    if (staffActionLock.current) return;
    staffActionLock.current = true;
    setSavingStaffAction(true);
    setActionError("");
    try {
      await api.patch(`/staff/${member.id}`, { [field]: !member[field] }, lang);
      await load();
    } catch (error) {
      if (isNetworkError(error)) {
        try {
          await load();
          setActionError(lang === "sw"
            ? "Muunganisho ulikatika. Ruhusa zimehakikiwa upya; angalia hali ya sasa kabla ya kujaribu tena."
            : "The connection was interrupted. Permissions were refreshed; check the current state before trying again.");
        } catch {
          setActionError(lang === "sw"
            ? "Muunganisho ulikatika na hatukuweza kuthibitisha mabadiliko. Sasisha ukurasa kabla ya kujaribu tena."
            : "The connection was interrupted and we couldn't confirm the change. Refresh this page before trying again.");
        }
      } else {
        setActionError(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kuhifadhi ruhusa." : "Could not save the permission."));
      }
    } finally {
      staffActionLock.current = false;
      setSavingStaffAction(false);
    }
  }

  async function removeStaff(member: StaffMember) {
    const confirmed = window.confirm(lang === "sw"
      ? `Futa akaunti ya kuingia ya ${member.name}? Hataweza kuingia tena. Historia ya mauzo na shift itahifadhiwa kwa kumbukumbu, na namba itapatikana kwa staff mwingine.`
      : `Delete ${member.name}'s staff login? They will no longer be able to sign in. Sales and shift history will be retained for records, and their phone number will become available for another staff member.`);
    if (!confirmed) return;
    setActionError("");
    try {
      const result = await api.delete<{ staff: StaffMember }>(`/staff/${member.id}`, lang);
      setStaff((current) => current.map((item) => item.id === member.id ? result.staff : item));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kuondoa staff." : "Could not remove staff login."));
    }
  }

  const permissionLabels = {
    canSell: lang === "sw" ? "Kuuza" : "Sell",
    canManageStock: lang === "sw" ? "Bidhaa" : "Stock",
    canViewStock: lang === "sw" ? "Kuona stock tu" : "View stock only",
    canViewSalePrices: lang === "sw" ? "Kuona bei za kuuza" : "View sale prices",
    canCorrectStock: lang === "sw" ? "Kusahihisha stock/risiti" : "Correct stock/receipts",
    canManageFarm: lang === "sw" ? "Kusimamia uzalishaji wa shamba" : "Manage farm production",
    canManageStaff: lang === "sw" ? "Wafanyakazi" : "Staff",
    canViewReports: lang === "sw" ? "Ripoti" : "Reports",
    canRecordExpenses: lang === "sw" ? "Kurekodi matumizi" : "Record expenses",
    canManageExpenseSchedules: lang === "sw" ? "Kusimamia ratiba za matumizi" : "Manage scheduled expenses",
    canManageCashSessions: lang === "sw" ? "Kusimamia shift za timu" : "Manage team shifts",
    canUseAssistant: lang === "sw" ? "Kutumia Msaidizi wa AI" : "Use AI Assistant",
    canViewQuotations: lang === "sw" ? "Kuona nukuu" : "View quotations",
    canCreateQuotations: lang === "sw" ? "Kutengeneza nukuu" : "Create quotations",
    canEditSentQuotations: lang === "sw" ? "Kurekebisha zilizotumwa" : "Revise sent quotations",
    canViewQuotationCosts: lang === "sw" ? "Kuona gharama/faida" : "View costs/profit",
    canApproveQuotationDiscounts: lang === "sw" ? "Kuidhinisha punguzo" : "Approve discounts",
    canSendQuotations: lang === "sw" ? "Kutuma nukuu" : "Send quotations",
    canAcceptQuotations: lang === "sw" ? "Kukubali/kukataa" : "Accept/reject quotations",
    canConvertQuotations: lang === "sw" ? "Kubadilisha kuwa mauzo" : "Convert to sales",
    canRecordQuotationPayments: lang === "sw" ? "Kurekodi malipo" : "Record quotation payments",
    canArchiveQuotations: lang === "sw" ? "Kuweka jalada" : "Archive quotations",
    canDeleteQuotationDrafts: lang === "sw" ? "Kufuta rasimu" : "Delete drafts",
  };
  const activeStaffCount = staff.filter((member) => member.isActive).length;
  const basicLimitReached = subscription?.plan === "BASIC" && activeStaffCount >= 1;
  const proAssistantAvailable = subscription?.plan === "PRO" && subscription?.status === "active";

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-xl font-bold text-gray-950">{lang === "sw" ? "Majukumu ya Wafanyakazi" : "Staff Roles"}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {lang === "sw"
              ? "Panga majukumu, ruhusa na PIN za kuingia kwa watu wanaosaidia duka."
              : "Assign roles, permissions, and login PINs for the people helping run the shop."}
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {roles.map((role) => <div key={role} className="rounded-lg border border-gray-200 bg-white p-3"><p className="text-xs font-bold text-brand-700">{role.replace("_", " ")}</p><p className="mt-1 text-xs leading-5 text-gray-600">{lang === "sw" ? roleGuides[role as keyof typeof roleGuides].sw : roleGuides[role as keyof typeof roleGuides].en}</p></div>)}
        </div>

        {subscription?.plan === "BASIC" && (
          <section className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-950">
            <strong>{lang === "sw" ? "Basic:" : "Basic:"}</strong>{" "}
            {lang === "sw" ? `Unaweza kuwa na mfanyakazi 1 active (${activeStaffCount}/1). Zima mfanyakazi wa sasa kabla ya kuweka mwingine, au upgrade kwenda Pro kwa staff wengi.` : `You can have 1 active staff member (${activeStaffCount}/1). Deactivate the current member before adding another, or upgrade to Pro for more staff.`}
          </section>
        )}

        <form onSubmit={addStaff} className="grid gap-3 rounded-lg border border-gray-200 p-4 md:grid-cols-6">
          <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Jina" : "Name"}</span><input className="rounded-lg border border-gray-300 px-3 py-2 text-sm" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Simu" : "Phone"}</span><input className="rounded-lg border border-gray-300 px-3 py-2 text-sm" required inputMode="tel" placeholder="07... au +255..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label className="grid gap-1 text-xs font-medium text-gray-600"><span>PIN ({lang === "sw" ? "hiari" : "optional"})</span><input className="rounded-lg border border-gray-300 px-3 py-2 text-sm" inputMode="numeric" maxLength={8} placeholder="1234" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} /></label>
          <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Jukumu" : "Role"}</span><select disabled={accessPreset !== "role"} className="rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {roles.map((role) => <option key={role} value={role}>{role.replace("_", " ")}</option>)}
          </select></label>
          <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Ruhusa za mwanzo" : "Initial access"}</span><select className="rounded-lg border border-gray-300 px-3 py-2 text-sm" value={accessPreset} onChange={(e) => { const next = e.target.value as typeof accessPreset; setAccessPreset(next); if (next !== "role") setForm((current) => ({ ...current, role: "CASHIER", canRecordExpenses: false, canManageExpenseSchedules: false })); }}><option value="role">{lang === "sw" ? "Kulingana na jukumu" : "Role defaults"}</option><option value="stock">{lang === "sw" ? "Kuona stock tu" : "Stock view only"}</option><option value="prices">{lang === "sw" ? "Kuona bei tu" : "Price view only"}</option></select></label>
          {accessPreset === "role" && <>
          <label className="flex min-h-10 items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 text-xs font-medium text-gray-700"><input type="checkbox" checked={form.canRecordExpenses} onChange={(e) => setForm({ ...form, canRecordExpenses: e.target.checked, canManageExpenseSchedules: e.target.checked && form.canManageExpenseSchedules })} />{lang === "sw" ? "Anaweza kurekodi matumizi" : "Can record expenses"}</label>
          <label title={lang === "sw" ? "Inahitaji ruhusa ya Kurekodi matumizi. Haiwapi ruhusa ya Ripoti." : "Requires Record expenses. Does not grant Reports."} className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium ${form.canRecordExpenses ? "border-blue-200 bg-blue-50 text-blue-950" : "border-gray-200 bg-gray-100 text-gray-500"}`}><input type="checkbox" checked={form.canManageExpenseSchedules} disabled={!form.canRecordExpenses} onChange={(e) => setForm({ ...form, canManageExpenseSchedules: e.target.checked })} />{lang === "sw" ? "Anaweza kuona na kusimamia ratiba" : "Can manage expense schedules"}</label>
          <label className="flex min-h-10 items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 text-xs font-medium text-gray-700"><input type="checkbox" checked={form.canManageFarm} onChange={(e) => setForm({ ...form, canManageFarm: e.target.checked })} />{lang === "sw" ? "Anaweza kusimamia shamba" : "Can manage farm"}</label>
          {proAssistantAvailable && <label className="flex min-h-10 items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 text-xs font-medium text-violet-950"><input type="checkbox" checked={form.canUseAssistant} onChange={(e) => setForm({ ...form, canUseAssistant: e.target.checked })} />{lang === "sw" ? "Anaweza kutumia AI" : "Can use AI"}</label>}
          <p className="text-xs leading-5 text-gray-500 md:col-span-6">{lang === "sw" ? "Ratiba zinahitaji ruhusa ya Kurekodi matumizi pamoja na ruhusa tofauti ya Kusimamia ratiba. Hii haimpi staff ruhusa ya Ripoti au kuona faida." : "Schedules require both Record expenses and this separate permission. It does not grant Reports or profit access."}</p>
          </>}
          <button disabled={basicLimitReached || addingStaff} title={basicLimitReached ? (lang === "sw" ? "Basic ina staff 1 active" : "Basic includes 1 active staff member") : undefined} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-gray-400">
            {addingStaff ? (lang === "sw" ? "Inaongeza..." : "Adding...") : (lang === "sw" ? "Ongeza" : "Add")}
          </button>
          {addFeedback && <p role={addFeedback.error ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm md:col-span-6 ${addFeedback.error ? "border-red-200 bg-red-50 text-red-800" : "border-brand-200 bg-brand-50 text-brand-800"}`}>{addFeedback.message}</p>}
        </form>
        <p className="-mt-3 text-xs text-gray-500">{basicLimitReached ? (lang === "sw" ? "Zima staff active ili kuongeza mwingine kwenye Basic." : "Deactivate the active staff member to add another on Basic.") : (lang === "sw" ? "PIN ikiachwa wazi, staff ataingia kwa 1234 na anaweza kuibadilisha kwenye Settings baada ya kuingia." : "When the PIN is blank, the staff member logs in with 1234 and can change it in Settings after signing in.")}{proAssistantAvailable ? (lang === "sw" ? " AI haiongezi ruhusa za fedha: cashier haoni faida, madeni, kiasi cha mauzo au matumizi." : " AI never adds financial access: a cashier cannot see profit, debts, sales amounts, or expenses.") : ""}</p>

        {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{actionError}</p>}

        <div className="grid gap-3">
          {staff.length === 0 ? (
            <div className="rounded-lg border border-gray-200 p-6 text-sm text-gray-500">{lang === "sw" ? "Hakuna wafanyakazi bado." : "No staff yet."}</div>
          ) : staff.map((member) => (
            <section key={member.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-semibold text-gray-950">{member.name}</h2>
                  <p className="text-sm text-gray-500">{member.role.replace("_", " ")}{member.phone ? ` · ${member.phone}` : ""}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!member.isActive && !member.phone ? <span className="rounded-md bg-gray-100 px-3 py-2 text-sm font-semibold text-gray-600">{lang === "sw" ? "Akaunti imeondolewa" : "Login removed"}</span> : <button disabled={savingStaffAction} onClick={() => togglePermission(member, "isActive")} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 disabled:cursor-wait disabled:opacity-60">
                    {member.isActive ? (lang === "sw" ? "Hai" : "Active") : (lang === "sw" ? "Imezimwa" : "Inactive")}
                  </button>}
                  {!member.isActive && member.phone && <button type="button" onClick={() => removeStaff(member)} aria-label={lang === "sw" ? `Futa akaunti ya kuingia ya ${member.name}` : `Delete ${member.name}'s staff login`} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">{lang === "sw" ? "Futa akaunti ya kuingia" : "Delete login"}</button>}
                </div>
              </div>
              {member.isActive || member.phone ? <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
                {(Object.keys(permissionLabels) as Array<keyof typeof permissionLabels>).filter((field) => field !== "canUseAssistant" || proAssistantAvailable).map((field) => (
                  <label key={field} title={field === "canManageExpenseSchedules" ? (lang === "sw" ? "Inahitaji Kurekodi matumizi; haiwapi Ripoti." : "Requires Record expenses; does not grant Reports.") : undefined} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${field === "canManageExpenseSchedules" && !member.canRecordExpenses ? "bg-gray-100 text-gray-500" : "bg-gray-50"}`}>
                    <input type="checkbox" checked={member[field]} disabled={savingStaffAction || (field === "canManageExpenseSchedules" && !member.canRecordExpenses)} onChange={() => togglePermission(member, field)} />
                    {permissionLabels[field]}
                  </label>
                ))}
              </div> : <p className="mt-3 text-sm text-gray-500">{lang === "sw" ? "Historia ya mauzo na shift imehifadhiwa kwa kumbukumbu." : "Sales and shift history is retained for records."}</p>}
            </section>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
