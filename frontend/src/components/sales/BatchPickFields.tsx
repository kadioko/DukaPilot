"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { batchLabel, suggestBatchPicks, validBatchPicks, type BatchPick, type StockBatchView } from "@/lib/stockBatches";

export default function BatchPickFields({ batches, quantity, confirmed, sw, onConfirm, onRefresh }: {
  batches: StockBatchView[];
  quantity: number;
  confirmed: boolean;
  sw: boolean;
  onConfirm: (picks: BatchPick[] | undefined) => void;
  onRefresh: () => Promise<void>;
}) {
  const [custom, setCustom] = useState<Record<string, string> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const suggested = suggestBatchPicks(batches, quantity);
  const picks = custom ? batches.map(({ id }) => ({ id, quantity: Number(custom[id] || 0) })).filter((pick) => pick.quantity !== 0) : suggested;
  const valid = validBatchPicks(picks, batches, quantity);
  return <div className="grid gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
    <div className="flex items-center justify-between gap-2">
      <span className="font-semibold">{sw ? "Batch za kuchukua" : "Batches to pick"}</span>
      <button type="button" title={sw ? "Sasisha batch" : "Refresh batches"} aria-label={sw ? "Sasisha batch" : "Refresh batches"} disabled={refreshing} onClick={async () => {
        setRefreshing(true);
        onConfirm(undefined);
        try { await onRefresh(); } finally { setRefreshing(false); }
      }} className="grid h-9 w-9 place-items-center rounded-md border border-gray-300 bg-white disabled:opacity-50"><RefreshCw className="h-4 w-4" /></button>
    </div>
    {custom ? batches.map((batch) => <label key={batch.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-all">{batchLabel(batch)} · {batch.remainingQuantity} {sw ? "zipo" : "available"}</span><input type="number" inputMode="numeric" min={0} max={batch.remainingQuantity} step={1} value={custom[batch.id] ?? ""} onChange={(event) => { setCustom({ ...custom, [batch.id]: event.target.value }); onConfirm(undefined); }} className="h-9 w-16 shrink-0 rounded-md border border-gray-300 px-2 text-base" /></label>) : suggested.map((pick) => {
      const batch = batches.find(({ id }) => id === pick.id)!;
      return <div key={batch.id} className="flex justify-between gap-2"><span className="min-w-0 break-all">{batchLabel(batch)}</span><span className="shrink-0 font-semibold">× {pick.quantity}</span></div>;
    })}
    {!valid && <p className="font-medium text-amber-800">{sw ? `Chagua jumla ya vipande ${quantity} vinavyouzwa.` : `Select ${quantity} sellable units in total.`}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="inline-flex min-h-9 items-center gap-2 font-medium"><input type="checkbox" checked={confirmed && valid} disabled={!valid || refreshing} onChange={(event) => onConfirm(event.target.checked ? picks : undefined)} />{sw ? "Nimehakiki batch nilizochukua" : "I picked these batches"}</label>
      {batches.length > 1 && <button type="button" onClick={() => {
        setCustom(custom ? null : Object.fromEntries(suggested.map(({ id, quantity: count }) => [id, String(count)])));
        onConfirm(undefined);
      }} className="min-h-9 font-semibold text-brand-700 underline">{custom ? (sw ? "Tumia mapendekezo" : "Use suggestion") : (sw ? "Chagua batch nyingine" : "Choose other batches")}</button>}
    </div>
  </div>;
}
