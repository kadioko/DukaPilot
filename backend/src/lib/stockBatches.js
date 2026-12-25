const { Prisma } = require("@prisma/client");
const { startOfTanzaniaDay, tanzaniaDateKey } = require("./businessTime");

const visibleBatch = { id: true, code: true, expiryDate: true, remainingQuantity: true };
const batchOrder = [{ expiryDate: "asc" }, { createdAt: "asc" }, { id: "asc" }];

const dayDate = (now = new Date()) => new Date(`${tanzaniaDateKey(now)}T00:00:00Z`);
const batchConflict = (message) => Object.assign(new Error(message), { status: 409, code: "BATCH_STOCK_CONFLICT" });
const isBatchGuardError = (error) => [error?.message, JSON.stringify(error?.meta ?? {})].some((value) => value?.includes("BATCH_STOCK_BALANCE:"));

// StockBatch expiry is a PostgreSQL date; the legacy product expiry is a timestamp.
function expirySql(start, end, expired) {
  const legacy = expired ? Prisma.sql`p."expiryDate" < ${start}` : Prisma.sql`p."expiryDate" >= ${start} AND p."expiryDate" < ${end}`;
  const batch = expired ? Prisma.sql`b."expiryDate" < ${dayDate(start)}::date` : Prisma.sql`b."expiryDate" >= ${dayDate(start)}::date AND b."expiryDate" < ${dayDate(end)}::date`;
  return Prisma.sql`((NOT p."batchTracked" AND NOT p."doesNotExpire" AND ${legacy}) OR
    (p."batchTracked" AND EXISTS (SELECT 1 FROM "stock_batches" b WHERE b."productId" = p.id AND b."remainingQuantity" > 0 AND ${batch})))`;
}

function expiryFilter(now = new Date(), days = 31, expired = false) {
  const start = startOfTanzaniaDay(now);
  const end = new Date(+start + days * 86400000);
  return { OR: [
    { batchTracked: false, doesNotExpire: false, expiryDate: expired ? { lt: start } : { gte: start, lt: end } },
    { batchTracked: true, stockBatches: { some: { remainingQuantity: { gt: 0 }, expiryDate: expired ? { lt: dayDate(start) } : { gte: dayDate(start), lt: dayDate(end) } } } },
  ] };
}

async function attachAvailableBatches(db, products, now = new Date()) {
  const ids = products.filter((p) => p.batchTracked).map((p) => p.id);
  if (!ids.length) return products;
  const batches = await db.stockBatch.findMany({
    where: { productId: { in: ids }, remainingQuantity: { gt: 0 } },
    select: { ...visibleBatch, productId: true }, orderBy: batchOrder,
  });
  const byProduct = new Map(ids.map((id) => [id, []]));
  const today = dayDate(now);
  for (const { productId, ...batch } of batches) byProduct.get(productId).push({ ...batch, expired: batch.expiryDate < today });
  return products.map((p) => p.batchTracked ? { ...p,
    batches: byProduct.get(p.id),
    sellableStock: byProduct.get(p.id).reduce((sum, batch) => sum + (batch.expired ? 0 : batch.remainingQuantity), 0),
  } : p);
}

function batchRows(entries, quantity, landedCost, productId, receiptItemId) {
  let cumulative = 0n;
  let allocated = 0n;
  return entries.map((batch) => {
    cumulative += BigInt(batch.quantity);
    const next = (BigInt(landedCost) * cumulative) / BigInt(quantity);
    const cost = Number(next - allocated);
    allocated = next;
    return {
      productId, stockReceiptItemId: receiptItemId, code: batch.code, expiryDate: new Date(`${batch.expiryDate}T00:00:00Z`),
      initialQuantity: batch.quantity, remainingQuantity: batch.quantity, initialCost: cost, remainingCost: cost,
    };
  });
}

function costSlices(batch, quantity) {
  const lower = Math.floor(batch.remainingCost / batch.remainingQuantity);
  const higherCount = Math.min(quantity, batch.remainingCost % batch.remainingQuantity);
  return [
    { quantity: higherCount, buyingPrice: lower + 1 },
    { quantity: quantity - higherCount, buyingPrice: lower },
  ].filter((part) => part.quantity > 0);
}

async function changeBatch(tx, productId, batchId, quantityDelta, costDelta) {
  const changed = await tx.stockBatch.updateMany({
    where: { id: batchId, productId, ...(quantityDelta < 0 ? { remainingQuantity: { gte: -quantityDelta }, remainingCost: { gte: -costDelta } } : {}) },
    data: { remainingQuantity: { increment: quantityDelta }, remainingCost: { increment: costDelta } },
  });
  if (changed.count !== 1) throw batchConflict("The original batch no longer has enough units at the recorded cost. Review the batch before retrying.");
}

function confirmBatchPicks(batches, requested, quantity) {
  if (!Array.isArray(requested) || !requested.length || requested.length > 200 ||
      requested.some((pick) => !pick || typeof pick.id !== "string" || !Number.isInteger(pick.quantity) || pick.quantity <= 0) ||
      new Set(requested.map((pick) => pick.id)).size !== requested.length ||
      requested.reduce((sum, pick) => sum + pick.quantity, 0) !== quantity) {
    throw batchConflict("Choose and confirm the physical batches for this product before checkout.");
  }
  const eligible = new Map(batches.map((batch) => [batch.id, batch]));
  return requested.map((pick) => {
    const batch = eligible.get(pick.id);
    if (!batch || batch.remainingQuantity < pick.quantity) throw batchConflict("One of the selected batches has expired or its quantity changed. Refresh the cart and check the physical batches.");
    return { batch, quantity: pick.quantity };
  });
}

module.exports = { visibleBatch, batchOrder, dayDate, batchConflict, isBatchGuardError, expirySql, expiryFilter, attachAvailableBatches, batchRows, costSlices, changeBatch, confirmBatchPicks };
