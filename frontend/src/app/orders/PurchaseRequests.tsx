"use client";

import { useCallback, useEffect, useState } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, formatTZS } from "@/lib/api";

type Request = {
  id: string; staffName: string; submittedAt: string; status: string; orderId?: string; reason?: string;
  snapshot: {
    supplierId: string; supplierName: string; totalAmount: number; note?: string; invoiceNumber?: string;
    lines: { productId: string; name: string; unit: string; quantity: number; unitPrice: number }[];
    quotes: { supplierId: string; name: string; delivery: number; total: number; unitPrices: number[]; expiresOn?: string }[];
  };
};
type PurchasePolicy = { enabled?: boolean; staffPurchaseLimit?: number | null; requireOrderForStaffReceiving?: boolean };
type Props = { sw: boolean; staff: boolean; required: boolean; staffLimit: number | null; requireOrder: boolean; revision: number; refresh: () => void };

export default function PurchaseRequests({ sw, staff, required, staffLimit, requireOrder, revision, refresh }: Props) {
  const [limitInput, setLimitInput] = useState<string | null>(null);
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ requests: Request[]; more: boolean }>();
  const [error, setError] = useState("");
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const load = useCallback(() => setReload(n => n + 1), []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setData(undefined);
    setError("");
    api.get<{ requests: Request[]; more: boolean }>("/orders/requests?history=" + history + "&page=" + page)
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setError(sw ? "Imeshindikana kupakia maombi." : "Could not load requests."); });
    return () => { active = false; };
  }, [open, page, history, sw, revision, reload]);

  async function act(id?: string, approve?: boolean, policy: PurchasePolicy = { enabled: !required }) {
    setBusy(true);
    setError("");
    try {
      if (id) {
        await api.post("/orders/requests/" + id + "/decision", {
          status: approve ? "APPROVED" : "REJECTED", reason: approve ? "" : reason[id]?.trim(),
        });
      } else {
        await api.patch("/orders/approval-policy", policy);
        if (policy.staffPurchaseLimit !== undefined) setLimitInput(null);
      }
      setPage(1);
      load();
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); }
    finally { setBusy(false); }
  }

  return <details className="mb-4 rounded-xl border border-gray-200 bg-white p-4 text-sm"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold text-brand-800">{sw ? "Maombi ya manunuzi" : "Purchase requests"}</summary>
    <div className="mt-3 space-y-3">
      <p>{sw ? "Idhini ya mmiliki kwa oda za wafanyakazi wa tawi hili" : "Owner approval for staff orders at this branch"} · <strong>{required ? (sw ? "Inahitajika" : "Required") : (sw ? "Hiari" : "Optional")}</strong></p>
      {!staff && <button type="button" className="rounded border px-3 font-medium" disabled={busy} onClick={() => void act()}>
        {required ? (sw ? "Ruhusu oda za moja kwa moja" : "Allow direct staff orders") : (sw ? "Hitaji idhini" : "Require approval")}
      </button>}
      {!staff && <div className="flex flex-col gap-3 rounded-lg bg-gray-50 p-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          if (limitInput !== null) void act(undefined, undefined, { staffPurchaseLimit: limitInput ? Number(limitInput) : null });
        }}>
          <label className="min-w-0">{sw ? "Kikomo cha oda ya mfanyakazi (TZS)" : "Staff order limit (TZS)"}
            <CurrencyInput className="mt-1 block w-full rounded-lg border p-2" value={limitInput ?? staffLimit ?? ""}
              onChange={setLimitInput} placeholder={sw ? "Hakuna kikomo" : "No limit"} />
          </label>
          <button className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50" disabled={busy || limitInput === null}>
            {sw ? "Hifadhi kikomo" : "Save limit"}
          </button>
        </form>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={requireOrder} disabled={busy}
          onChange={event => void act(undefined, undefined, { requireOrderForStaffReceiving: event.target.checked })} />
          {sw ? "Wafanyakazi wahusishe oda wanapopokea bidhaa" : "Require staff to match a supplier order when receiving stock"}
        </label>
      </div>}
      <div className="flex flex-wrap gap-2">
        {[false, true].map(past => <button type="button" key={String(past)} aria-pressed={history === past}
          className="rounded-lg border px-3 aria-pressed:bg-brand-700 aria-pressed:text-white"
          onClick={() => { setHistory(past); setPage(1); }}>
          {past ? (sw ? "Historia" : "Decision history") : (sw ? "Yanasubiri" : "Awaiting approval")}
        </button>)}
        <button type="button" className="px-2 underline" onClick={load}>{sw ? "Pakia tena" : "Refresh requests"}</button>
      </div>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!data && !error && <p>{sw ? "Inapakia…" : "Loading…"}</p>}
      {data?.requests?.length === 0 && <p>{sw ? "Hakuna maombi hapa." : "No requests here."}</p>}
      {data?.requests?.map(row => {
        const s = row.snapshot;
        const expiresOn = s.quotes.find(q => q.supplierId === s.supplierId)?.expiresOn;
        const expired = Boolean(expiresOn && expiresOn < today);
        return <article key={row.id} className="space-y-2 break-words border-t pt-3">
          <h3 className="font-bold">{s.supplierName} · {formatTZS(s.totalAmount)}</h3>
          <p>{row.staffName} · {new Date(row.submittedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} · {row.status}</p>
          {expired && row.status === "PENDING" && <p className="font-semibold text-red-800">{sw ? "Bei iliyochaguliwa imeisha muda." : "The selected quote has expired."}</p>}
          {s.invoiceNumber && <p>#{s.invoiceNumber}</p>}
          {s.lines.map(line => <p key={line.productId}>{line.name} · {line.quantity} {line.unit} × {formatTZS(line.unitPrice)}</p>)}
          {s.note && <p>{s.note}</p>}
          {s.quotes.length > 0 && <details className="rounded-lg bg-gray-50 p-2">
            <summary className="cursor-pointer font-medium">{sw ? "Bei pamoja na usafiri" : "Offers including delivery"} ({s.quotes.length})</summary>
            {s.quotes.map(q => <div key={q.supplierId} className="mt-2 border-t pt-2">
              <strong>{q.name} · {formatTZS(q.total)} {q.supplierId === s.supplierId && "✓"}</strong>
              {q.expiresOn && <p>{sw ? "Halali hadi" : "Valid through"} {q.expiresOn}</p>}
              <p>{sw ? "Usafiri" : "Delivery"} · {formatTZS(q.delivery)}</p>
              {q.unitPrices.map((price, i) => <p key={i}>{s.lines[i].name} · {formatTZS(price)} / {s.lines[i].unit}</p>)}
            </div>)}
          </details>}
          {row.orderId && <p>{sw ? "Oda" : "Order"} #{row.orderId.slice(-6)}</p>}
          {row.reason && <p>{row.reason}</p>}
          {!staff && row.status === "PENDING" && <>
            <button type="button" disabled={busy || expired} className="rounded-lg bg-brand-700 px-3 font-semibold text-white"
              onClick={() => void act(row.id, true)}>{sw ? "Idhinisha na unda oda" : "Approve and create order"}</button>
            <div className="flex flex-wrap gap-2">
              <input className="min-w-0 flex-1 rounded-lg border p-2" maxLength={500}
                placeholder={sw ? "Sababu ya kukataa" : "Reason for rejection"} aria-label={sw ? "Sababu ya kukataa" : "Reason for rejection"}
                value={reason[row.id] || ""} onChange={e => setReason({ ...reason, [row.id]: e.target.value })} />
              <button type="button" disabled={busy || !reason[row.id]?.trim()} className="rounded border px-3 text-red-800 disabled:opacity-50"
                onClick={() => void act(row.id, false)}>{sw ? "Kataa" : "Reject"}</button>
            </div>
          </>}
        </article>;
      })}
      {(page > 1 || data?.more) && <div className="flex gap-3">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>{sw ? "Nyuma" : "Previous"}</button>
        <button disabled={!data?.more} onClick={() => setPage(page + 1)}>{sw ? "Mbele" : "Next"}</button>
      </div>}
    </div>
  </details>;
}
