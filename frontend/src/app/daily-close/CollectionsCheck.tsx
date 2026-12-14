"use client";

import { useState } from "react";
import { api, formatTZS } from "@/lib/api";

type Row = { method: string; net: number; count: number; missing: number; duplicates: number };
type Summary = { day: string; methods: Row[] };
const labels: Record<string, string> = { MPESA: "M-Pesa", TIGOPESA: "Tigo Pesa", AIRTEL_MONEY: "Airtel Money", HALOPESA: "HaloPesa" };

function parseAmount(text?: string) {
  if (!text || !/^-?\d{1,13}$/.test(text.trim())) return null;
  return Number(text);
}

export default function CollectionsCheck({ sw }: { sw: boolean }) {
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [actual, setActual] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    setLoading(true);
    setError(false);
    setSummary(null);
    try {
      const data = await api.get<Summary>("/cash-sessions/collections?day=" + encodeURIComponent(day), sw ? "sw" : "en");
      if (!data.methods || data.day !== day) throw new Error();
      setSummary(data);
    } catch { setError(true); } finally { setLoading(false); }
  }

  function download() {
    if (!summary) return;
    const rows = summary.methods.map((row) => {
      const value = parseAmount(actual[row.method]);
      return [summary.day, row.method, row.net, value ?? "", value === null ? "" : value - row.net, row.count, row.missing, row.duplicates].join(",");
    });
    const file = new Blob([["day,method,recorded_tzs,actual_tzs,difference_tzs,entries,missing_refs,repeated_refs", ...rows].join("\r\n")], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "collections-" + summary.day + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return <details className="rounded-xl border border-gray-200 bg-white p-4">
    <summary className="cursor-pointer font-bold text-brand-800">{sw ? "Linganisha makusanyo ya tawi" : "Compare branch collections"}</summary>
    <p className="my-3 text-sm text-gray-600">{sw
      ? "Jumla ya malipo ya wateja baada ya marejesho kwa siku nzima Tanzania. Usijumuishe salio la kuanzia au matumizi. Pakua CSV kabla ya kuondoka."
      : "Compare full-day customer payments after refunds in Tanzania time. Exclude opening cash and expenses. Entries stay on this page until you leave or change dates. Download a CSV to keep them."}</p>
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="min-w-0 rounded border p-2" aria-label={sw ? "Tarehe ya makusanyo" : "Collections date"} max={today} value={day} disabled={loading}
        onChange={(event) => { setDay(event.target.value); setActual({}); setSummary(null); setError(false); }} />
      <button type="button" className="rounded bg-brand-700 px-4 py-2 text-sm font-bold text-white" disabled={loading || !day || day > today} onClick={load}>
        {loading ? "…" : sw ? "Onyesha makusanyo" : "Load collections"}
      </button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{sw ? "Imeshindikana kupakia. Jaribu tena." : "Could not load collections. Try again."}</p>}
    {summary?.methods.map((row) => {
      const value = parseAmount(actual[row.method]);
      const label = labels[row.method] || (row.method === "CASH" ? (sw ? "Taslimu" : "Cash") : (sw ? "Benki" : "Bank"));
      return <div key={row.method} className="mt-3 grid grid-cols-2 items-center gap-2 border-t py-2 text-sm sm:grid-cols-3">
        <div><strong>{label}</strong><p>{formatTZS(row.net)} · {row.count} {sw ? "rekodi" : "entries"}</p></div>
        <label className="grid gap-1 text-xs text-gray-600">{label} · {sw ? "Halisi" : "Actual"} (TZS)
          <input className="min-w-0 rounded border px-2 py-2 text-base" type="text" inputMode="text" placeholder="—" maxLength={14}
            value={actual[row.method] ?? ""} onChange={(event) => setActual({ ...actual, [row.method]: event.target.value })} />
        </label>
        <span className={value === row.net ? "text-green-800" : "text-amber-900"}>{value === null
          ? (actual[row.method] ? (sw ? "Weka namba kamili" : "Enter whole TZS") : "—")
          : value === row.net ? (sw ? "Sawa" : "Matched") : (sw ? "Tofauti " : "Difference ") + formatTZS(value - row.net)}</span>
        {(row.missing > 0 || row.duplicates > 0) && <p className="col-span-full text-xs text-amber-900">{sw
          ? `Rejea zinazokosekana ${row.missing} · Zilizojirudia ${row.duplicates}`
          : `Missing references ${row.missing} · Repeated references ${row.duplicates}`}</p>}
      </div>;
    })}
    {summary && <button type="button" onClick={download} disabled={Object.values(actual).some((v) => v && parseAmount(v) === null)}
      className="mt-2 rounded border px-3 py-2 text-sm font-semibold text-brand-800 disabled:opacity-50">{sw ? "Pakua CSV" : "Download CSV"}</button>}
  </details>;
}
