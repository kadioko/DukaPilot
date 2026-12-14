const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const connection = new URL(process.env.DATABASE_URL || "postgresql://invalid");
if (!["localhost", "127.0.0.1"].includes(connection.hostname) || !connection.pathname.startsWith("/dukapilot_test")) {
  throw new Error("Use a local dukapilot_test database");
}
const db = require("../src/lib/prisma");
const { runSweep, sweepHealth } = require("../src/services/paymentSweep.service");
const { dailyCollections } = require("../src/services/dailyCollections.service");
const { merchantMetrics } = require("../src/services/merchantMetrics.service");
test.after(() => db.$disconnect());

test("only one scheduled reconciliation runs and failed attempts remain visible", async () => {
  const result = await runSweep("test", async () => {
    assert.deepEqual(await runSweep("test", () => assert.fail("duplicate worker")), { busy: true });
    return { outcome: "REVIEW", checked: 1, review: 1, pending: 0 };
  });
  assert.equal(result.review, 1);
  assert.equal((await sweepHealth()).stale, false);
  assert.equal((await sweepHealth(Date.now() + 20 * 60_000)).stale, true);
  await assert.rejects(runSweep("test", async () => { throw new Error("mock failure"); }), /mock failure/);
  assert.equal((await sweepHealth()).recent[0].outcome, "ERROR");
});

test("branch collections use original quotation dates, exclude credit sales, flag refs and count a recovery", async () => {
  const day = "2025-10-02";
  const when = new Date(day + "T06:00:00Z");
  const root = await db.shop.create({ data: { user: { create: { name: "Test", phone: randomUUID(), pin: "test" } }, name: "Root", location: "TZ", referralCode: randomUUID(), createdAt: new Date("2025-10-01T06:00:00Z") } });
  const shop = await db.shop.create({ data: { parentShopId: root.id, name: "Branch", location: "TZ", referralCode: randomUUID() } });
  const shopId = shop.id;
  const customer = await db.customer.create({ data: { shopId, name: "Customer" } });
  const quote = await db.quotation.create({ data: { shopId, quotationNumber: "Q-1", customerId: customer.id, projectTitle: "Test", createdById: "owner", lastEditedById: "owner" } });
  const base = { shopId, createdAt: when, paymentMethod: "MPESA", paymentRef: " abc ", totalAmount: 2000 };
  const sale = await db.sale.create({ data: base });
  await db.sale.createMany({ data: [
    { ...base, paymentMethod: "CREDIT" }, { ...base, status: "VOIDED" },
    { ...base, shopId: root.id }, { ...base, quotationId: quote.id },
    { ...base, createdAt: new Date("2025-10-02T21:00:00Z") },
    { ...base, paymentRef: "ABC" }, { ...base, paymentRef: null },
  ] });
  const debt = await db.debt.create({ data: { shopId, customerPhone: "test", amount: 3000 } });
  const linked = await db.debtPayment.create({ data: { debtId: debt.id, amount: 300, paymentMethod: "MPESA", createdAt: when } });
  await db.quotationPayment.create({ data: { quotationId: quote.id, debtPaymentId: linked.id, amount: 300, paymentMethod: "MPESA", paidAt: new Date("2025-10-01T10:00:00Z"), recordedById: "owner" } });
  const refund = await db.saleReturn.create({ data: { shopId, saleId: sale.id, reason: "test", totalAmount: 500, refundAmount: 500, refundMethod: "MPESA", paymentRef: "R", requestKey: randomUUID(), requestHash: "test", createdAt: when } });
  await db.saleReturnReversal.create({ data: { shopId, saleReturnId: refund.id, totalAmount: 500, reason: "test", refundRecoveredAmount: 500, recoveryMethod: "BANK", paymentRef: "bank", createdAt: when, requestKey: randomUUID(), requestHash: "test" } });
  const { methods } = await dailyCollections(db, shopId, day);
  assert.deepEqual(methods.find(m => m.method === "MPESA"), { method: "MPESA", net: 5500, count: 4, missing: 1, duplicates: 1 });
  assert.equal(methods.find(m => m.method === "BANK").net, 500);
  assert.equal((await dailyCollections(db, shopId, "2025-10-01")).methods.find(m => m.method === "MPESA").net, 300);
  await db.shop.update({ where: { id: root.id }, data: { plan: "PRO", additionalBranchSlots: 2, subscriptionEndsAt: new Date("2025-11-01T00:00:00Z") } });
  await db.subscriptionPayment.create({ data: { shopId: root.id, amount: 55000, plan: "PRO", paidAt: when } });
  const stats = await merchantMetrics(db, new Date("2025-10-11T12:00:00Z"));
  assert.equal(stats.monthlyPlanValue, 55000);
  assert.equal(stats.converted, 1);
  assert.equal(stats.nextDay, 1);
  assert.equal(stats.medianMinutes, 1440);
});

test("a late online checkout initiation cannot undo a concurrent confirmation", async () => {
  const shop = await db.shop.create({ data: {
    name: "Test Checkout", location: "TZ", referralCode: randomUUID(),
    user: { create: { name: "Test", phone: randomUUID(), pin: "test" } },
  } });
  const pending = await db.subscriptionCheckout.create({ data: {
    shopId: shop.id, requestKey: randomUUID(), phone: "+255700000000", plan: "BASIC", amount: 15000,
  } });
  const provider = require("../src/lib/ntzs");
  const original = provider.request;
  const providerId = randomUUID();
  try {
    provider.request = async () => {
      await db.subscriptionCheckout.update({ where: { id: pending.id }, data: { status: "CONFIRMED", providerId } });
      return { id: providerId };
    };
    const checkout = require("../src/controllers/subscriptionCheckout.controller");
    const result = await checkout.initiateProviderCheckout(pending);
    assert.equal(result.status, "CONFIRMED");
    assert.equal(result.providerId, providerId);
  } finally { provider.request = original; }
});

test("a demo wallet cannot initiate real operations and held transfers stay visible without a provider call", async () => {
  const owner = await db.user.create({ data: { name: "Test", phone: randomUUID(), pin: "test" } });
  const shop = await db.shop.create({ data: { userId: owner.id, isDemo: true, name: "Demo", location: "TZ", referralCode: randomUUID() } });
  const wallet = await db.merchantWallet.create({ data: { businessShopId: shop.id, balanceTzs: 10000 } });
  const transaction = await db.merchantWalletTransaction.create({ data: {
    walletId: wallet.id, shopId: shop.id, kind: "SUBSCRIPTION", status: "COMPLETED", amountTzs: 15000,
    requestKey: randomUUID(), failureCode: "insufficient_balance", providerStatus: "review",
  } });
  const controller = require("../src/controllers/merchantWallet.controller");
  const service = require("../src/services/merchantWallet.service");
  const provider = require("../src/lib/ntzs");
  const oldRequest = provider.request;
  let calls = 0;
  provider.request = async () => { calls++; throw new Error("unplanned provider request"); };
  try {
    const user = { role: "MERCHANT", userId: owner.id, businessShopId: shop.id };
    for (const method of ["deposit", "withdrawal", "withdrawalQuote", "subscriptionPayment", "reconcileOwn"]) {
      let refused;
      await controller[method]({ user, body: {} }, {}, (error) => { refused = error.status; });
      assert.equal(refused, 403, method);
    }
    const checkout = require("../src/controllers/subscriptionCheckout.controller");
    let config;
    await checkout.getCheckoutConfig({ user }, { json(value) { config = value; } }, error => { throw error; });
    assert.equal(config.enabled, false);
    assert.equal(config.pending, null);
    let blocked;
    await checkout.retryCheckout({ user, params: { id: randomUUID() } }, {}, error => { blocked = error.status; });
    assert.equal(blocked, 403);
    const panel = await service.listAdminTransactions({ status: "TREASURY_REVIEW", search: shop.name });
    assert.equal(panel.transactions[0].id, transaction.id);
    assert.equal(panel.transactions[0].shop.isDemo, true);
    const result = await runSweep("test");
    assert.equal(result.outcome, "REVIEW");
    assert.ok(result.review >= 1);
    assert.equal(calls, 0);
    let response;
    await controller.adminReconcile({ params: { id: transaction.id }, body: {}, user: {} }, {
      status(value) { response = value; return this; }, json() {},
    }, (error) => { throw error; });
    assert.equal(response, 409);
  } finally { provider.request = oldRequest; }
});
