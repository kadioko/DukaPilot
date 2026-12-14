"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, createApiRequestId, formatTZS } from "@/lib/api";
import { useLang } from "@/lib/i18n";

type Account = { code: string; type: string; debitBalance: number; creditBalance: number };
type Entry = { id: string; day: string; debit: string; credit: string; memo: string; amount: number;
  sourceType?: string; sourceId?: string; reversalOfId?: string; reversal?: { day: string } };
type Books = { shopId: string; automaticBooksFrom?: string; accounts: Account[]; entries: Entry[]; assets: number; liabilities: number; equity: number;
  profit: number; debitTotal: number; creditTotal: number; more: boolean; closedThrough?: string };
const names: Record<string, [string, string]> = {
  CASH: ["Cash", "Taslimu"], BANK: ["Bank", "Benki"], MOBILE: ["Mobile money", "Pesa za simu"],
  RECEIVABLES: ["Receivables", "Madeni ya wateja"], INVENTORY: ["Inventory", "Bidhaa"],
  EQUIPMENT: ["Equipment", "Vifaa"], PAYABLES: ["Supplier payables", "Madeni ya wasambazaji"],
  DEPOSITS: ["Customer deposits", "Malipo ya awali ya wateja"],
  LOANS: ["Loans", "Mikopo"], TAX_DUE: ["Tax payable", "Kodi inayodaiwa"], CAPITAL: ["Owner capital", "Mtaji"],
  DRAWINGS: ["Owner drawings", "Fedha alizochukua mmiliki"], RETAINED: ["Retained earnings", "Faida iliyobaki"],
  SALES: ["Sales", "Mauzo"], OTHER_INCOME: ["Other income", "Mapato mengine"],
  COST_OF_SALES: ["Cost of sales", "Gharama za mauzo"], EXPENSES: ["Expenses", "Matumizi"],
  ASSET: ["Assets", "Mali"], LIABILITY: ["Liabilities", "Madeni"], EQUITY: ["Equity", "Mtaji halisi"],
};
const input = "mt-1 block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base";
const panel = "rounded-xl border border-gray-200 bg-white p-4";
const action = "rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
const money = (n: number) => n ? formatTZS(n) : "—";

export default function BooksPage() {
  const lang = useLang();
  const sw = lang === "sw";
  const name = (code: string) => names[code]?.[sw ? 1 : 0] || code;
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const [account, setAccount] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [books, setBooks] = useState<Books>();
  const [debit, setDebit] = useState("");
  const [credit, setCredit] = useState("");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const retry = useRef<{ body: string; key: string } | null>(null);
  const locked = books?.closedThrough?.slice(0, 10);
  const closed = Boolean(locked && day <= locked);

  useEffect(() => {
    let active = true;
    setBooks(undefined);
    setError("");
    if (!day || day > today) return;
    const params = new URLSearchParams({ day, account, page: String(page) });
    api.get<Books>("/journal?" + params, lang)
      .then(data => { if (active) setBooks(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); });
    return () => { active = false; };
  }, [day, today, account, page, refresh, lang, sw]);

  async function submit(mode: "post" | "close" | "reverse" | "enable", entry?: Entry) {
    if (mode === "enable" && !window.confirm(sw
      ? "Umehakiki salio la mwanzo na kusawazisha mauzo ya nje ya mtandao? Washa kwa tawi hili kuanzia sasa? Huwezi kuzima hapa."
      : "Have you verified opening balances and synced offline sales? Start automatic posting for this branch now? You cannot turn it off here.")) return;
    if (!books || busy || closed) return;
    if (mode === "close" && !window.confirm(sw ? "Kufunga hadi " + day + " kutazuia mabadiliko kwa kudumu. Endelea?" :
      "Permanently lock journal entries through " + day + "? This cannot be undone.")) return;
    const reason = entry ? window.prompt(sw ? "Sababu ya kutengua " + entry.memo : "Reason for reversing " + entry.memo)?.trim() : "";
    if (entry && !reason) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (mode === "enable") {
        await api.post("/journal/enable", { confirm: true, shopId: books?.shopId }, lang);
      } else if (mode === "close") {
        await api.post("/journal/close", { day, confirm: true }, lang);
      } else {
        const details = entry ? { day, reversalOfId: entry.id, memo: reason }
          : { day, debit, credit, amount: Number(amount), memo: memo.trim() };
        const body = JSON.stringify(details);
        if (body !== retry.current?.body) retry.current = { body, key: createApiRequestId() };
        await api.post("/journal", { ...details, requestKey: retry.current.key }, lang);
        retry.current = null;
        if (!entry) { setAmount(""); setMemo(""); }
      }
      setSuccess(sw ? "Imehifadhiwa." : "Saved.");
      setPage(1);
      setRefresh(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); }
    finally { setBusy(false); }
  }

  const options = books?.accounts.map(a => <option key={a.code} value={a.code}>{name(a.code)}</option>);
  return <AppShell><main className="mx-auto max-w-4xl space-y-4 pb-24 text-sm text-gray-900">
    <Link href="/daily-close" className="font-semibold text-brand-800">← {sw ? "Funga siku" : "Daily Close"}</Link>
    <h1 className="text-2xl font-bold">{sw ? "Vitabu vya hesabu" : "Accounting books"}</h1>
    {books && <section className="space-y-2 rounded-xl bg-amber-50 p-3 text-amber-950">
      <h2 className="font-bold">{books.automaticBooksFrom
        ? (sw ? "Uandikaji wa moja kwa moja tangu " : "Automatic posting since ") +
          new Date(books.automaticBooksFrom).toLocaleString(sw ? "sw-TZ" : "en-GB", { timeZone: "Africa/Dar_es_Salaam" }) + " EAT"
        : (sw ? "Rekodi za mkono pekee" : "Manual entries only")}</h2>
      <p>{sw
        ? "Ukianza, mauzo mapya, manunuzi ya stoo, matumizi na malipo ya madeni yataandikwa kwa tawi hili. Usiyaandike tena. Salio la mwanzo, historia na pochi haviingii moja kwa moja."
        : "Once enabled, new sales, stock receipts, expenses and debt payments post for this branch. Do not enter them twice. Opening balances, past activity and wallet transfers stay manual."}</p>
      {!books.automaticBooksFrom && books.shopId && <details>
        <summary className="cursor-pointer font-semibold underline">{sw ? "Sanidi uandikaji" : "Set up automatic posting"}</summary>
        <p className="my-2">{sw ? "Kagua fedha, stoo, madeni na malipo ya awali. Sawazisha vifaa vyote kwanza." :
          "Check cash, bank, mobile money, inventory, receivables, supplier balances and customer deposits. Sync every device first."}</p>
        <button className={action} disabled={busy} onClick={() => void submit("enable")}>
          {sw ? "Washa kwa tawi hili" : "Enable for this branch"}
        </button>
      </details>}
    </section>}
    <div className="flex flex-wrap items-end gap-3">
      <label>{sw ? "Tarehe ya taarifa na rekodi" : "Report and posting date"}
        <input type="date" className={input} value={day} max={today} disabled={busy}
          onChange={e => { setBooks(undefined); setDay(e.target.value); setPage(1); setSuccess(""); }} />
      </label>
      <button className="rounded-lg border px-3" disabled={busy} onClick={() => setRefresh(n => n + 1)}>{sw ? "Pakia tena" : "Refresh"}</button>
      {locked && <span>{sw ? "Imefungwa hadi" : "Locked through"} {locked}</span>}
    </div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {success && <p role="status" className="text-green-800">{success}</p>}
    {books && <>
      <section className={panel}>
        <h2 className="text-lg font-semibold">{sw ? "Taarifa ya hali ya kifedha" : "Balance sheet"} · {day}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {(["ASSET", "LIABILITY", "EQUITY"] as const).map((type, i) => <div key={type} className="rounded-xl bg-gray-50 p-3">
            <p>{name(type)}</p>
            <strong className="text-lg">{formatTZS([books.assets, books.liabilities, books.equity][i])}</strong>
            {books.accounts.filter(a => a.type === type && (a.debitBalance || a.creditBalance)).map(a =>
              <p key={a.code} className="mt-1 text-xs">{name(a.code)} · {formatTZS((a.debitBalance - a.creditBalance) * (i ? -1 : 1))}</p>)}
            {i === 2 && <p className="mt-1 text-xs">{sw ? "Faida halisi hadi leo" : "Cumulative net income"} · {formatTZS(books.profit)}</p>}
          </div>)}
        </div>
      </section>
      {!closed && <details className={panel}>
        <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Ongeza rekodi" : "New journal entry"}</summary>
        <form onSubmit={event => { event.preventDefault(); void submit("post"); }} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>{sw ? "Debiti" : "Debit account"}<select className={input} value={debit} required onChange={e => setDebit(e.target.value)}><option value="">—</option>{options}</select></label>
          <label>{sw ? "Krediti" : "Credit account"}<select className={input} value={credit} required onChange={e => setCredit(e.target.value)}><option value="">—</option>{options}</select></label>
          <label>{sw ? "Kiasi" : "Amount"} (TZS)<CurrencyInput className={input} value={amount} onChange={setAmount} required /></label>
          <label>{sw ? "Maelezo" : "Memo"}<input className={input} required maxLength={300} value={memo} onChange={e => setMemo(e.target.value)} /></label>
          <button className={action} disabled={busy || !debit || !credit || debit === credit || !memo.trim() || !(Number(amount) > 0 && Number(amount) <= 2147483647)}>{sw ? "Hifadhi" : "Post entry"} · {day}</button>
        </form>
      </details>}
      <section className={panel}>
        <h2 className="text-lg font-semibold">{sw ? "Mizania ya majaribio" : "Trial balance"}</h2>
        <div className="overflow-x-auto"><table className="mt-2 w-full text-right tabular-nums">
          <thead><tr><th className="text-left">{sw ? "Akaunti" : "Account"}</th><th>{sw ? "Debiti" : "Debit"}</th><th>{sw ? "Krediti" : "Credit"}</th></tr></thead>
          <tbody>{books.accounts.filter(a => a.debitBalance || a.creditBalance).map(a => <tr key={a.code} className="border-t">
            <td className="py-2 text-left">{name(a.code)}</td><td>{money(a.debitBalance)}</td><td>{money(a.creditBalance)}</td>
          </tr>)}</tbody>
          <tfoot className="border-t font-semibold"><tr><td className="py-2 text-left">{sw ? "Jumla" : "Total"}</td><td>{formatTZS(books.debitTotal)}</td><td>{formatTZS(books.creditTotal)}</td></tr></tfoot>
        </table></div>
      </section>
      <section className={panel}>
        <h2 className="text-lg font-semibold">{sw ? "Leja kuu" : "General ledger"}</h2>
        <select aria-label={sw ? "Chuja akaunti" : "Filter ledger account"} value={account} className={input} disabled={busy}
          onChange={e => { setAccount(e.target.value); setPage(1); }}><option value="">{sw ? "Akaunti zote" : "All accounts"}</option>{options}</select>
        {!books.entries.length && <p className="mt-4 text-gray-600">{sw ? "Hakuna rekodi." : "No entries through this date."}</p>}
        {books.entries.map(row => <article key={row.id} className="mt-3 space-y-1 break-words border-t pt-3">
          <p>{row.day.slice(0, 10)} · <strong>{formatTZS(row.amount)}</strong> · {row.memo}</p>
          <p>{sw ? "Debiti" : "Debit"} {name(row.debit)} · {sw ? "Krediti" : "Credit"} {name(row.credit)}</p>
          {row.sourceType ? <p className="break-all text-xs text-gray-600">
            {sw ? "Rekebisha kwenye muamala asili" : "Correct at the original transaction"} · {row.sourceId}
          </p> : row.reversalOfId ? <p>{sw ? "Imetengua" : "Reversal of"} #{row.reversalOfId.slice(-6)}</p>
            : row.reversal ? <p>{sw ? "Imetenguliwa" : "Reversed"} · {row.reversal.day.slice(0, 10)}</p>
            : !closed && <button className="font-semibold text-brand-800 underline" disabled={busy} onClick={() => void submit("reverse", row)}>
              {sw ? "Tengua" : "Reverse on"} {day}</button>}
        </article>)}
        {(page > 1 || books.more) && <div className="mt-3 flex justify-between">
          <button disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>{sw ? "Nyuma" : "Previous"}</button>
          <button disabled={!books.more || busy} onClick={() => setPage(page + 1)}>{sw ? "Mbele" : "Next"}</button>
        </div>}
      </section>
      {!closed && day < today && <button disabled={busy} className="rounded-lg border border-red-300 px-3 text-red-800" onClick={() => void submit("close")}>
        {sw ? "Funga leja hadi" : "Lock journal through"} {day}
      </button>}
    </>}
  </main></AppShell>;
}
