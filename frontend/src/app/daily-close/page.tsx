"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleDollarSign, LockKeyhole, RefreshCw, Search, WalletCards } from "lucide-react";
import Link from "next/link";
import CollectionsCheck from "./CollectionsCheck";
import AppShell from "@/components/layout/AppShell";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, ApiError, createApiRequestId, formatTZS, getCurrentSession, selectedBranchId } from "@/lib/api";
import { clearPendingCashSessionOpen, readPendingCashSessionOpen, savePendingCashSessionOpen, type PendingCashSessionOpen } from "@/lib/cashSessionOpenStorage";
import { useLang } from "@/lib/i18n";
import { useToast } from "@/components/ui/Toast";

interface SessionSummary {
  cashSales: number;
  debtCollections: number;
  quotationCash: number;
  cashRefunds: number;
  cashRefundCount: number;
  cashRefundRecoveries?: number;
  cashRefundRecoveryCount?: number;
  cashExpenses: number;
  inventoryCashOut: number;
  receiptPaymentCorrectionCashOut?: number;
  supplierCashOut?: number;
  supplierRefundsReceived?: number;
  cookingCashOut: number;
  farmCashOut: number;
  saleCount: number;
  debtPaymentCount: number;
  quotationPaymentCount: number;
  expenseCount: number;
  stockReceiptCount: number;
  receiptPaymentCorrectionCount?: number;
  supplierPaymentCount?: number;
  supplierRefundCount?: number;
  cookingCostCount: number;
  farmProductionCostCount: number;
  expectedCash: number;
  cashTransferredOut?: number;
  cashTransferDestination?: string | null;
}

interface CashSession {
  id: string;
  status: "OPEN" | "CLOSED";
  openingCash: number;
  expectedCash?: number | null;
  countedCash?: number | null;
  variance?: number | null;
  cashTransferredOut?: number;
  cashTransferDestination?: string | null;
  note?: string | null;
  openedByName: string;
  openedAt: string;
  closedAt?: string | null;
  summary: SessionSummary;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface SessionResponse {
  session: CashSession | null;
  sessions: CashSession[];
  canViewCollections?: boolean;
  canManageAllSessions: boolean;
  canOpenOwnSession: boolean;
}

interface HistoryResponse {
  sessions: CashSession[];
  pagination: Pagination;
}

function localTime(value: string, lang: string) {
  return new Date(value).toLocaleTimeString(lang === "sw" ? "sw-TZ" : "en-TZ", { hour: "2-digit", minute: "2-digit" });
}

function localDateTime(value: string, lang: string) {
  return new Date(value).toLocaleString(lang === "sw" ? "sw-TZ" : "en-TZ", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function DailyClosePage() {
  const lang = useLang();
  const { toast } = useToast();
  const [data, setData] = useState<SessionResponse | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [openingCash, setOpeningCash] = useState("0");
  const [openNote, setOpenNote] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [cashTransferredOut, setCashTransferredOut] = useState("");
  const [cashTransferDestination, setCashTransferDestination] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<PendingCashSessionOpen | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyFilters, setHistoryFilters] = useState({ status: "CLOSED", from: "", to: "", search: "" });
  const [managedSessionId, setManagedSessionId] = useState<string | null>(null);
  const [cashOwner, setCashOwner] = useState(false);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_CASH_HOLDING_ENABLED !== "true") return;
    let active = true;
    getCurrentSession<{ user: { id?: string; staff?: { id?: string } | null; shop?: { id?: string } } }>()
      .then(({ user }) => { if (active) setCashOwner(Boolean(user.id && user.shop?.id && !user.staff)); })
      .catch(() => { if (active) setCashOwner(false); });
    return () => { active = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.get<SessionResponse>("/cash-sessions/current", lang);
      setData(next);
      if (next.session) {
        clearPendingCashSessionOpen();
        setPendingOpen(null);
      }
      return next;
    } catch (error: unknown) {
      toast(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kupakia shift." : "Could not load the cash session."), "error");
      return null;
    } finally {
      setLoading(false);
    }
  }, [lang, toast]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const query = new URLSearchParams({ page: String(historyPage), limit: "10", status: historyFilters.status });
      if (historyFilters.from) query.set("from", historyFilters.from);
      if (historyFilters.to) query.set("to", historyFilters.to);
      if (historyFilters.search.trim()) query.set("search", historyFilters.search.trim());
      setHistory(await api.get<HistoryResponse>(`/cash-sessions/history?${query.toString()}`, lang));
    } catch (error: unknown) {
      toast(error instanceof Error ? error.message : (lang === "sw" ? "Imeshindikana kupakia historia." : "Could not load history."), "error");
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFilters, historyPage, lang, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => {
    const saved = readPendingCashSessionOpen(selectedBranchId());
    if (!saved) return;
    setPendingOpen(saved);
    setOpeningCash(String(saved.openingCash));
    setOpenNote(saved.note || "");
  }, []);

  function updateHistoryFilter(field: keyof typeof historyFilters, value: string) {
    setHistoryFilters((current) => ({ ...current, [field]: value }));
    setHistoryPage(1);
  }

  async function openSession() {
    const value = Number(openingCash || 0);
    if (!Number.isInteger(value) || value < 0) {
      toast(lang === "sw" ? "Weka pesa ya kuanzia kwa namba kamili." : "Enter opening cash as a whole amount.", "error");
      return;
    }
    const normalizedNote = openNote.trim() || null;
    const reusable = pendingOpen && pendingOpen.openingCash === value && pendingOpen.note === normalizedNote && pendingOpen.branchId === selectedBranchId();
    const pending: PendingCashSessionOpen = reusable ? pendingOpen : {
      clientRequestId: createApiRequestId(),
      openingCash: value,
      note: normalizedNote,
      branchId: selectedBranchId(),
      savedAt: Date.now(),
    };
    savePendingCashSessionOpen(pending);
    setPendingOpen(pending);
    setSaving(true);
    try {
      await api.post("/cash-sessions/open", { openingCash: value, note: normalizedNote || undefined, clientRequestId: pending.clientRequestId }, lang);
      clearPendingCashSessionOpen();
      setPendingOpen(null);
      setOpeningCash("0");
      setOpenNote("");
      toast(lang === "sw" ? "Shift imefunguliwa." : "Cash session opened.", "success");
      await Promise.all([load(), loadHistory()]);
    } catch (error: unknown) {
      const uncertain = error instanceof ApiError && ((error.failureType === "NETWORK" || error.failureType === "TIMEOUT") || (error.status || 0) >= 500);
      if (uncertain) {
        toast(lang === "sw"
          ? "Hatuwezi kuthibitisha kama shift imefunguliwa. Jaribu tena kwa maelezo yaleyale; mfumo utazuia shift kujirudia."
          : "We couldn't confirm whether the shift opened. Retry with the same details; DukaPilot will prevent a duplicate shift.", "error");
        await Promise.all([load(), loadHistory()]);
      } else {
        clearPendingCashSessionOpen();
        setPendingOpen(null);
        toast(error instanceof Error ? error.message : "Could not open session", "error");
        if (error instanceof ApiError && error.status === 409) await Promise.all([load(), loadHistory()]);
      }
    } finally {
      setSaving(false);
    }
  }

  async function closeSession(session: CashSession) {
    const value = Number(countedCash);
    if (!Number.isInteger(value) || value < 0) {
      toast(lang === "sw" ? "Hesabu pesa halisi kwa namba kamili." : "Enter the counted cash as a whole amount.", "error");
      return;
    }
    const transferValue = cashTransferredOut === "" ? 0 : Number(cashTransferredOut);
    if (!Number.isInteger(transferValue) || transferValue < 0 || (transferValue > 0 && transferValue > session.summary.expectedCash) || (transferValue > 0 && !cashTransferDestination)) {
      toast(lang === "sw" ? "Kagua kiasi kilichohamishwa na mahali kilipopelekwa." : "Check the transferred amount and where the cash went.", "error");
      return;
    }
    setSaving(true);
    try {
      const result = await api.post<{ session: CashSession }>(`/cash-sessions/${session.id}/close`, { countedCash: value, note: closeNote.trim() || undefined, cashTransferredOut: transferValue, cashTransferDestination: transferValue ? cashTransferDestination : undefined }, lang);
      const variance = result.session.variance || 0;
      toast(variance === 0 ? (lang === "sw" ? "Siku imefungwa. Pesa zinalingana." : "Day closed. Cash balances.") : (lang === "sw" ? "Siku imefungwa. Angalia tofauti ya pesa." : "Day closed. Review the cash variance."), variance === 0 ? "success" : "info");
      setCountedCash("");
      setCloseNote("");
      setCashTransferredOut("");
      setCashTransferDestination("");
      setManagedSessionId(null);
      await Promise.all([load(), loadHistory()]);
    } catch (error: unknown) {
      const uncertain = error instanceof ApiError && (
        error.failureType === "NETWORK" || error.failureType === "TIMEOUT" ||
        (error.status || 0) >= 500 || error.status === 409
      );
      if (!uncertain) {
        toast(error instanceof Error ? error.message : "Could not close session", "error");
      } else {
        try {
          const verified = await api.getRecoverable<{ session: CashSession }>(`/cash-sessions/${session.id}`, lang);
          if (verified.session.status === "CLOSED") {
            toast(verified.session.countedCash === value && (verified.session.cashTransferredOut || 0) === transferValue && (verified.session.cashTransferDestination || "") === (transferValue ? cashTransferDestination : "")
              ? (lang === "sw" ? "Shift ilifungwa; jibu pekee ndilo lilipotea." : "The shift was closed; only the response was lost.")
              : (lang === "sw" ? "Shift imefungwa kwa hesabu tofauti. Kagua historia kabla ya kuendelea." : "The shift was closed with a different cash count. Review its history."),
            verified.session.countedCash === value && (verified.session.cashTransferredOut || 0) === transferValue && (verified.session.cashTransferDestination || "") === (transferValue ? cashTransferDestination : "") ? "success" : "info");
            setCountedCash("");
            setCloseNote("");
            setManagedSessionId(null);
            await Promise.all([load(), loadHistory()]);
          } else {
            toast(lang === "sw" ? "Shift bado iko wazi. Jaribu kuifunga tena mtandao ukirudi." : "The shift is still open. Retry closing it when your connection returns.", "error");
          }
        } catch {
          toast(lang === "sw" ? "Hatujaweza kuthibitisha hali ya shift. Angalia historia kabla ya kujaribu tena." : "We could not confirm the shift status. Check history before retrying.", "error");
        }
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <AppShell><div className="flex h-64 items-center justify-center"><RefreshCw className="h-6 w-6 animate-spin text-brand-600" /></div></AppShell>;

  const current = data?.session || null;
  const todaySessions = data?.sessions || [];
  const managedSession = data?.canManageAllSessions && managedSessionId
    ? todaySessions.find((session) => session.id === managedSessionId && session.status === "OPEN") || null
    : null;
  const closeTarget = managedSession || current;
  const openTeamSessions = data?.canManageAllSessions
    ? todaySessions.filter((session) => session.status === "OPEN" && session.id !== current?.id)
    : [];
  const pagination = history?.pagination;
  return (
    <AppShell>
      <main className="mx-auto max-w-4xl space-y-5 pb-24 lg:pb-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-xl font-bold text-gray-950">{lang === "sw" ? "Funga Siku / Z-Report" : "Daily Close / Z-Report"}</h1><p className="mt-1 text-sm text-gray-500">{lang === "sw" ? "Linganisha pesa halisi na mauzo ya taslimu ya shift yako." : "Reconcile counted cash against your shift's cash activity."}</p></div>
          <button type="button" onClick={() => { load(); loadHistory(); }} className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-600" title={lang === "sw" ? "Sasisha" : "Refresh"} aria-label={lang === "sw" ? "Sasisha" : "Refresh"}><RefreshCw className="h-4 w-4" /></button>
        </header>
        {data?.canViewCollections && <CollectionsCheck sw={lang === "sw"} />}
        {cashOwner && <Link href="/daily-close/books" className="block rounded-xl border border-brand-200 bg-white p-4 font-semibold text-brand-800">
          {lang === "sw" ? "Vitabu vya hesabu · Leja na mizania" : "Accounting books · Ledger and trial balance"}
        </Link>}
        {cashOwner && <Link href="/cash-on-hand" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 underline"><WalletCards className="h-4 w-4" />{lang === "sw" ? "Rekodi makabidhiano ya fedha" : "Record a cash handover"}</Link>}

        {!closeTarget ? (data?.canOpenOwnSession === false ? <ShiftSupervisorCard lang={lang} teamOpenCount={openTeamSessions.length} /> : <>
          {pendingOpen && <div role="status" className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-950">{lang === "sw" ? "Ombi la awali la kufungua shift halikupata uthibitisho. Jaribu tena kwa kiasi na maelezo yale yale; hakuna shift itakayofunguliwa mara mbili." : "A previous shift-open request is unconfirmed. Retry with the same amount and note; the request key prevents opening a duplicate shift."}</div>}
          <OpenShiftCard lang={lang} saving={saving} openingCash={openingCash} openNote={openNote} teamOpenCount={openTeamSessions.length} onOpeningCash={setOpeningCash} onOpenNote={setOpenNote} onOpen={openSession} />
        </>) : <CloseShiftCard lang={lang} saving={saving} owner={cashOwner} session={closeTarget} managedSession={Boolean(managedSession)} countedCash={countedCash} closeNote={closeNote} cashTransferredOut={cashTransferredOut} cashTransferDestination={cashTransferDestination} onCountedCash={setCountedCash} onCloseNote={setCloseNote} onCashTransferredOut={setCashTransferredOut} onCashTransferDestination={setCashTransferDestination} onClose={() => closeSession(closeTarget)} onReturnToOwn={managedSession && current ? () => { setManagedSessionId(null); setCountedCash(""); setCloseNote(""); setCashTransferredOut(""); setCashTransferDestination(""); } : undefined} />}

        {data?.canManageAllSessions && openTeamSessions.length > 0 && <section className="border border-blue-200 bg-blue-50 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-gray-950">{lang === "sw" ? `Shift ${openTeamSessions.length} za timu ziko wazi` : `${openTeamSessions.length} team shift${openTeamSessions.length === 1 ? "" : "s"} open`}</h2><p className="mt-1 max-w-2xl text-sm leading-5 text-gray-600">{lang === "sw" ? "Kila shift ni ya mtu aliyefungua. Mauzo ya staff hayachanganywi na shift yako; kagua au funga shift ya staff tu baada ya kuhesabu droo yake." : "Each shift belongs to the person who opened it. Staff sales stay in their own shift; review or close a staff shift only after counting that drawer."}</p></div><span className="rounded-md bg-white px-2.5 py-1 text-xs font-bold text-blue-800">{lang === "sw" ? "USIMAMIZI" : "TEAM VIEW"}</span></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{openTeamSessions.map((session) => <article key={session.id} className="border border-blue-100 bg-white p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-gray-950">{session.openedByName}</p><p className="mt-1 text-xs text-gray-500">{lang === "sw" ? "Ilifunguliwa" : "Opened"} {localTime(session.openedAt, lang)}</p></div><span className="rounded-md bg-green-50 px-2 py-1 text-xs font-bold text-green-700">{lang === "sw" ? "WAZI" : "OPEN"}</span></div><div className="mt-3 flex items-end justify-between gap-3"><div><p className="text-xs text-gray-500">{lang === "sw" ? "Pesa inayotarajiwa" : "Expected cash"}</p><p className="text-sm font-bold text-gray-950">{formatTZS(session.summary.expectedCash)}</p></div><button type="button" onClick={() => { setManagedSessionId(session.id); setCountedCash(""); setCloseNote(""); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="min-h-10 border border-blue-300 px-3 text-xs font-semibold text-blue-900 hover:bg-blue-50">{lang === "sw" ? "Kagua / funga" : "Review / close"}</button></div></article>)}</div></section>}

        <section>
          <div className="mb-3 flex items-center gap-2"><CalendarDays className="h-4 w-4 text-brand-700" /><h2 className="text-base font-bold text-gray-950">{data?.canManageAllSessions ? (lang === "sw" ? "Shift za leo" : "Today's sessions") : (lang === "sw" ? "Shift zangu za leo" : "My sessions today")}</h2></div>
          <div className="space-y-2">{todaySessions.length ? todaySessions.map((session) => <SessionHistoryRow key={session.id} session={session} lang={lang} showDate={false} />) : <div className="border border-dashed border-gray-300 p-5 text-center text-sm text-gray-500">{lang === "sw" ? "Hakuna shift ya leo bado." : "No cash sessions today."}</div>}</div>
        </section>

        <section className="border-t border-gray-200 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h2 className="text-base font-bold text-gray-950">{lang === "sw" ? "Historia ya Daily Close" : "Daily Close history"}</h2><p className="mt-1 text-sm text-gray-500">{lang === "sw" ? "Fungua shift moja kuona Z-Report yake kamili." : "Open a shift only when you need its full Z-report."}</p></div>{pagination && <p className="text-xs font-medium text-gray-500">{pagination.total} {lang === "sw" ? "shift" : "sessions"}</p>}</div>
          <div className="mt-4 grid gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Hali" : "Status"}</span><select value={historyFilters.status} onChange={(event) => updateHistoryFilter("status", event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"><option value="CLOSED">{lang === "sw" ? "Iliyofungwa" : "Closed"}</option><option value="OPEN">{lang === "sw" ? "Iliyo wazi" : "Open"}</option><option value="ALL">{lang === "sw" ? "Zote" : "All"}</option></select></label>
            <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Kuanzia" : "From"}</span><input type="date" value={historyFilters.from} onChange={(event) => updateHistoryFilter("from", event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm" /></label>
            <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Mpaka" : "To"}</span><input type="date" value={historyFilters.to} onChange={(event) => updateHistoryFilter("to", event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm" /></label>
            <label className="grid gap-1 text-xs font-medium text-gray-600"><span>{lang === "sw" ? "Tafuta staff" : "Find staff"}</span><span className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" /><input value={historyFilters.search} onChange={(event) => updateHistoryFilter("search", event.target.value)} placeholder={lang === "sw" ? "Jina" : "Name"} className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-8 pr-3 text-sm" /></span></label>
          </div>
          <div className="mt-3 space-y-2">{historyLoading ? <div className="flex h-28 items-center justify-center"><RefreshCw className="h-5 w-5 animate-spin text-brand-600" /></div> : history?.sessions.length ? history.sessions.map((session) => <SessionHistoryRow key={session.id} session={session} lang={lang} />) : <div className="border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">{lang === "sw" ? "Hakuna shift zinazolingana na vichujio hivi." : "No sessions match these filters."}</div>}</div>
          {pagination && pagination.totalPages > 1 && <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3"><p className="text-xs text-gray-500">{lang === "sw" ? `Ukurasa ${pagination.page} kati ya ${pagination.totalPages}` : `Page ${pagination.page} of ${pagination.totalPages}`}</p><div className="flex gap-2"><button type="button" disabled={historyLoading || pagination.page <= 1} onClick={() => setHistoryPage((page) => page - 1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 text-gray-700 disabled:opacity-40" aria-label={lang === "sw" ? "Ukurasa uliopita" : "Previous page"}><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={historyLoading || pagination.page >= pagination.totalPages} onClick={() => setHistoryPage((page) => page + 1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 text-gray-700 disabled:opacity-40" aria-label={lang === "sw" ? "Ukurasa unaofuata" : "Next page"}><ChevronRight className="h-4 w-4" /></button></div></div>}
        </section>
      </main>
    </AppShell>
  );
}

function OpenShiftCard({ lang, saving, openingCash, openNote, teamOpenCount, onOpeningCash, onOpenNote, onOpen }: { lang: string; saving: boolean; openingCash: string; openNote: string; teamOpenCount: number; onOpeningCash: (value: string) => void; onOpenNote: (value: string) => void; onOpen: () => void }) {
  return <section className="border border-brand-200 bg-brand-50 p-5"><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-brand-700"><WalletCards className="h-5 w-5" /></span><div><h2 className="font-semibold text-gray-950">{lang === "sw" ? "Fungua shift yako ya leo" : "Open your shift for today"}</h2><p className="mt-1 text-sm leading-5 text-gray-600">{teamOpenCount > 0 ? (lang === "sw" ? `Kuna shift ${teamOpenCount} ya staff iliyo wazi hapa chini. Hii itafungua shift tofauti ya droo yako; mauzo hayatachanganywa.` : `${teamOpenCount} staff shift${teamOpenCount === 1 ? " is" : "s are"} already open below. This opens a separate shift for your drawer; sales will not be mixed.`) : (lang === "sw" ? "Weka pesa iliyoanza kwenye droo kabla ya kuuza." : "Record the cash already in the drawer before you sell.")}</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Pesa ya kuanzia (TZS)" : "Opening cash (TZS)"}</span><CurrencyInput value={openingCash} onChange={onOpeningCash} className="rounded-lg border border-gray-300 px-3 py-3" /></label><label className="grid gap-1 text-sm font-medium text-gray-700"><span>{lang === "sw" ? "Maelezo (hiari)" : "Note (optional)"}</span><input value={openNote} onChange={(event) => onOpenNote(event.target.value)} className="rounded-lg border border-gray-300 px-3 py-3" placeholder={lang === "sw" ? "Mfano: Shift ya asubuhi" : "For example: morning shift"} /></label></div><button type="button" disabled={saving} onClick={onOpen} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"><CircleDollarSign className="h-4 w-4" />{saving ? "..." : (lang === "sw" ? "Fungua shift" : "Open shift")}</button></section>;
}

function ShiftSupervisorCard({ lang, teamOpenCount }: { lang: string; teamOpenCount: number }) {
  return <section className="border border-blue-200 bg-blue-50 p-5"><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-blue-700"><WalletCards className="h-5 w-5" /></span><div><h2 className="font-semibold text-gray-950">{lang === "sw" ? "Usimamizi wa shift za timu" : "Team shift supervision"}</h2><p className="mt-1 max-w-2xl text-sm leading-5 text-gray-600">{teamOpenCount > 0 ? (lang === "sw" ? `Kuna shift ${teamOpenCount} ya staff iliyo wazi hapa chini. Unaweza kukagua au kufunga droo hizo baada ya kuhesabu pesa; huwezi kufungua shift ya mauzo bila ruhusa ya Kuuza.` : `${teamOpenCount} staff shift${teamOpenCount === 1 ? " is" : "s are"} open below. You can review or close those drawers after counting cash; you cannot open a sales shift without Sell permission.`) : (lang === "sw" ? "Unaweza kukagua shift za timu zinapofunguliwa. Ruhusa ya Kuuza inahitajika kufungua shift yako ya mauzo." : "You can review team shifts when they open. Sell permission is required to open your own sales drawer.")}</p></div></div></section>;
}

function CloseShiftCard({ lang, saving, owner, session, managedSession, countedCash, closeNote, cashTransferredOut, cashTransferDestination, onCountedCash, onCloseNote, onCashTransferredOut, onCashTransferDestination, onClose, onReturnToOwn }: { lang: string; saving: boolean; owner: boolean; session: CashSession; managedSession: boolean; countedCash: string; closeNote: string; cashTransferredOut: string; cashTransferDestination: string; onCountedCash: (value: string) => void; onCloseNote: (value: string) => void; onCashTransferredOut: (value: string) => void; onCashTransferDestination: (value: string) => void; onClose: () => void; onReturnToOwn?: () => void }) {
  const sw = lang === "sw";
  const transferAmount = Number(cashTransferredOut || 0);
  return <section className="border border-green-200 bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-green-500" /><h2 className="font-semibold text-gray-950">{managedSession ? (sw ? "Unakagua shift ya staff" : "Reviewing a staff shift") : (sw ? "Shift yako inaendelea" : "Your shift is in progress")}</h2></div><p className="mt-1 text-sm text-gray-500">{session.openedByName} - {sw ? "imefunguliwa" : "opened"} {localTime(session.openedAt, lang)}</p>{managedSession && <p className="mt-2 max-w-xl text-sm leading-5 text-amber-800">{sw ? "Hii ni droo ya staff. Hesabu pesa ya droo hii kabla ya kufunga; shift yako binafsi haibadiliki." : "This is the staff member's drawer. Count this drawer before closing; your own shift is unchanged."}</p>}</div><span className="rounded-md bg-green-50 px-2.5 py-1 text-xs font-bold text-green-700">{sw ? "WAZI" : "OPEN"}</span></div>
    <SessionSummaryCard summary={session.summary} openingCash={session.openingCash} lang={lang} />
    <div className="mt-5 border-t border-gray-100 pt-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-gray-950">{sw ? "Funga shift" : "Close shift"}</h3>{onReturnToOwn && <button type="button" onClick={onReturnToOwn} className="min-h-9 text-xs font-semibold text-brand-800 hover:underline">{sw ? "Rudi kwenye shift yangu" : "Return to my shift"}</button>}</div>
      {owner && <div className="mt-3 border border-gray-200 bg-gray-50 p-3"><label className="grid gap-1 text-sm font-medium text-gray-700"><span>{sw ? "Pesa iliyotolewa kwenye droo kabla ya kuhesabu (TZS)" : "Cash removed from this drawer before counting (TZS)"}</span><CurrencyInput value={cashTransferredOut} onChange={onCashTransferredOut} className="rounded-lg border border-gray-300 px-3 py-3" /></label>{transferAmount > 0 && <label className="mt-3 grid gap-1 text-sm font-medium text-gray-700"><span>{sw ? "Pesa imepelekwa wapi?" : "Where did the cash go?"}</span><select value={cashTransferDestination} onChange={(event) => onCashTransferDestination(event.target.value)} className="rounded-lg border border-gray-300 bg-white px-3 py-3"><option value="">{sw ? "Chagua mahali" : "Choose destination"}</option><option value="SAFE">{sw ? "Salama ya biashara" : "Business safe"}</option><option value="BANK">{sw ? "Benki" : "Bank"}</option><option value="MOBILE_MONEY">{sw ? "Mobile money" : "Mobile money"}</option><option value="OWNER_WITHDRAWAL">{sw ? "Mmiliki amechukua" : "Owner took cash"}</option></select></label>}<p className="mt-2 text-xs leading-5 text-gray-600">{sw ? "Kiasi hiki kinapunguzwa kwenye pesa inayotarajiwa kwenye droo kabla ya kulinganisha hesabu. Kwenda kwenye safe ni uhamisho wa ndani; benki, mobile money au mmiliki hutoka kwenye fedha za biashara." : "This amount is deducted from expected drawer cash before variance is calculated. A safe handover stays inside the business; bank, mobile money, or owner withdrawal leaves business cash."}</p></div>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium text-gray-700"><span>{sw ? "Pesa uliyoihesabu (TZS)" : "Cash counted (TZS)"}</span><CurrencyInput value={countedCash} onChange={onCountedCash} className="rounded-lg border border-gray-300 px-3 py-3" /></label><label className="grid gap-1 text-sm font-medium text-gray-700"><span>{sw ? "Maelezo ya kufunga (hiari)" : "Closing note (optional)"}</span><input value={closeNote} onChange={(event) => onCloseNote(event.target.value)} className="rounded-lg border border-gray-300 px-3 py-3" /></label></div>
      <button type="button" disabled={saving || countedCash === ""} onClick={onClose} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"><LockKeyhole className="h-4 w-4" />{saving ? "..." : (sw ? "Funga siku" : "Close day")}</button></div>
  </section>;
}

function SessionHistoryRow({ session, lang, showDate = true }: { session: CashSession; lang: string; showDate?: boolean }) {
  const variance = session.variance ?? (session.countedCash == null ? null : session.countedCash - session.summary.expectedCash);
  const destination = session.cashTransferDestination === "SAFE" ? (lang === "sw" ? "Salama ya biashara" : "Business safe") : session.cashTransferDestination === "BANK" ? (lang === "sw" ? "Benki" : "Bank") : session.cashTransferDestination === "MOBILE_MONEY" ? "Mobile money" : session.cashTransferDestination === "OWNER_WITHDRAWAL" ? (lang === "sw" ? "Mmiliki amechukua" : "Owner withdrawal") : null;
  return <details className="group border border-gray-200 bg-white"><summary className="cursor-pointer list-none p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-gray-950">{session.openedByName}</p><p className="mt-0.5 text-xs text-gray-500">{showDate ? localDateTime(session.openedAt, lang) : localTime(session.openedAt, lang)}{session.closedAt ? ` - ${showDate ? localDateTime(session.closedAt, lang) : localTime(session.closedAt, lang)}` : ""}</p></div><span className={`rounded-md px-2.5 py-1 text-xs font-bold ${session.status === "OPEN" ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-600"}`}>{session.status === "OPEN" ? (lang === "sw" ? "WAZI" : "OPEN") : (lang === "sw" ? "IMEFUNGA" : "CLOSED")}</span></div><div className="mt-3 grid grid-cols-3 gap-2"><div><p className="text-[11px] text-gray-500">{lang === "sw" ? "Inayotarajiwa" : "Expected"}</p><p className="text-sm font-bold text-gray-950">{formatTZS(session.summary.expectedCash)}</p></div><div><p className="text-[11px] text-gray-500">{lang === "sw" ? "Iliyohesabiwa" : "Counted"}</p><p className="text-sm font-bold text-gray-950">{session.countedCash == null ? "-" : formatTZS(session.countedCash)}</p></div><div><p className="text-[11px] text-gray-500">{lang === "sw" ? "Tofauti" : "Variance"}</p><p className={`text-sm font-bold ${variance === 0 ? "text-green-700" : variance == null ? "text-gray-500" : "text-amber-700"}`}>{variance == null ? "-" : formatTZS(variance)}</p></div></div></summary><div className="border-t border-gray-100 px-4 pb-4"><SessionSummaryCard summary={session.summary} openingCash={session.openingCash} lang={lang} compact />{session.cashTransferredOut ? <p className="mt-3 text-sm text-gray-700">{lang === "sw" ? "Pesa iliyotolewa kabla ya kuhesabu" : "Cash moved before count"}: <strong>{formatTZS(session.cashTransferredOut)}</strong> · {destination}</p> : null}{session.note && <p className="mt-3 text-sm text-gray-600"><span className="font-semibold text-gray-800">{lang === "sw" ? "Maelezo:" : "Note:"}</span> {session.note}</p>}{session.status === "CLOSED" && variance != null && <div className={`mt-3 flex items-center gap-2 text-sm font-semibold ${variance === 0 ? "text-green-700" : "text-amber-700"}`}><CheckCircle2 className="h-4 w-4" />{lang === "sw" ? "Tofauti" : "Variance"}: {formatTZS(variance)}</div>}</div></details>;
}

function SessionSummaryCard({ summary, openingCash, lang, compact = false }: { summary: SessionSummary; openingCash: number; lang: string; compact?: boolean }) {
  const rows = [[lang === "sw" ? "Pesa ya kuanzia" : "Opening cash", openingCash], [lang === "sw" ? `Mauzo ya taslimu (${summary.saleCount || 0})` : `Cash sales (${summary.saleCount || 0})`, summary.cashSales || 0], [lang === "sw" ? `Malipo ya madeni (${summary.debtPaymentCount || 0})` : `Debt collections (${summary.debtPaymentCount || 0})`, summary.debtCollections || 0], [lang === "sw" ? `Amana/malipo ya nukuu (${summary.quotationPaymentCount || 0})` : `Quotation deposits/payments (${summary.quotationPaymentCount || 0})`, summary.quotationCash || 0], [lang === "sw" ? `Rejesho la pesa taslimu (${summary.cashRefundCount || 0})` : `Cash refunds (${summary.cashRefundCount || 0})`, -(summary.cashRefunds || 0)], [lang === "sw" ? `Pesa zilizorejeshwa na mteja (${summary.cashRefundRecoveryCount || 0})` : `Recovered customer refunds (${summary.cashRefundRecoveryCount || 0})`, summary.cashRefundRecoveries || 0], [lang === "sw" ? `Matumizi ya taslimu (${summary.expenseCount || 0})` : `Cash expenses (${summary.expenseCount || 0})`, -(summary.cashExpenses || 0)], [lang === "sw" ? `Manunuzi ya stock/grocery (${summary.stockReceiptCount || 0})` : `Stock paid at receipt (${summary.stockReceiptCount || 0})`, -(summary.inventoryCashOut || 0)], [lang === "sw" ? `Marekebisho ya malipo ya risiti (${summary.receiptPaymentCorrectionCount || 0})` : `Receipt payment corrections (${summary.receiptPaymentCorrectionCount || 0})`, -(summary.receiptPaymentCorrectionCashOut || 0)], [lang === "sw" ? `Malipo ya supplier (${summary.supplierPaymentCount || 0})` : `Supplier settlements (${summary.supplierPaymentCount || 0})`, -(summary.supplierCashOut || 0)], [lang === "sw" ? `Rejesho la supplier (${summary.supplierRefundCount || 0})` : `Supplier refunds received (${summary.supplierRefundsReceived || 0})`, summary.supplierRefundsReceived || 0], [lang === "sw" ? `Gharama za kupika (${summary.cookingCostCount || 0})` : `Cooking costs (${summary.cookingCostCount || 0})`, -(summary.cookingCashOut || 0)], [lang === "sw" ? `Gharama za uzalishaji wa shamba (${summary.farmProductionCostCount || 0})` : `Farm production costs (${summary.farmProductionCostCount || 0})`, -(summary.farmCashOut || 0)]];
  return <div className={`mt-4 grid gap-2 ${compact ? "sm:grid-cols-2" : "sm:grid-cols-4"}`}>{rows.map(([label, value]) => <div key={String(label)} className="border border-gray-100 bg-gray-50 p-3"><p className="text-xs text-gray-500">{label}</p><p className={`mt-1 text-sm font-bold ${Number(value) < 0 ? "text-red-700" : "text-gray-950"}`}>{Number(value) < 0 ? "-" : ""}{formatTZS(Math.abs(Number(value)))}</p></div>)}<div className="border border-brand-200 bg-brand-50 p-3"><p className="text-xs text-brand-700">{lang === "sw" ? "Pesa inayotarajiwa" : "Expected cash"}</p><p className="mt-1 text-sm font-bold text-brand-950">{formatTZS(summary.expectedCash)}</p></div></div>;
}
