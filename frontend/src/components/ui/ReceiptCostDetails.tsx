export type RecordedBatch = { quantity: number; expiryDate: string; code: string | null };
export type PurchaseFx = { source: "BOT_MEAN_MANUAL"; rate: string; rateDate: string; purchaseDate: string };

export function formatUsdCents(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", currencyDisplay: "code" }).format(cents / 100);
}

export function PurchaseFxDetails({ fx, cents, sw }: { fx: PurchaseFx; cents: number; sw: boolean }) {
  return <p className="text-xs leading-5 text-gray-600">
    {sw ? "Gharama ya bidhaa" : "Product cost"}: {formatUsdCents(cents)} · {sw ? "Tarehe ya manunuzi" : "Purchase date"}: {fx.purchaseDate} ·
    {" "}{sw ? "Wastani wa BoT (umeingizwa)" : "BoT mean (entered)"}: {fx.rate} TZS/USD ({fx.rateDate})
  </p>;
}

export function ReceivedBatchDetails({ batches, sw }: { batches?: RecordedBatch[] | null; sw: boolean }) {
  if (!batches?.length) return null;
  return <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
    {batches.map((batch, index) => <li key={index}>
      {sw ? "Fungu lililopokelewa" : "Received batch"}{batch.code ? ` ${batch.code}` : ""}: {batch.quantity} · {sw ? "Mwisho wa matumizi" : "Expires"} {batch.expiryDate}
    </li>)}
  </ul>;
}
