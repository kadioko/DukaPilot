"use client";

import { useRef, useState } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, formatTZS } from "@/lib/api";
import { normalizeWhatsAppNumber } from "@/lib/phone";

type Quote = { prices: Record<string, string>; delivery: string; expiresOn?: string };
export type Selection = { supplierId: string; prices: Record<string, number>; delivery: number; total: number; expiresOn?: string };
type PortalResponse = { request: { id: string; response: { prices: number[]; delivery: number; expiresOn?: string; note?: string } | null } };
type Props = {
  sw: boolean;
  suppliers: { id: string; name: string; phone?: string; acceptsPortalQuotes?: boolean }[];
  lines: { productId: string; name: string; quantity: number; unit: string }[];
  onChoose: (selection: Selection | null, offers?: Selection[]) => void;
};

const inputClass = "mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

export default function QuoteComparison({ sw, suppliers, lines, onChoose }: Props) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [supplierId, setSupplierId] = useState("");
  const [requestIds, setRequestIds] = useState<Record<string, string>>({});
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalStatus, setPortalStatus] = useState("");
  const retryKeys = useRef<Record<string, string>>({});
  const [copy, setCopy] = useState<"ready" | "done" | "manual">("ready");
  const request = [
    sw ? "Ombi la bei" : "Request for quotation",
    ...lines.map(line => "• " + line.name + " × " + line.quantity + " " + line.unit),
    sw ? "Tafadhali taja bei kwa kila kipimo, gharama ya usafiri, muda wa kuleta, masharti ya malipo na tarehe ya mwisho ya bei. Hili ni ombi la bei tu."
       : "Please quote unit prices, delivery cost, lead time, payment terms and how long the quote is valid. This is a price enquiry only.",
  ].join("\n");
  const supplier = suppliers.find(s => s.id === supplierId);
  const phone = normalizeWhatsAppNumber(supplier?.phone);
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const active = quotes[supplierId] || { prices: {}, delivery: "" };
  async function portalRequest() {
    const id = requestIds[supplierId];
    setPortalBusy(true);
    setPortalStatus("");
    try {
      const requestKey = retryKeys.current[supplierId] ??= crypto.randomUUID();
      const data = id ? await api.get<PortalResponse>("/orders/quote-requests/" + id)
        : await api.post<PortalResponse>("/orders/quote-requests", {
          supplierId, requestKey, items: lines.map(({ productId, quantity }) => ({ productId, quantity })),
        });
      setRequestIds(previous => ({ ...previous, [supplierId]: data.request.id }));
      const response = data.request.response;
      if (!response) {
        setPortalStatus(sw ? "Ombi linasubiri jibu kwenye ukurasa wa msambazaji." : "Awaiting a reply in the supplier portal.");
      } else {
        update({ prices: Object.fromEntries(lines.map((line, i) => [line.productId, String(response.prices[i])])),
          delivery: String(response.delivery), expiresOn: response.expiresOn || undefined });
        setPortalStatus((sw ? "Bei zimejazwa kwa jibu la msambazaji." : "Prices filled from the supplier’s reply.") + (response.note ? " " + response.note : ""));
      }
    } catch (e) { setPortalStatus(e instanceof Error ? e.message : (sw ? "Jaribu tena." : "Please try again.")); }
    finally { setPortalBusy(false); }
  }

  function update(next: Quote) {
    onChoose(null);
    setQuotes(previous => ({ ...previous, [supplierId]: next }));
  }
  const ranked = suppliers.flatMap(supplier => {
    const quote = quotes[supplier.id];
    if (!quote || !quote.delivery || !lines.every(line => Number(quote.prices[line.productId]) > 0)) return [];
    const delivery = Number(quote.delivery);
    const prices = Object.fromEntries(lines.map(line => [line.productId, Number(quote.prices[line.productId])]));
    const total = lines.reduce((sum, line) => sum + prices[line.productId] * line.quantity, delivery);
    if (!Number.isSafeInteger(total) || total > 2147483647) return [];
    return [{ supplier, selection: { supplierId: supplier.id, delivery, prices, total, ...(quote.expiresOn ? { expiresOn: quote.expiresOn } : {}) } }];
  }).sort((a, b) => a.selection.total - b.selection.total);

  return (
    <details className="rounded-xl border border-brand-200 bg-brand-50/60 p-3 text-sm text-gray-800">
      <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Omba na linganisha bei" : "Request and compare quotes"}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs">{sw ? "Bei zinabaki hapa hadi ufunge fomu au ubadilishe bidhaa au idadi. Chagua msambazaji ili kufungua ombi kwenye WhatsApp." : "Quotes clear when you close this form or change the items or quantities. Choose a supplier to open the enquiry in WhatsApp."}</p>
        <textarea readOnly aria-label={sw ? "Ombi la bei" : "Quote request"} rows={5} className={inputClass} value={request} onFocus={event => event.target.select()} />
        <button type="button" className="font-semibold text-brand-800 underline" onClick={async () => {
          try { await navigator.clipboard.writeText(request); setCopy("done"); } catch { setCopy("manual"); }
        }}>{sw ? "Nakili ombi" : "Copy request"}</button>
        {copy !== "ready" && <p role="status">{copy === "done" ? (sw ? "Imenakiliwa" : "Copied") : (sw ? "Chagua na unakili maandishi hapo juu." : "Select and copy the text above.")}</p>}
        <label className="block">{sw ? "Bei kutoka kwa" : "Quote from"}
          <select value={supplierId} disabled={portalBusy} onChange={event => { setSupplierId(event.target.value); setPortalStatus(""); }} className={inputClass}>
            <option value="">{sw ? "Chagua msambazaji" : "Choose a supplier"}</option>
            {suppliers.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
          </select>
        </label>
        {supplier?.acceptsPortalQuotes && <button type="button" onClick={portalRequest} disabled={portalBusy} className="mr-3 rounded-lg border border-brand-300 px-3 py-2 font-semibold text-brand-800 disabled:opacity-50">
          {requestIds[supplierId] ? (sw ? "Angalia jibu la msambazaji" : "Check for supplier reply") : (sw ? "Tuma ombi kwenye ukurasa wa msambazaji" : "Send quote request to portal")}
        </button>}
        {portalStatus && <p role="status" className="break-words">{portalStatus}</p>}
        {phone && <a className="inline-flex min-h-10 items-center font-semibold text-brand-800 underline"
          href={"https://wa.me/" + phone + "?text=" + encodeURIComponent(request)} target="_blank" rel="noopener noreferrer">
          {sw ? "Fungua ombi kwenye WhatsApp" : "Open quote request in WhatsApp"}
        </a>}
        {supplierId && <>
          {lines.map(line => <label key={line.productId} className="block break-words">
            {line.name} · {sw ? "Bei kwa" : "Price per"} {line.unit} (TZS)
            <CurrencyInput className={inputClass} value={active.prices[line.productId] || ""} onChange={value => update({
              ...active, prices: { ...active.prices, [line.productId]: value },
            })} />
          </label>)}
          <label className="block">{sw ? "Usafiri (TZS)" : "Delivery (TZS)"}
            <CurrencyInput className={inputClass} value={active.delivery} onChange={delivery => update({ ...active, delivery })} />
          </label>
          <label className="block">{sw ? "Bei halali hadi (hiari)" : "Valid through (optional)"}
            <input type="date" className={inputClass} value={active.expiresOn || ""} onChange={event => update({ ...active, expiresOn: event.target.value })} />
          </label>
          {!ranked.some(row => row.supplier.id === supplierId) && <p className="text-xs text-gray-700">
            {sw ? "Weka bei zote na usafiri (0 ikiwa bure). Jumla isizidi TZS 2,147,483,647." : "Enter all unit prices and delivery (0 if free). Maximum total TZS 2,147,483,647."}
          </p>}
        </>}
        {ranked.length > 0 && <div className="divide-y divide-gray-200 rounded-lg bg-white px-3">
          <p className="py-2 font-semibold">{sw ? "Jumla pamoja na usafiri" : "Total including delivery"}</p>
          {ranked.map(({ supplier, selection }) => <div className="flex flex-wrap items-center justify-between gap-2 py-2" key={supplier.id}>
            <div className="min-w-0 break-words"><p>{supplier.name}</p><strong>{formatTZS(selection.total)}</strong>{selection.expiresOn && <p className="text-xs">{sw ? "Halali hadi" : "Valid through"} {selection.expiresOn}</p>}</div>
            <button type="button" className="rounded-lg border border-brand-300 px-3 font-semibold text-brand-800 disabled:opacity-50"
              disabled={Boolean(selection.expiresOn && selection.expiresOn < today)}
              aria-label={(sw ? "Tumia bei ya " : "Use quote from ") + supplier.name}
              onClick={() => onChoose(selection, ranked.map(row => row.selection))}>{sw ? "Tumia bei" : "Use quote"}</button>
          </div>)}
        </div>}
      </div>
    </details>
  );
}
