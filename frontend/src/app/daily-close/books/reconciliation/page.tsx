"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { api, createApiRequestId, formatTZS } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { accountName } from "../accounts";

type Entry = { id: string; day: string; debit: string; credit: string; amount: number; memo: string };
type Line = { id: string; day: string; reference: string; description: string; amount: number; status: string };
type Suggestion = { entries: Entry[]; reference: string | null; exactReference: boolean };
type Detail = { line: Line & { matches: { entry: Entry }[]; events: { action: string; at: string; reason?: string; day?: string }[] }; suggestions: Suggestion[] };
type Summary = { lines: Line[]; more: boolean; states: { status: string; _count: number; _sum: { amount: number } }[];
  bookBalance: number; unmatchedBookCount: number; unmatchedBookNet: number; suspenseCount: number; bookRows: Entry[]; booksMore: boolean };
const panel = "space-y-3 rounded-xl border border-gray-200 bg-white p-4";
const input = "mt-1 block w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-base";
const button = "rounded-lg border border-gray-300 px-3 py-2 font-semibold text-brand-800 disabled:opacity-45";
const primary = "rounded-lg bg-brand-700 px-3 py-2 font-semibold text-white disabled:opacity-45";
const categories = ["CASH", "EQUIPMENT", "LOANS", "CAPITAL", "DRAWINGS", "OTHER_INCOME", "EXPENSES", "TAX_DUE"];
const path = "/journal/reconciliation";

export default function Reconciliation() {
  const lang = useLang();
  const sw = lang === "sw";
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [account, setAccount] = useState("BANK");
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [through, setThrough] = useState(today);
  const [status, setStatus] = useState("OPEN");
  const [closingText, setClosingText] = useState("");
  const [page, setPage] = useState(1);
  const [bookPage, setBookPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [summary, setSummary] = useState<Summary>();
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<Detail>();
  const [file, setFile] = useState<File>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [postingDay, setPostingDay] = useState(today);
  const [category, setCategory] = useState("");
  const duplicate = useRef<{ body: string; key: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const valid = Boolean(from && through && from <= through && through <= today);
  const labels: Record<string, string> = sw
    ? { OPEN: "Wazi", MATCHED: "Zimelinganishwa", SUSPENSE: "Zinasubiri ufafanuzi", CLEARED: "Zimeainishwa", EXCLUDED: "Zimeondolewa", ALL: "Zote" }
    : { OPEN: "Open", MATCHED: "Matched", SUSPENSE: "In suspense", CLEARED: "Cleared", EXCLUDED: "Excluded", ALL: "All lines" };

  useEffect(() => {
    let active = true;
    if (!valid) return;
    setSummary(undefined); setError("");
    api.get<Summary>(path + "?" + new URLSearchParams({ account, from, through, status, page: String(page), bookPage: String(bookPage) }), lang)
      .then(data => { if (active) setSummary(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Try again.")); });
    return () => { active = false; };
  }, [account, from, through, status, page, bookPage, reload, valid, lang, sw]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setDetail(undefined); setDetailError("");
    api.get<Detail>(path + "/" + selected, lang)
      .then(data => { if (active) setDetail(data); })
      .catch(e => { if (active) setDetailError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Try again.")); });
    return () => { active = false; };
  }, [selected, reload, lang, sw]);

  function reset() {
    setSelected(""); setPage(1); setBookPage(1); setNotice(""); setClosingText("");
  }

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true); setNotice(""); setError("");
    try {
      if (file.size > 500000) throw new Error(sw ? "Chagua CSV ndogo kuliko KB 500." : "Choose a CSV file smaller than 500 KB.");
      const data = await api.post<{ added: number; repeated: number }>(path + "/import", { account, csv: await file.text() }, lang);
      setNotice(sw ? `Zimeongezwa ${data.added} · zilizorudiwa ${data.repeated}` : `Imported ${data.added} · skipped ${data.repeated} repeated lines`);
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = "";
      setPage(1); setReload(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Try again.")); }
    finally { setBusy(false); }
  }

  function select(line: Line) {
    setSelected(line.id); setDetailError(""); setReason(""); setCategory(""); setPostingDay(today);
    setDetail(undefined);
    if (selected === line.id) setReload(n => n + 1);
  }

  async function act(action: string, entryIds?: string[]) {
    if (!detail || busy) return;
    if (["MATCH", "SUSPENSE", "CLEAR", "UNDO_CLEAR", "UNDO_SUSPENSE"].includes(action) && !window.confirm(
      sw ? "Hakiki kiasi, tarehe, akaunti na sababu. Endelea?" : "Verify the amount, date, account and reason. Continue?")) return;
    const body = { action, entryIds, confirm: true, day: postingDay, reason, category: category || undefined };
    const signature = JSON.stringify([selected, body]);
    if (duplicate.current?.body !== signature) duplicate.current = { body: signature, key: createApiRequestId() };
    setBusy(true); setDetailError("");
    try {
      await api.post(path + "/" + selected, { ...body, requestKey: duplicate.current.key }, lang);
      duplicate.current = null;
      setReason(""); setCategory(""); setReload(n => n + 1);
    } catch (e) { setDetailError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Try again.")); }
    finally { setBusy(false); }
  }

  const review = detail?.line;
  const open = review?.status === "OPEN";
  const suspense = review?.status === "SUSPENSE";
  const cleared = review?.status === "CLEARED";
  const statementClosing = /^-?\d+$/.test(closingText.trim()) && Number.isSafeInteger(Number(closingText)) ? Number(closingText) : null;
  const cashValue = (entry: Entry) => formatTZS(entry.debit === account ? entry.amount : -entry.amount);

  return <AppShell><main className="mx-auto max-w-5xl space-y-4 pb-24 text-sm text-gray-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Link href="/daily-close/books" className="font-semibold text-brand-800">← {sw ? "Vitabu vya hesabu" : "Accounting books"}</Link>
      <Link href="/help#reconciliation-guide" className="font-semibold text-brand-800 underline">{sw ? "Msaada" : "Reconciliation help"}</Link>
    </div>
    <h1 className="text-2xl font-bold">{sw ? "Ulinganisho wa taarifa za malipo" : "Statement reconciliation"}</h1>
    <form className={panel} onSubmit={upload}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{sw ? "Akaunti" : "Account"}<select className={input} value={account} disabled={busy}
          onChange={e => { reset(); setAccount(e.target.value); }}>
          {["BANK", "MOBILE"].map(code => <option key={code} value={code}>{accountName(code, sw)}</option>)}</select></label>
        <label>{sw ? "Faili la taarifa (CSV)" : "Statement file (CSV)"}<input ref={fileInput} type="file" className={input} disabled={busy}
          accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0])} /></label>
      </div>
      <p className="text-gray-600">{sw ? "Tumia tarehe za YYYY-MM-DD, rejea ya kipekee na TZS kamili. Malipo yaliyotoka yawe hasi." :
        "Use YYYY-MM-DD dates, unique references and whole TZS. Enter money out as a negative amount."}</p>
      <div className="flex flex-wrap items-center gap-3">
        <a className="font-semibold text-brand-800 underline" download="dukapilot-statement-template.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent("date,reference,amount,description\r\n")}>{sw ? "Pakua kiolezo" : "Download CSV template"}</a>
        <button type="submit" className={primary} disabled={busy || !file}>{sw ? "Ingiza taarifa" : "Import statement"}</button>
      </div>
      {notice && <p role="status" className="text-green-800">{notice}</p>}
    </form>
    <div className={panel}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>{sw ? "Kuanzia" : "From"}<input className={input} type="date" max={through || today} value={from} disabled={busy} onChange={e => { reset(); setFrom(e.target.value); }} /></label>
        <label>{sw ? "Hadi" : "Through"}<input className={input} type="date" max={today} min={from} value={through} disabled={busy} onChange={e => { reset(); setThrough(e.target.value); }} /></label>
        <label>{sw ? "Hali ya mstari" : "Line status"}<select className={input} value={status} disabled={busy} onChange={e => { reset(); setStatus(e.target.value); }}>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      {!valid && <p role="alert">{sw ? "Chagua tarehe halali." : "Choose a valid date range through today."}</p>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <button className={button} disabled={!valid || busy} onClick={() => setReload(n => n + 1)}>{sw ? "Pakia tena" : "Refresh reconciliation"}</button>
    </div>
    {valid && !summary && !error && <p role="status">{sw ? "Inapakia…" : "Loading reconciliation…"}</p>}
    {valid && summary && <>
      <dl className="grid gap-2 sm:grid-cols-3">
        {[[sw ? "Salio la leja hadi tarehe" : "Ledger balance through end date", formatTZS(summary.bookBalance)],
          [sw ? "Mistari wazi ya taarifa" : "Open statement lines", summary.states.find(x => x.status === "OPEN")?._count || 0],
          [sw ? "Mistari inayosubiri ufafanuzi" : "Lines in suspense across all dates", summary.suspenseCount]].map(([label, value]) =>
          <div key={label} className="rounded-xl bg-brand-50 p-3"><dt>{label}</dt><dd className="font-bold">{value}</dd></div>)}
      </dl>
      <div className={panel}>
        <label>{sw ? "Salio la mwisho kwenye taarifa (TZS)" : "Closing balance on statement (TZS)"}
          <input className={input} type="text" inputMode="text" value={closingText} onChange={e => setClosingText(e.target.value)} /></label>
        <p>{sw ? "Tofauti kabla ya kurekebisha miamala inayosubiri" : "Difference before timing adjustments"} · {statementClosing === null
          ? "—" : formatTZS(statementClosing - summary.bookBalance)}</p>
      </div>
      <section className={panel}>
        <h2 className="text-lg font-semibold">{sw ? "Mistari ya taarifa" : "Statement lines"}</h2>
        {!summary.lines.length && <p>{sw ? "Hakuna mistari katika chaguo hili." : "No lines in this view."}</p>}
        {summary.lines.map(line => <div key={line.id} className="flex flex-wrap justify-between gap-2 border-t pt-2">
          <div className="min-w-0 break-words"><strong>{line.reference}</strong> · {line.day.slice(0, 10)} · {labels[line.status]}
            {line.description && <p className="text-gray-600">{line.description}</p>}</div>
          <button className={button} disabled={busy} onClick={() => select(line)}>{sw ? "Kagua" : "Review"} {formatTZS(line.amount)}</button>
        </div>)}
        {(page > 1 || summary.more) && <div className="flex justify-between">
          <button className={button} disabled={page <= 1 || busy} onClick={() => { setSelected(""); setPage(n => n - 1); }}>{sw ? "Nyuma" : "Previous lines"}</button>
          <button className={button} disabled={!summary.more || busy} onClick={() => { setSelected(""); setPage(n => n + 1); }}>{sw ? "Mbele" : "Next lines"}</button>
        </div>}
      </section>
    </>}
    {selected && <section className={panel}>
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="text-lg font-semibold break-words">{review ? review.reference : (sw ? "Kagua mstari" : "Review statement line")}</h2>
        <button className={button} disabled={busy} onClick={() => setSelected("")}>{sw ? "Funga" : "Close review"}</button>
      </div>
      {detailError && <p role="alert" className="text-red-800">{detailError}</p>}
      {!detail && !detailError && <p role="status">{sw ? "Inapakia…" : "Loading line…"}</p>}
      {detail && review && <>
        <p>{review.day.slice(0, 10)} · {formatTZS(review.amount)} · {labels[review.status]}</p>
        {open && <div className="space-y-2">
          <h3 className="font-semibold">{sw ? "Mapendekezo ya leja" : "Suggested journal matches"}</h3>
          {!detail.suggestions.length && <p>{sw ? "Hakuna pendekezo. Hakiki leja kabla ya kuweka akaunti ya muda." : "No suggestions found. Check the ledger before posting to suspense."}</p>}
          {detail.suggestions.map(({ entries, reference, exactReference }) => <div key={entries[0].id} className="flex flex-wrap justify-between gap-2 border-t pt-2">
            <div className="min-w-0 break-words">{entries.map(e => <p key={e.id}>{e.day.slice(0, 10)} · {cashValue(e)} · {e.memo}</p>)}
              {reference && <p>{reference} {exactReference && (sw ? "· Rejea inalingana" : "· Exact reference")}</p>}
            </div><button className={primary} disabled={busy} onClick={() => act("MATCH", entries.map(e => e.id))}>{sw ? "Thibitisha ulinganisho" : "Confirm match"}</button>
          </div>)}
        </div>}
        {detail.line.matches.map(({ entry }) => <p key={entry.id}>{entry.day.slice(0, 10)} · {cashValue(entry)} · {entry.memo}</p>)}
        {open && <p className="text-gray-600">{sw ? "Tumia akaunti ya muda tu ikiwa muamala huu halisi haupo kwenye leja." : "Post to suspense only after confirming the movement is missing from the ledger."}</p>}
        <label>{sw ? "Sababu au ushahidi" : "Reason or evidence"}<textarea className={input} value={reason} maxLength={240} onChange={e => setReason(e.target.value)} disabled={busy} /></label>
        {(open || suspense || cleared) && <label>{sw ? "Tarehe ya kurekodi" : "Posting date"}
          <input type="date" className={input} value={postingDay} min={review.day.slice(0, 10)} max={today} onChange={e => setPostingDay(e.target.value)} disabled={busy} /></label>}
        {suspense && <label>{sw ? "Akaunti sahihi" : "Final account"}<select className={input} value={category} onChange={e => setCategory(e.target.value)} disabled={busy}>
          <option value="">{sw ? "Chagua akaunti" : "Choose an account"}</option>
          {categories.map(code => <option key={code} value={code}>{accountName(code, sw)}</option>)}</select></label>}
        <div className="flex flex-wrap gap-2">
          {open && <><button className={button} disabled={busy || !reason.trim() || !postingDay} onClick={() => act("SUSPENSE")}>{sw ? "Weka kwenye akaunti ya muda" : "Post to suspense"}</button>
            <button className={button} disabled={busy || !reason.trim()} onClick={() => act("EXCLUDE")}>{sw ? "Ondoa mstari" : "Exclude line"}</button></>}
          {suspense && <><button className={primary} disabled={busy || !reason.trim() || !category || !postingDay} onClick={() => act("CLEAR")}>{sw ? "Weka kwenye akaunti sahihi" : "Clear suspense"}</button>
            <button className={button} disabled={busy || !reason.trim() || !postingDay} onClick={() => act("UNDO_SUSPENSE")}>{sw ? "Tengua chapisho" : "Reverse suspense posting"}</button></>}
          {cleared && <button className={button} disabled={busy || !reason.trim() || !postingDay} onClick={() => act("UNDO_CLEAR")}>{sw ? "Tengua uainishaji" : "Reverse clearing"}</button>}
          {review.status === "MATCHED" && <button className={button} disabled={busy || !reason.trim()} onClick={() => act("UNMATCH")}>{sw ? "Tengua ulinganisho" : "Undo match"}</button>}
          {review.status === "EXCLUDED" && <button className={button} disabled={busy || !reason.trim()} onClick={() => act("RESTORE")}>{sw ? "Rejesha mstari" : "Restore line"}</button>}
        </div>
        {review.events.length > 0 && <details><summary className="cursor-pointer font-semibold">{sw ? "Historia" : "Review history"}</summary>
          <ul className="mt-2 space-y-1 break-words">{[...review.events].reverse().map((event, i) =>
            <li key={i}>{event.at.slice(0, 10)} · {event.action}{event.day && " · " + event.day}{event.reason && " · " + event.reason}</li>)}</ul>
        </details>}
      </>}
    </section>}
    {valid && summary && <details className={panel}>
      <summary className="cursor-pointer font-semibold">{sw ? "Leja inayosubiri ulinganisho" : "Unmatched journal entries"} · {summary.unmatchedBookCount}</summary>
      <p>{sw ? "Jumla ya entries ambazo hazijalinganishwa" : "Net unmatched within the selected period"} · {formatTZS(summary.unmatchedBookNet)}</p>
      {summary.bookRows.map(entry => <p className="break-words" key={entry.id}>{entry.day.slice(0, 10)} · {cashValue(entry)} · {entry.memo}</p>)}
      {(bookPage > 1 || summary.booksMore) && <div className="flex justify-between">
        <button className={button} disabled={bookPage <= 1 || busy} onClick={() => setBookPage(n => n - 1)}>{sw ? "Nyuma" : "Previous journal entries"}</button>
        <button className={button} disabled={!summary.booksMore || busy} onClick={() => setBookPage(n => n + 1)}>{sw ? "Mbele" : "Next journal entries"}</button>
      </div>}
    </details>}
  </main></AppShell>;
}
