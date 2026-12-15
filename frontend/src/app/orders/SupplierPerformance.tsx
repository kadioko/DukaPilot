"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";

type Supplier = {
  id: string; name: string; orders: number; delivered: number; cancelled: number;
  measured: number; averageFirstReceiptDays: number | null; receipts: number; receivedValue: string;
};
type Results = { suppliers: Supplier[]; more: boolean };
const dateClass = "mt-1 block w-full rounded-lg border border-gray-300 bg-white p-2 text-base";
const button = "min-h-10 rounded-lg border border-gray-300 px-3 font-semibold text-brand-800 disabled:opacity-40";

export default function SupplierPerformance() {
  const lang = useLang();
  const sw = lang === "sw";
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [through, setThrough] = useState(today);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<Results>();
  const [error, setError] = useState("");
  const valid = Boolean(from && through && from <= through && through <= today && Date.parse(through) - Date.parse(from) <= 365 * 86400000);

  useEffect(() => {
    if (!open || !valid) return;
    let active = true;
    const params = new URLSearchParams({ from, through, page: String(page) });
    api.get<Results>("/orders/supplier-performance?" + params, lang)
      .then(response => { if (active) setResult(response); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Imeshindikana kupakia." : "Could not load supplier performance.")); });
    return () => { active = false; };
  }, [open, valid, from, through, page, reload, lang, sw]);

  function clear() {
    setError("");
    setResult(undefined);
  }

  return <details className="mb-4 space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Utendaji wa wasambazaji" : "Supplier performance"}</summary>
    <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <label className="min-w-0">{sw ? "Kuanzia" : "From"}<input type="date" className={dateClass} value={from} max={through || today}
        onChange={event => { clear(); setPage(1); setFrom(event.target.value); }} /></label>
      <label className="min-w-0">{sw ? "Hadi" : "Through"}<input type="date" className={dateClass} value={through} max={today} min={from}
        onChange={event => { clear(); setPage(1); setThrough(event.target.value); }} /></label>
      <button type="button" className={button} disabled={!valid} onClick={() => { clear(); setReload(n => n + 1); }}>
        {sw ? "Pakia tena" : "Refresh performance"}</button>
    </div>
    <p className="text-xs leading-5 text-gray-600">{sw
      ? "Oda zinaonyesha hali ya sasa. Wastani unatokana na oda zenye risiti halali kabla ya mwisho wa kipindi. Thamani ya mapokezi inajumuisha gharama za kufikisha bidhaa."
      : "Orders show their current status. Average time to first receipt uses orders with a valid receipt by the end date. Received value includes landed costs."}</p>
    {!valid && <p role="alert">{sw ? "Chagua kipindi cha siku 1 hadi 366." : "Choose a date range of 1 to 366 days."}</p>}
    {open && valid && (error ? <p role="alert" className="text-red-800">{error}</p>
      : !result ? <p role="status">{sw ? "Inapakia…" : "Loading supplier performance…"}</p>
      : result.suppliers.length === 0 ? <p>{sw ? "Hakuna oda au mapokezi katika kipindi hiki." : "No orders or receipts in this period."}</p>
      : <ul className="divide-y divide-gray-200">{result.suppliers.map(row =>
        <li key={row.id} className="space-y-2 py-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-semibold text-gray-900">{row.name}</h3>
            <strong className="text-brand-800">TZS {BigInt(row.receivedValue).toLocaleString("en-TZ")}</strong>
          </div>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[[sw ? "Oda" : "Orders", row.orders], [sw ? "Zimepokelewa kikamilifu" : "Fully received", row.delivered],
              [sw ? "Zilizoghairiwa" : "Cancelled", row.cancelled], [sw ? "Risiti" : "Receipts", row.receipts],
              [sw ? "Siku hadi risiti ya kwanza" : "Days to first receipt", row.averageFirstReceiptDays === null
                ? "—" : row.averageFirstReceiptDays.toLocaleString("en-TZ") + " (" + row.measured + ")"]].map(([label, value]) =>
              <div key={label}><dt className="text-xs text-gray-600">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
          </dl>
        </li>)}</ul>)}
    {result && (page > 1 || result.more) && <div className="flex justify-between gap-2">
      <button type="button" className={button} disabled={page === 1} onClick={() => { clear(); setPage(n => n - 1); }}>{sw ? "Nyuma" : "Previous suppliers"}</button>
      <button type="button" className={button} disabled={!result.more} onClick={() => { clear(); setPage(n => n + 1); }}>{sw ? "Mbele" : "Next suppliers"}</button>
    </div>}
  </details>;
}
