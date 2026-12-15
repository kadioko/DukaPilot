"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { api, formatTZS } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { coverage, statementRows, type Statement } from "./statementRows";

const input = "mt-1 block w-full min-w-0 rounded-lg border border-gray-300 bg-white p-2 text-base text-gray-900";
const button = "rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50";

export default function StatementsPage() {
  const lang = useLang();
  const sw = lang === "sw";
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [through, setThrough] = useState(today);
  const [combined, setCombined] = useState(false);
  const [data, setData] = useState<Statement>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const valid = Boolean(from && through && from <= through && through <= today);

  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    setExportError("");
    if (!valid) return;
    const params = new URLSearchParams({ from, through, scope: combined ? "all" : "branch" });
    api.get<Statement>("/journal/statements?" + params, lang)
      .then(result => { if (active) setData(result); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); });
    return () => { active = false; };
  }, [from, through, combined, valid, refresh, lang, sw]);

  async function save(kind: "pdf" | "xlsx") {
    if (!data || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const { download } = await import("./export");
      await download(data, sw, kind);
    } catch { setExportError(sw ? "Imeshindikana kupakua faili. Jaribu tena." : "Could not download the file. Try again."); }
    finally { setExporting(false); }
  }

  const ready = valid && data && data.from === from && data.through === through && data.combined === combined;
  const differences = data?.differences;
  const mismatch = Boolean(differences?.payables || differences?.receivables);

  return <AppShell><main className="mx-auto max-w-5xl space-y-4 pb-24 text-sm text-gray-900">
    <Link href="/daily-close/books" className="font-semibold text-brand-800">← {sw ? "Vitabu vya hesabu" : "Accounting books"}</Link>
    <h1 className="text-2xl font-bold">{sw ? "Taarifa za fedha" : "Financial statements"}</h1>
    <div className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="min-w-0">{sw ? "Kuanzia" : "From"}<input type="date" value={from} max={through || today} onChange={e => setFrom(e.target.value)} className={input} /></label>
      <label className="min-w-0">{sw ? "Hadi" : "Through"}<input type="date" value={through} max={today} min={from} onChange={e => setThrough(e.target.value)} className={input} /></label>
      <button onClick={() => setRefresh(n => n + 1)} className={button}>{sw ? "Pakia tena" : "Refresh"}</button>
      {(combined || data?.canCombine) && <label className="flex items-center gap-2 sm:col-span-3"><input type="checkbox" checked={combined}
        onChange={e => setCombined(e.target.checked)} />{sw ? "Jumlisha matawi yote hai" : "Combine all active branches"}</label>}
    </div>
    {!valid ? <p role="alert">{sw ? "Chagua tarehe sahihi hadi leo." : "Choose a valid date range through today."}</p>
      : error ? <p role="alert" className="text-red-800">{error}</p>
      : !ready ? <p role="status">{sw ? "Inapakia…" : "Loading statements…"}</p> : <>
      <div className="rounded-xl bg-brand-800 p-4 text-white">
        <h2 className="break-words text-lg font-semibold">{data.name}{combined && (sw ? " · Matawi yote hai" : " · All active branches")}</h2>
        <p className="text-xs">{from} – {through} · EAT</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[[sw ? "Faida halisi" : "Net profit", data.income.profit], [sw ? "Salio la mwisho" : "Closing funds", data.cash.closing],
            [sw ? "Madeni ya wateja yaliyochelewa leo" : "Customers overdue today", data.aging.customer.overdue]].map(([label, value]) =>
            <div key={label}><p className="text-xs">{label}</p><strong className="break-words text-xl">{formatTZS(Number(value))}</strong></div>)}
        </div>
      </div>
      <div className="space-y-2">
        {coverage(data, sw).map((text, i) => <p className="break-words" key={i}>{text}</p>)}
        <p className="text-xs text-gray-600">{sw ? "Taarifa hutumia rekodi za leja. Hakiki vipindi vya kabla ya uandikaji wa moja kwa moja." :
          "Statements use recorded journal entries. Check coverage for periods before automatic posting started."}</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={exporting} onClick={() => save("pdf")}>{sw ? "Pakua PDF" : "Download PDF"}</button>
          <button className={button} disabled={exporting} onClick={() => save("xlsx")}>{sw ? "Pakua Excel" : "Download Excel"}</button>
        </div>
        {exportError && <p role="alert" className="text-red-800">{exportError}</p>}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">{statementRows(data, sw).map(section =>
        <section key={section.title} className="min-w-0 rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          {section.note && <p className="my-2 text-xs text-gray-600">{section.note}</p>}
          <table className="mt-2 w-full table-fixed text-left text-xs tabular-nums sm:text-sm">
            <thead><tr><th className="w-[38%] py-2 font-medium text-gray-600">{section.columns ? "TZS" : sw ? "Kipengele" : "Item"}</th>
              {(section.columns || ["TZS"]).map(label => <th key={label} className="text-right font-medium text-gray-600">{label}</th>)}</tr></thead>
            <tbody>{section.rows.map(([label, amount, second], i) => <tr key={label}
              className={i === section.rows.length - 1 ? "border-t border-gray-300 bg-gray-50 font-bold" : "border-t border-gray-100"}>
              <th scope="row" className="py-2 font-normal">{label}</th>
              <td className="break-words py-2 pl-1 text-right">{amount.toLocaleString("en-GB")}</td>
              {second !== undefined && <td className="break-words py-2 pl-1 text-right">{second.toLocaleString("en-GB")}</td>}
            </tr>)}</tbody>
          </table>
        </section>)}</div>
      {mismatch && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-950">
        {sw ? "Kuna tofauti kati ya leja na madeni. Hakiki kabla ya kufunga kipindi." : "Outstanding balances differ from the journal. Investigate before locking the period."}</p>}
    </>}
  </main></AppShell>;
}
