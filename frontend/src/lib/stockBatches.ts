const businessDayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" });

export interface StockBatchView {
  id: string;
  code: string | null;
  expiryDate: string;
  remainingQuantity: number;
}

export interface BatchAvailability {
  batchTracked?: boolean;
  batches?: StockBatchView[];
  currentStock: number;
}

export type BatchPick = { id: string; quantity: number };

export function batchExpired(batch: StockBatchView, now = new Date()) {
  return batch.expiryDate.slice(0, 10) < businessDayFormatter.format(now);
}

export function availableBatches(product: BatchAvailability) {
  return (product.batches ?? []).filter((batch) => batch.remainingQuantity > 0 && !batchExpired(batch));
}

export function sellableUnits(product: BatchAvailability) {
  return product.batchTracked ? availableBatches(product).reduce((sum, batch) => sum + batch.remainingQuantity, 0) : product.currentStock;
}

export function suggestBatchPicks(batches: StockBatchView[], requested: number): BatchPick[] {
  let remaining = requested;
  const picks: BatchPick[] = [];
  for (const batch of batches) {
    if (!remaining) break;
    const quantity = Math.min(remaining, batch.remainingQuantity);
    picks.push({ id: batch.id, quantity });
    remaining -= quantity;
  }
  return picks;
}

export function validBatchPicks(picks: BatchPick[], batches: StockBatchView[], requested: number) {
  const availability = new Map(batches.map((batch) => [batch.id, batch.remainingQuantity]));
  return picks.length <= 200 && picks.reduce((total, pick) => total + pick.quantity, 0) === requested &&
    picks.every((pick) => Number.isInteger(pick.quantity) && pick.quantity > 0 && pick.quantity <= (availability.get(pick.id) ?? 0));
}

export function batchLabel(batch: StockBatchView) {
  return `${batch.code || batch.id.slice(-6).toUpperCase()} · ${batch.expiryDate.slice(0, 10)}`;
}
