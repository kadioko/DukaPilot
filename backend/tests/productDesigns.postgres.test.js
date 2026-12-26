const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const database = new URL(process.env.DATABASE_URL || "postgresql://invalid");
if (!["localhost", "127.0.0.1"].includes(database.hostname) || database.pathname !== "/dukapilot_test_designs") {
  throw new Error("Use a disposable local PostgreSQL database named dukapilot_test_designs.");
}
const prisma = require("../src/lib/prisma");
const designs = require("../src/controllers/productDesign.controller");
const sales = require("../src/controllers/sale.controller");
const returns = require("../src/controllers/saleReturn.controller");
const receipts = require("../src/controllers/stockReceipt.controller");
after(() => prisma.$disconnect());

async function invoke(handler, req) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(payload) { this.payload = payload; return this; } };
  await handler({ params: {}, query: {}, ...req }, res, (error) => res.status(error.status || 500).json({ error: error.message }));
  return res;
}

async function fixture(parentShopId) {
  const key = randomUUID();
  const owner = !parentShopId ? await prisma.user.create({ data: { phone: `design-test-${key}`, pin: "not-a-login", name: "Design test owner" } }) : null;
  const shop = await prisma.shop.create({ data: { userId: owner?.id, parentShopId, name: "Local design fixture", location: "Test", referralCode: key } });
  return { shop, user: owner ? { userId: owner.id, role: "MERCHANT" } : null };
}

test("opt-in designs share price and retain size-specific sales, returns and linked stock", { timeout: 30000 }, async () => {
  const { shop, user } = await fixture();
  const { shop: branch } = await fixture(shop.id);
  const other = await fixture();
  const existing = await prisma.product.create({ data: { shopId: shop.id, name: "Old size 26", currentStock: 3, sellingPrice: 10000, buyingPrice: 6000 } });
  const body = { name: "Test sneakers", sellingPrice: 10000, requestKey: randomUUID(), variants: [
    { size: "26", productId: existing.id }, { size: "27", colour: "BLACK", quantity: 4, buyingPrice: 6000 },
  ] };
  assert.equal((await invoke(designs.list, { user })).payload.enabled, false);
  assert.equal((await invoke(designs.create, { user, body })).statusCode, 403);
  assert.equal((await invoke(designs.updateSetting, { user: { ...user, staffId: "staff" }, body: { enabled: true } })).statusCode, 403);
  assert.equal((await invoke(designs.updateSetting, { user, body: { enabled: true } })).statusCode, 200);
  const conflict = await invoke(designs.create, { user, body: { ...body, variants: [...body.variants, { size: "27", colour: "black", quantity: 1, buyingPrice: 1 }] } });
  assert.equal(conflict.statusCode, 400);
  const invalidBranch = await invoke(designs.create, { user: { ...user, requestedShopId: branch.id }, body });
  assert.equal(invalidBranch.statusCode, 409);
  const created = await invoke(designs.create, { user, body });
  assert.equal(created.statusCode, 201, JSON.stringify(created.payload));
  assert.equal((await invoke(designs.create, { user, body })).payload.id, created.payload.id);
  const params = { designId: created.payload.id };
  const options = await invoke(designs.options, { user, params });
  assert.deepEqual(options.payload.products.map((product) => product.currentStock), [3, 4]);
  assert.equal(options.payload.products[0].id, existing.id);
  const size27 = options.payload.products[1];
  assert.equal((await invoke(designs.options, { user: other.user, params })).payload.products.length, 0);
  assert.equal((await invoke(designs.update, { user: other.user, params, body: { sellingPrice: 1 } })).statusCode, 404);
  assert.equal((await invoke(designs.update, { user, params, body: { sellingPrice: 12000 } })).statusCode, 200);
  await assert.rejects(prisma.product.update({ where: { id: size27.id }, data: { sellingPrice: 1 } }), { code: "P2003" });
  await invoke(designs.updateSetting, { user, body: { enabled: false } });
  assert.equal((await invoke(designs.update, { user, params, body: { sellingPrice: 12000, variants: [{ size: "28", quantity: 1, buyingPrice: 6000 }] } })).statusCode, 403);
  const checkout = await invoke(sales.create, { user, body: { paymentMethod: "MPESA", items: [{ productId: size27.id, quantity: 1, unitPrice: 12000 }] } });
  assert.equal(checkout.statusCode, 201, JSON.stringify(checkout.payload));
  const sale = checkout.payload.sale;
  assert.equal(sale.totalAmount, 12000);
  assert.equal((await prisma.product.findUnique({ where: { id: size27.id } })).currentStock, 3);
  assert.equal((await prisma.product.findUnique({ where: { id: existing.id } })).currentStock, 3);
  const refund = await invoke(returns.create, { user, params: { id: sale.id }, body: { requestKey: randomUUID(), reason: "Test wrong size", refundMethod: "MPESA",
    items: [{ saleItemId: sale.items[0].id, quantity: 1, restockQuantity: 1, damagedQuantity: 0 }] } });
  assert.equal(refund.statusCode, 201, JSON.stringify(refund.payload));
  assert.equal((await prisma.product.findUnique({ where: { id: size27.id } })).currentStock, 4);
  const received = await invoke(receipts.receive, { user, body: { paymentMethod: "MPESA", requestKey: randomUUID(),
    items: [{ productId: size27.id, quantity: 2, unitCost: 6500 }] } });
  assert.equal(received.statusCode, 201, JSON.stringify(received.payload));
  const currentSize = await prisma.product.findUnique({ where: { id: size27.id } });
  assert.equal(currentSize.currentStock, 6);
  assert.equal(currentSize.sellingPrice, 12000);
  assert.equal((await prisma.product.findUnique({ where: { id: existing.id } })).currentStock, 3);
});
