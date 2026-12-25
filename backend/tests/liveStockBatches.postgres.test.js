const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const database = new URL(process.env.DATABASE_URL || "postgresql://invalid");
if (!["localhost", "127.0.0.1"].includes(database.hostname) || database.pathname !== "/dukapilot_test_batches") {
  throw new Error("Use a disposable local PostgreSQL database named dukapilot_test_batches");
}

const prisma = require("../src/lib/prisma");
const cachePath = require.resolve("../src/services/dashboard-cache.service");
require.cache[cachePath] = { id: cachePath, filename: cachePath, loaded: true, exports: {
  dashboardHistory: (_shopId, loader) => loader(),
  invalidateDashboardHistory: async () => {},
} };
const batches = require("../src/controllers/stockBatch.controller");
const receipts = require("../src/controllers/stockReceipt.controller");
const sales = require("../src/controllers/sale.controller");
const returns = require("../src/controllers/saleReturn.controller");
const products = require("../src/controllers/product.controller");
const dashboard = require("../src/controllers/dashboard.controller");
const notifications = require("../src/controllers/notification.controller");
const { startOfTanzaniaDay, tanzaniaDateKey } = require("../src/lib/businessTime");
const { isBatchGuardError } = require("../src/lib/stockBatches");

after(() => prisma.$disconnect());

async function invoke(handler, req) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; } };
  await handler(req, res, (error) => res.status(error.status || 500).json({ error: error.message }));
  return res;
}

async function shopFixture() {
  const key = randomUUID();
  const owner = await prisma.user.create({ data: { phone: `batch-test-${key}`, pin: "not-a-real-pin", name: "Batch test owner" } });
  const shop = await prisma.shop.create({ data: { userId: owner.id, name: "Disposable batch test", location: "Test", referralCode: key } });
  return { shop, user: { userId: owner.id, role: "MERCHANT" } };
}

function date(offset) { return tanzaniaDateKey(new Date(+startOfTanzaniaDay() + offset * 86400000)); }

test("batch inventory, POS, valuation, returns and retries reconcile in PostgreSQL", { timeout: 30000 }, async () => {
  const { shop, user } = await shopFixture();
  const { user: otherUser } = await shopFixture();
  const product = await prisma.product.create({ data: { shopId: shop.id, name: "Batch test milk", buyingPrice: 450, sellingPrice: 1000, currentStock: 3 } });
  const params = { id: product.id };
  const opening = { expectedStock: 3, openingBatches: [
    { code: "OLD", expiryDate: date(-1), quantity: 2, unitCost: 400 },
    { code: "TODAY", expiryDate: date(0), quantity: 1, unitCost: 450 },
  ] };
  assert.equal((await invoke(batches.enable, { user: { ...user, staffId: "not-owner" }, params, body: opening })).statusCode, 403);
  assert.equal((await invoke(batches.enable, { user: otherUser, params, body: opening })).statusCode, 404);
  assert.equal((await invoke(batches.enable, { user, params, body: opening })).statusCode, 200);
  assert.equal((await invoke(batches.enable, { user, params, body: opening })).data.reused, true);

  const entry = { productId: product.id, quantity: 3, unitCost: 500, receivedBatches: [{ code: "NEW", quantity: 3, expiryDate: date(10) }] };
  const receiptBody = { paymentMethod: "MPESA", requestKey: randomUUID(), transportCost: 2, items: [entry] };
  const missingBatch = await invoke(receipts.receive, { user, body: { ...receiptBody, items: [{ ...entry, receivedBatches: undefined }] } });
  assert.equal(missingBatch.statusCode, 409, JSON.stringify(missingBatch.data));
  const receipt = await invoke(receipts.receive, { user, body: receiptBody });
  assert.equal(receipt.statusCode, 201, JSON.stringify(receipt.data));
  assert.equal((await invoke(receipts.receive, { user, body: receiptBody })).statusCode, 200);
  const rawBatches = await prisma.stockBatch.findMany({ where: { productId: product.id } });
  const [old, today, fresh] = ["OLD", "TODAY", "NEW"].map((code) => rawBatches.find((batch) => batch.code === code));
  assert.equal(fresh.initialCost, 1502);
  const availability = await invoke(products.get, { user, params });
  assert.equal(availability.data.product.currentStock, 6);
  assert.equal(availability.data.product.sellableStock, 4);
  assert.equal(availability.data.product.batches[0].expired, true);
  assert.equal("remainingCost" in availability.data.product.batches[0], false);
  const summary = await invoke(products.getSummary, { user, query: {} });
  assert.equal(summary.statusCode, 200, JSON.stringify(summary.data));
  assert.equal(summary.data.summary.expired, 1);
  assert.equal(summary.data.summary.expiringSoon, 1);
  const expiredList = await invoke(products.list, { user, query: { expiryStatus: "EXPIRED" } });
  assert.equal(expiredList.statusCode, 200, JSON.stringify(expiredList.data));
  assert.deepEqual(expiredList.data.products.map(({ id }) => id), [product.id]);
  const stockStaff = { ...user, staffId: "read-only-stock", shopId: shop.id, permissions: { canViewStock: true } };
  const alerts = await invoke(notifications.list, { user: stockStaff });
  assert.equal(alerts.statusCode, 200, JSON.stringify(alerts.data));
  assert.deepEqual(alerts.data.items.map(({ id }) => id), ["stock-expired", "stock-expiring"]);

  const checkout = (batchPicks, quantity = 1, clientReference = randomUUID()) => invoke(sales.create, {
    user, body: { paymentMethod: "MPESA", clientReference, items: [{ productId: product.id, quantity, batchPicks }] },
  });
  assert.equal((await checkout(undefined)).statusCode, 409);
  assert.equal((await checkout([{ id: old.id, quantity: 1 }])).statusCode, 409);
  const picks = [{ id: today.id, quantity: 1 }, { id: fresh.id, quantity: 3 }];
  const key = randomUUID();
  const pair = await Promise.all([checkout(picks, 4, key), checkout(picks, 4, key)]);
  assert.deepEqual(pair.map((res) => res.statusCode).sort(), [200, 201], JSON.stringify(pair.map((res) => res.data)));
  const sale = pair[0].data.sale;
  assert.equal(sale.id, pair[1].data.sale.id);
  assert.equal(sale.profit, 4000 - 450 - 1502);
  assert.equal(sale.items.filter((line) => line.stockBatchId === fresh.id).reduce((sum, line) => sum + line.quantity * line.buyingPrice, 0), 1502);
  assert.equal((await checkout([{ id: fresh.id, quantity: 1 }])).statusCode, 409);
  let analytics = await invoke(dashboard.profitAnalytics, { user, query: { period: "month" } });
  assert.equal(analytics.statusCode, 200, JSON.stringify(analytics.data));
  assert.equal(analytics.data.summary.costOfGoodsSold, 1952);

  const returnedLine = sale.items.find((line) => line.stockBatchId === fresh.id && line.buyingPrice === 501);
  const returnParams = { id: sale.id };
  const returnBody = { requestKey: randomUUID(), reason: "Batch test refund", refundMethod: "MPESA", items: [{ saleItemId: returnedLine.id, quantity: 1, restockQuantity: 1, damagedQuantity: 0 }] };
  const refund = await invoke(returns.create, { user, params: returnParams, body: returnBody });
  assert.equal(refund.statusCode, 201, JSON.stringify(refund.data));
  assert.equal((await invoke(returns.create, { user, params: returnParams, body: returnBody })).statusCode, 200);
  const restored = await prisma.stockBatch.findUnique({ where: { id: fresh.id } });
  assert.equal(restored.remainingQuantity, 1);
  assert.equal(restored.remainingCost, 501);
  const reversal = await invoke(returns.reverse, { user, params: { ...returnParams, returnId: refund.data.saleReturn.id }, body: { requestKey: randomUUID(), reason: "Batch test reversal", recoveryMethod: "MPESA" } });
  assert.equal(reversal.statusCode, 201, JSON.stringify(reversal.data));
  const corrected = await prisma.stockBatch.findUnique({ where: { id: fresh.id } });
  assert.equal(corrected.remainingQuantity, 0);
  assert.equal(corrected.remainingCost, 0);

  const writeOff = { quantity: 2, reason: "Expired test batch", requestKey: randomUUID() };
  const writeOffParams = { ...params, batchId: old.id };
  assert.equal((await invoke(batches.removeUnits, { user, params: writeOffParams, body: writeOff })).statusCode, 201);
  assert.equal((await invoke(batches.removeUnits, { user, params: writeOffParams, body: writeOff })).statusCode, 200);
  const finalProduct = await prisma.product.findUnique({ where: params });
  assert.equal(finalProduct.currentStock, 0);
  assert.deepEqual((await invoke(notifications.list, { user: stockStaff })).data.items, []);
  assert.equal(await prisma.stockMovement.count({ where: { productId: product.id, stockBatchId: { not: null } } }), 6);
  await assert.rejects(prisma.product.update({ where: params, data: { currentStock: { increment: 1 } } }), isBatchGuardError);
  assert.equal((await prisma.product.findUnique({ where: params })).currentStock, 0);
  analytics = await invoke(dashboard.profitAnalytics, { user, query: { period: "month" } });
  assert.equal(analytics.data.summary.costOfGoodsSold, 1952);
});

test("a customer can return an expired batch without putting it back on sale", { timeout: 15000 }, async (t) => {
  const { shop, user } = await shopFixture();
  const product = await prisma.product.create({ data: { shopId: shop.id, name: "Short-date juice", buyingPrice: 400, sellingPrice: 1000, currentStock: 1 } });
  const params = { id: product.id };
  const opening = await invoke(batches.enable, { user, params, body: { expectedStock: 1, openingBatches: [{ quantity: 1, unitCost: 400, expiryDate: date(0) }] } });
  assert.equal(opening.statusCode, 200, JSON.stringify(opening.data));
  const batch = await prisma.stockBatch.findFirstOrThrow({ where: { productId: product.id } });
  const checkout = await invoke(sales.create, { user, body: { paymentMethod: "MPESA", items: [{ productId: product.id, quantity: 1, batchPicks: [{ id: batch.id, quantity: 1 }] }] } });
  assert.equal(checkout.statusCode, 201, JSON.stringify(checkout.data));
  const sale = checkout.data.sale;
  t.mock.timers.enable({ apis: ["Date"], now: +startOfTanzaniaDay() + 86400000 });
  try {
    const refund = (restockQuantity) => invoke(returns.create, { user, params: { id: sale.id }, body: {
      requestKey: randomUUID(), reason: "Return after expiry", refundMethod: "MPESA",
      items: [{ saleItemId: sale.items[0].id, quantity: 1, restockQuantity, damagedQuantity: 1 - restockQuantity }],
    } });
    assert.equal((await refund(1)).statusCode, 409);
    assert.equal((await refund(0)).statusCode, 201);
    assert.equal((await prisma.stockBatch.findUnique({ where: { id: batch.id } })).remainingQuantity, 0);
    assert.equal((await prisma.product.findUnique({ where: params })).currentStock, 0);
  } finally { t.mock.timers.reset(); }
});
