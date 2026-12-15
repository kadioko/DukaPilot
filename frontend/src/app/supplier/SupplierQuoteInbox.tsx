"use client";

import { useEffect, useState } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, formatTZS } from "@/lib/api";
import type { Lang } from "@/lib/i18n";

type Request = {
  id: string; shop: { name: string }; createdAt: string;
  lines: { name: string; quantity: number; unit: string }[];
  response?: { prices: number[]; delivery: number; total: number; expiresOn?: string; note?: string } | null;
};
const input = "mt-1 block w-full rounded-lg border border-gray-300 p-2 text-base";

function Reply({ request, lang, onSaved }: { request: Request; lang: Lang; onSaved: (response: NonNullable<Request["response"]>) => void }) {
  const sw = lang === "sw";
  const [prices, setPrices] = useState<string[]>([]);
  const [delivery, setDelivery] = useState("");
  const [expiresOn, setExpiry] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api.post<{ response: NonNullable<Request["response"]> }>(
        "/suppliers/portal/quote-requests/" + request.id + "/reply",
        { prices: request.lines.map((_, i) => Number(prices[i])), delivery: Number(delivery), expiresOn, note }, lang);
      onSaved(data.response);
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Please try again.")); }
    finally { setBusy(false); }
  }
  return <form onSubmit={send} className="mt-3 space-y-3">
    {request.lines.map((line, i) => <label key={i} className="block">{line.name} · {line.quantity} {line.unit} · {sw ? "Bei kwa kipimo" : "Price per unit"} (TZS)
      <CurrencyInput required className={input} value={prices[i] || ""} onChange={amount => setPrices(previous => {
        const next = [...previous]; next[i] = amount; return next;
      })} /></label>)}
    <label className="block">{sw ? "Usafiri (0 ikiwa bure)" : "Delivery (0 if free)"} (TZS)
      <CurrencyInput required className={input} value={delivery} onChange={setDelivery} /></label>
    <label className="block">{sw ? "Bei halali hadi" : "Valid through"}
      <input type="date" className={input} value={expiresOn} onChange={e => setExpiry(e.target.value)} /></label>
    <label className="block">{sw ? "Muda wa kuleta au masharti" : "Lead time or payment terms"}
      <textarea className={input} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <button type="submit" className="rounded-lg bg-brand-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
      disabled={busy || !delivery || request.lines.some((_, i) => !Number(prices[i]))}>{sw ? "Tuma bei" : "Submit quote"}</button>
  </form>;
}

export default function SupplierQuoteInbox({ lang }: { lang: Lang }) {
  const sw = lang === "sw";
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Request[]>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (window.location.hash === "#quote-requests") setOpen(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    api.get<{ requests: Request[]; more: boolean }>("/suppliers/portal/quote-requests?page=" + page, lang)
      .then(data => { if (active) { setRows(data.requests); setMore(data.more); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Please try again.")); });
    return () => { active = false; };
  }, [open, page, reload, lang, sw]);
  const change = (target: number) => { setRows(undefined); setError(""); setPage(target); setReload(n => n + 1); };
  return <details id="quote-requests" open={open} onToggle={e => setOpen(e.currentTarget.open)}
    className="my-4 space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Maombi ya bei" : "Quote requests"}</summary>
    <button className="font-semibold underline" onClick={() => change(page)}>{sw ? "Pakia tena" : "Refresh quote requests"}</button>
    {error ? <p role="alert">{error}</p> : !rows ? <p role="status">{sw ? "Inapakia…" : "Loading…"}</p>
      : rows.length === 0 && <p>{sw ? "Hakuna maombi." : "No quote requests."}</p>}
    {rows?.map(request => <article key={request.id} className="space-y-2 border-t pt-3">
      <h3 className="font-semibold">{request.shop.name} · {new Date(request.createdAt).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })}</h3>
      {request.response ? <p className="text-brand-800">{sw ? "Bei imetumwa" : "Quote submitted"} · {formatTZS(request.response.total)}</p>
        : <details><summary className="cursor-pointer font-semibold">{sw ? "Jibu ombi" : "Reply with a quote"}</summary>
          <Reply request={request} lang={lang} onSaved={response => setRows(previous =>
            previous?.map(row => row.id === request.id ? { ...row, response } : row))} />
        </details>}
    </article>)}
    {rows && (page > 1 || more) && <div className="flex justify-between gap-2">
      <button className="underline disabled:opacity-40" disabled={page === 1} onClick={() => change(page - 1)}>{sw ? "Nyuma" : "Previous"}</button>
      <button className="underline disabled:opacity-40" disabled={!more} onClick={() => change(page + 1)}>{sw ? "Mbele" : "Next"}</button>
    </div>}
  </details>;
}
