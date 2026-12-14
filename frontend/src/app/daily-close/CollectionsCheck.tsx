"use client";

import { useRef, useState } from "react";
import { api, formatTZS } from "@/lib/api";

type Row = { method: string; net: number; count: number; missing: number; duplicates: number };
type Review = {
  id: string; recordedAt: string; approvedAt: string | null; note: string; stale: boolean; canApprove: boolean;
  methods: (Row & { actual: number; difference: number })[];
};
type Summary = { day: string; methods: Row[]; revision?: string; reviews?: Review[] };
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
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const retry = useRef<{ body: string; key: string } | null>(null);
  const complete = summary?.methods.every(row => parseAmount(actual[row.method]) !== null);
  const mismatch = summary?.methods.some(row => parseAmount(actual[row.method]) !== row.net);

  async function record(id?: string) {
    if (!summary?.revision || loading) return;
    setLoading(true);
    setMessage("");
    try {
      if (id) {
        await api.post("/cash-sessions/collections/" + id + "/approve", {}, sw ? "sw" : "en");
      } else {
        const details = {
          day, revision: summary.revision, note: note.trim(),
          actual: Object.fromEntries(summary.methods.map(row => [row.method, parseAmount(actual[row.method])])),
        };
        const body = JSON.stringify(details);
        if (body !== retry.current?.body) retry.current = { body, key: crypto.randomUUID() };
        await api.post("/cash-sessions/collections", { ...details, requestKey: retry.current.key }, sw ? "sw" : "en");
        retry.current = null;
        setNote("");
        setActual({});
      }
      setMessage(sw ? "Imehifadhiwa." : "Saved.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); }
    finally { setLoading(false); }
  }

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
      ? "Jumla ya malipo ya wateja baada ya marejesho kwa siku nzima Tanzania. Usijumuishe salio la kuanzia au matumizi. Hifadhi ukaguzi au pakua CSV kabla ya kuondoka."
      : "Compare full-day customer payments after refunds in Tanzania time. Exclude opening cash and expenses. Save a comparison or download a CSV before leaving. Enter 0 for unused channels."}</p>
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="min-w-0 rounded border p-2" aria-label={sw ? "Tarehe ya makusanyo" : "Collections date"} max={today} value={day} disabled={loading}
        onChange={(event) => { setDay(event.target.value); setActual({}); setNote(""); setMessage(""); setSummary(null); setError(false); }} />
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
            disabled={loading} value={actual[row.method] ?? ""} onChange={(event) => setActual({ ...actual, [row.method]: event.target.value })} />
        </label>
        <span className={value === row.net ? "text-green-800" : "text-amber-900"}>{value === null
          ? (actual[row.method] ? (sw ? "Weka namba kamili" : "Enter whole TZS") : "—")
          : value === row.net ? (sw ? "Sawa" : "Matched") : (sw ? "Tofauti " : "Difference ") + formatTZS(value - row.net)}</span>
        {(row.missing > 0 || row.duplicates > 0) && <p className="col-span-full text-xs text-amber-900">{sw
          ? `Rejea zinazokosekana ${row.missing} · Zilizojirudia ${row.duplicates}`
          : `Missing references ${row.missing} · Repeated references ${row.duplicates}`}</p>}
      </div>;
    })}
    {message && <p role="status" className="my-2 text-sm font-semibold">{message}</p>}
    {summary?.revision && <div className="mt-3 space-y-3 border-t pt-3 text-sm">
      <label className="block">{sw ? "Maelezo ya tofauti" : "Explanation of differences"}
        <textarea className="mt-1 block w-full rounded-lg border p-2" maxLength={500} rows={2} value={note}
          disabled={loading} onChange={event => setNote(event.target.value)} />
      </label>
      <button type="button" className="rounded-lg bg-brand-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
        disabled={loading || !complete || (mismatch && !note.trim())} onClick={() => void record()}>
        {sw ? "Hifadhi ulinganisho" : "Save comparison"}
      </button>
      {!complete && <p>{sw ? "Weka kiasi kwa kila njia. Tumia 0 ikiwa haikutumika." : "Enter an amount for every channel, including 0 for unused channels."}</p>}
      {complete && mismatch && !note.trim() && <p>{sw ? "Eleza tofauti kabla ya kuhifadhi." : "Explain the differences before saving."}</p>}
      {Boolean(summary.reviews?.length) && <h3 className="font-bold">{sw ? "Ulinganisho uliohifadhiwa" : "Saved comparisons"}</h3>}
      {summary.reviews?.map(review => <details key={review.id} className="rounded-lg bg-gray-50 p-3">
        <summary className="cursor-pointer font-medium">
          {new Date(review.recordedAt).toLocaleString(sw ? "sw-TZ" : "en-GB", { timeZone: "Africa/Dar_es_Salaam" })} · {
            review.approvedAt ? (sw ? "Imeidhinishwa" : "Signed off") : (sw ? "Imerekodiwa" : "Recorded")}
          {review.stale && <span className="text-amber-800"> · {sw ? "Jumla zimebadilika" : "Totals changed"}</span>}
        </summary>
        {review.methods.map(row => <p key={row.method} className="mt-2">
          <strong>{labels[row.method] || row.method}</strong> · {sw ? "Mfumo" : "Expected"} {formatTZS(row.net)}
          {" · "}{sw ? "Halisi" : "Actual"} {formatTZS(row.actual)} · {sw ? "Tofauti" : "Difference"} {formatTZS(row.difference)}
        </p>)}
        {review.note && <p className="mt-2 break-words">{review.note}</p>}
        {review.canApprove && <button type="button" className="mt-2 rounded-lg border border-brand-600 px-3 font-semibold text-brand-800"
          disabled={loading} onClick={() => void record(review.id)}>{sw ? "Thibitisha ulinganisho" : "Sign off comparison"}</button>}
      </details>)}
    </div>}
    {summary && <button type="button" onClick={download} disabled={Object.values(actual).some((v) => v && parseAmount(v) === null)}
      className="mt-2 rounded border px-3 py-2 text-sm font-semibold text-brand-800 disabled:opacity-50">{sw ? "Pakua CSV" : "Download CSV"}</button>}
  </details>;
}
