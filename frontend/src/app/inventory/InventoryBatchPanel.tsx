"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Package, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { batchExpired, batchLabel, type BatchAvailability, type StockBatchView } from "@/lib/stockBatches";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import ReceiptBatchFields, { type BatchDraft } from "../receiving/ReceiptBatchFields";

type Product = BatchAvailability & { id: string; name: string; unit: string };
type Props = { product: Product; sw: boolean; onSaved: () => Promise<void> };
const input = "min-h-10 w-full rounded-md border border-gray-300 bg-white px-2 text-base";
const primary = "min-h-10 rounded-md bg-brand-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

export function OpenBatchForm({ product, sw, onSaved }: Props) {
  const [batches, setBatches] = useState<BatchDraft[]>([]);
  const [costs, setCosts] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const total = batches.reduce((sum, batch) => sum + Number(batch.quantity), 0);
  async function enable(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    if (total !== product.currentStock || batches.some((batch) => !Number.isInteger(Number(batch.quantity)) || Number(batch.quantity) <= 0 || !batch.expiryDate || !costs[batch.id])) {
      setError(sw ? "Jaza tarehe, idadi na gharama ya kila fungu; jumla ilingane na stock iliyopo." : "Enter the date, count and cost of each batch. Counts must match current stock.");
      return;
    }
    setError("");
    busy.current = true;
    setSaving(true);
    try {
      await api.post(`/products/${product.id}/batches/enable`, { expectedStock: product.currentStock,
        openingBatches: batches.map(({ id, quantity, expiryDate, code }) => ({ quantity: Number(quantity), expiryDate, code, unitCost: Number(costs[id]) })),
      }, sw ? "sw" : "en");
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : (sw ? "Mafungu hayajahifadhiwa." : "Batches were not saved."));
    } finally { busy.current = false; setSaving(false); }
  }
  return <form onSubmit={enable} className="space-y-3">
    <p className="text-sm text-gray-700">{sw ? "Hesabu stock iliyopo kwa kila fungu, pamoja na iliyoisha muda. Tumia gharama halisi kwa kipimo. Risiti za zamani hazitabadilishwa." : "Count all stock on hand by batch, including expired stock, and use the actual cost per unit. Old receipts will not change."}</p>
    <p className="text-sm text-amber-800">{sw ? "Bidhaa hii itauzwa kupitia POS pekee na haitaonekana kwenye katalogi ya umma. Huwezi kuzima ufuatiliaji baada ya kuwasha." : "This item will be sold through POS only and hidden from the public catalog. Batch tracking cannot be switched off after activation."}</p>
    {product.currentStock > 0 && <>
      <p className="text-sm font-semibold">{sw ? "Idadi ya mafungu" : "Counted"}: {total} / {product.currentStock} {product.unit}</p>
      <ReceiptBatchFields sw={sw} batches={batches} onChange={(rows) => {
        setBatches(rows);
        setCosts((previous) => Object.fromEntries(rows.filter(({ id }) => id in previous).map(({ id }) => [id, previous[id]])));
      }} />
      {batches.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{batches.map(({ id, code }, index) => <label key={id} className="grid gap-1 text-sm text-gray-700"><span>{sw ? "Gharama kwa kipimo" : "Unit cost"} · {code || `${sw ? "Fungu" : "Batch"} ${index + 1}`} (TZS)</span><CurrencyInput className={input} value={costs[id] ?? ""} onChange={(cost) => setCosts((current) => ({ ...current, [id]: cost }))} /></label>)}</div>}
    </>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button type="submit" className={primary} disabled={saving || total !== product.currentStock}>{sw ? "Washa ufuatiliaji wa mafungu" : "Enable batch tracking"}</button>
  </form>;
}

export function InventoryBatchPanel({ product, sw, onSaved, owner }: Props & { owner: boolean }) {
  const [target, setTarget] = useState<StockBatchView | null>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const busy = useRef(false);
  async function writeOff(event: FormEvent) {
    event.preventDefault();
    if (!target || busy.current) return;
    const fingerprint = JSON.stringify([target.id, quantity, reason.trim()]);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
    setError("");
    busy.current = true;
    setSaving(true);
    try {
      await api.post(`/products/${product.id}/batches/${target.id}/write-off`, { quantity: Number(quantity), reason: reason.trim(), requestKey: request.current.key }, sw ? "sw" : "en");
      await onSaved();
      setTarget(null);
    } catch (err) { setError(err instanceof Error ? err.message : (sw ? "Stock haijaondolewa." : "Stock was not removed.")); }
    finally { busy.current = false; setSaving(false); }
  }
  return <details className="mt-3 border-t border-gray-100 pt-2">
    <summary className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-brand-800"><Package className="h-4 w-4" />{sw ? "Mafungu yaliyopo" : "Batches on hand"} ({product.batches?.length ?? 0})</summary>
    {product.batches?.length ? <ul className="divide-y divide-gray-100">
      {product.batches.map((batch) => <li key={batch.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="min-w-0 break-all">{batchLabel(batch)}<span className={`block text-xs ${batchExpired(batch) ? "text-red-700" : "text-gray-600"}`}>{batchExpired(batch) ? (sw ? "Imeisha muda" : "Expired") : (sw ? "Inauzika" : "Sellable")}</span></span><span className="shrink-0 font-semibold">{batch.remainingQuantity} {product.unit}</span>{owner && <button type="button" disabled={saving} onClick={() => { setTarget(batch); setQuantity(""); setReason(""); setError(""); }} aria-label={`${sw ? "Ondoa stock" : "Write off stock"}: ${batchLabel(batch)}`} title={sw ? "Ondoa stock" : "Write off stock"} className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-gray-200 text-red-700"><Trash2 className="h-4 w-4" /></button>}</li>)}
    </ul> : <p className="text-sm text-gray-600">{sw ? "Hakuna stock iliyobaki." : "No units remain."}</p>}
    {target && <form onSubmit={writeOff} className="my-2 grid gap-2 border-t border-gray-200 pt-3 sm:grid-cols-2">
      <p className="text-sm font-semibold sm:col-span-2">{sw ? "Ondoa stock" : "Write off stock"}: {batchLabel(target)}</p>
      <label className="grid gap-1 text-sm">{sw ? "Idadi" : "Quantity"}<input required type="number" inputMode="numeric" min={1} max={target.remainingQuantity} step={1} className={input} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">{sw ? "Sababu" : "Reason"}<input required minLength={3} maxLength={200} className={input} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex flex-wrap gap-3 sm:col-span-2"><button type="submit" disabled={saving} className={primary}>{sw ? "Thibitisha kuondoa" : "Confirm write-off"}</button><button type="button" disabled={saving} onClick={() => setTarget(null)} className="px-2 text-sm font-semibold text-gray-600">{sw ? "Ghairi" : "Cancel"}</button></div>
    </form>}
    {owner && <Link href="/receiving" className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-brand-800 underline">{sw ? "Pokea stock" : "Receive stock"}</Link>}
  </details>;
}
