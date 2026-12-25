import { Plus, Trash2 } from "lucide-react";

export type BatchDraft = { id: number; quantity: string; expiryDate: string; code: string };

export default function ReceiptBatchFields({ batches, onChange, sw }: {
  batches: BatchDraft[];
  onChange: (next: BatchDraft[]) => void;
  sw: boolean;
}) {
  const field = "min-h-10 w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 text-sm";
  function update(id: number, key: "quantity" | "expiryDate" | "code", value: string) {
    onChange(batches.map((batch) => batch.id === id ? { ...batch, [key]: value } : batch));
  }
  function add() {
    onChange([...batches, { id: Math.max(0, ...batches.map((batch) => batch.id)) + 1, quantity: "", expiryDate: "", code: "" }]);
  }
  if (!batches.length) return <button type="button" onClick={add} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-800"><Plus className="h-4 w-4" />{sw ? "Ongeza fungu" : "Add batch"}</button>;
  return <fieldset className="space-y-2">
    <legend className="text-sm font-semibold">{sw ? "Mafungu yaliyopokelewa" : "Received batches"}</legend>
    {batches.map((batch, index) => <div key={batch.id} className="grid grid-cols-[1fr_auto] gap-2 border-t border-gray-200 pt-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
      <label className="col-span-2 grid gap-1 text-xs sm:col-span-1">{sw ? "Idadi ya fungu" : "Batch quantity"} {index + 1}<input type="number" min="1" step="1" value={batch.quantity} onChange={(event) => update(batch.id, "quantity", event.target.value)} className={field} /></label>
      <label className="col-span-2 grid gap-1 text-xs sm:col-span-1">{sw ? "Tarehe ya mwisho wa matumizi" : "Expiry date"}<input type="date" value={batch.expiryDate} onChange={(event) => update(batch.id, "expiryDate", event.target.value)} className={field} /></label>
      <label className="grid min-w-0 gap-1 text-xs">{sw ? "Namba ya fungu (hiari)" : "Batch number (optional)"}<input maxLength={80} value={batch.code} onChange={(event) => update(batch.id, "code", event.target.value)} className={field} /></label>
      <button type="button" title={sw ? "Ondoa fungu" : "Remove batch"} aria-label={sw ? "Ondoa fungu" : "Remove batch"} onClick={() => onChange(batches.filter((entry) => entry.id !== batch.id))} className="flex h-10 w-10 items-center justify-center self-end rounded-md border border-gray-300 text-red-700"><Trash2 className="h-4 w-4" /></button>
    </div>)}
    {batches.length < 30 && <button type="button" onClick={add} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-800"><Plus className="h-4 w-4" />{sw ? "Ongeza fungu" : "Add batch"}</button>}
  </fieldset>;
}
