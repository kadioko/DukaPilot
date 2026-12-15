"use client";

import { useEffect, useState } from "react";
import { api, formatTZS } from "@/lib/api";
import { useLang } from "@/lib/i18n";

export type SentRequest = {
  id: string; supplierId: string; supplier: { name: string }; createdAt: string;
  lines: { productId: string; name: string; quantity: number; unit: string }[];
  response?: { prices: number[]; total: number; delivery: number; expiresOn?: string; note?: string } | null;
};

export default function SentQuoteRequests({ onUse }: { onUse: (request: SentRequest) => void }) {
  const lang = useLang();
  const sw = lang === "sw";
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ requests: SentRequest[]; more: boolean }>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    api.get<{ requests: SentRequest[]; more: boolean }>("/orders/quote-requests?page=" + page, lang)
      .then(data => { if (active) setResult(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Please try again.")); });
    return () => { active = false; };
  }, [open, page, reload, lang, sw]);
  function load(target: number) {
    setResult(undefined);
    setError("");
    setPage(target);
    setReload(n => n + 1);
  }
  return <details className="mb-4 space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm"
    onToggle={event => { setOpen(event.currentTarget.open); if (event.currentTarget.open) load(1); }}>
    <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Maombi ya bei yaliyotumwa" : "Sent quote requests"}</summary>
    <button className="font-semibold underline" type="button" onClick={() => load(page)}>{sw ? "Pakia tena" : "Refresh sent requests"}</button>
    {error ? <p role="alert">{error}</p> : !result ? <p role="status">{sw ? "Inapakia…" : "Loading…"}</p>
      : !result.requests.length && <p>{sw ? "Hakuna maombi." : "No sent requests."}</p>}
    {result?.requests.map(row => <article key={row.id} className="space-y-1 break-words border-t py-2">
      <h3 className="font-semibold">{row.supplier.name} · {new Date(row.createdAt).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })}</h3>
      <p>{row.response ? formatTZS(row.response.total) : (sw ? "Linasubiri jibu" : "Awaiting reply")}</p>
      <ul>{row.lines.map((line, i) => <li key={i}>{line.name} · {line.quantity} {line.unit}{row.response && " × " + formatTZS(row.response.prices[i])}</li>)}</ul>
      {row.response && <p>{sw ? "Usafiri" : "Delivery"} · {formatTZS(row.response.delivery)}
        {row.response.expiresOn && " · " + (sw ? "Halali hadi " : "Valid through ") + row.response.expiresOn}</p>}
      {row.response?.note && <p>{row.response.note}</p>}
      {row.response && <button type="button" className="font-semibold text-brand-800 underline" disabled={Boolean(row.response.expiresOn && row.response.expiresOn < new Date(Date.now() + 10800000).toISOString().slice(0, 10))}
        onClick={() => onUse(row)}>{sw ? "Tumia bei kuandaa oda" : "Use reply to prepare order"}</button>}
    </article>)}
    {result && (page > 1 || result.more) && <div className="flex justify-between gap-2">
      <button className="underline disabled:opacity-40" type="button" disabled={page === 1} onClick={() => load(page - 1)}>{sw ? "Nyuma" : "Previous requests"}</button>
      <button className="underline disabled:opacity-40" type="button" disabled={!result.more} onClick={() => load(page + 1)}>{sw ? "Mbele" : "Next requests"}</button>
    </div>}
  </details>;
}
