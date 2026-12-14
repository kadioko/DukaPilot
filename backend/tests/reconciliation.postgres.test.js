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

async function invoke(handler, user, body = {}, id, query = {}) {
  const res = { code: 200, set() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  await handler({ user, body, params: { id }, query }, res, error => {
    if (!error.status) throw error;
    res.code = error.status;
    res.data = error.message;
  });
  return res;
}

test("branch approval protects the selected quote, limits visibility and converts once under concurrent approval", async () => {
  const ctrl = require("../src/controllers/purchaseRequest.controller");
  const orders = require("../src/controllers/order.controller");
  const shop = await db.shop.create({ data: { user: { create: { name: "Owner", phone: randomUUID(), pin: "test" } },
    name: "Purchases", location: "TZ", referralCode: randomUUID() } });
  const shopId = shop.id;
  const owner = { userId: shop.userId, resolvedShopId: shopId };
  const branch = await db.shop.create({ data: { parentShopId: shopId, name: "Other", location: "TZ", referralCode: randomUUID() } });
  const other = { ...owner, resolvedShopId: branch.id };
  const staff = await db.staffMember.create({ data: { shopId, name: "Buyer" } });
  const buyer = { ...owner, staffId: staff.id };
  const supplier = await db.supplier.create({ data: { createdByShopId: shopId, name: "A", phone: randomUUID() } });
  const privateSupplier = await db.supplier.create({ data: { createdByShopId: branch.id, name: "B", phone: randomUUID() } });
  const product = await db.product.create({ data: { name: "Rice", shopId, buyingPrice: 1200, sellingPrice: 1500 } });
  const offer = { supplierId: supplier.id, delivery: 500, prices: { [product.id]: 1100 } };
  const body = { requestKey: randomUUID(), supplierId: supplier.id, offers: [offer],
    items: [{ productId: product.id, quantity: 2, unitPrice: 1100 }] };
  assert.equal((await invoke(ctrl.policy, buyer, { enabled: true })).code, 403);
  assert.equal((await invoke(ctrl.policy, owner, { enabled: true })).code, 200);
  for (const operation of [orders.create, orders.update, orders.reorder, orders.remove]) {
    assert.equal((await invoke(operation, buyer, body)).code, 403);
  }
  assert.equal((await invoke(ctrl.submit, buyer, { ...body, offers: [offer, { ...offer, supplierId: privateSupplier.id }] })).code, 404);
  assert.equal((await invoke(ctrl.submit, buyer, { ...body, offers: [{ ...offer, prices: { [product.id]: 1 } }] })).code, 400);
  const submitted = await invoke(ctrl.submit, buyer, body);
  assert.equal(submitted.code, 201);
  const { id } = submitted.data;
  assert.equal((await invoke(ctrl.submit, buyer, body)).data.id, id);
  assert.equal((await invoke(ctrl.submit, buyer, { ...body, note: "changed" })).code, 409);
  assert.equal((await invoke(ctrl.list, other)).data.requests.length, 0);
  assert.equal((await invoke(ctrl.list, owner)).data.requests[0].snapshot.quotes[0].total, 2700);
  const decision = { status: "APPROVED" };
  assert.equal((await invoke(ctrl.decide, buyer, decision, id)).code, 403);
  assert.equal((await invoke(ctrl.decide, other, decision, id)).code, 404);
  assert.equal(await db.order.count({ where: { shopId } }), 0);
  const [a, b] = await Promise.all([invoke(ctrl.decide, owner, decision, id), invoke(ctrl.decide, owner, decision, id)]);
  assert.equal(a.data.request.orderId, b.data.request.orderId);
  const made = await db.order.findMany({ where: { shopId } });
  assert.equal(made.length, 1);
  assert.equal(made[0].totalAmount, 2200);
  assert.equal((await invoke(orders.update, owner, body, made[0].id)).code, 409);
  assert.equal((await invoke(orders.remove, owner, {}, made[0].id)).code, 409);
  assert.equal((await invoke(ctrl.decide, owner, { status: "REJECTED", reason: "late" }, id)).code, 409);
  const second = await invoke(ctrl.submit, buyer, { ...body, requestKey: randomUUID() });
  assert.equal((await invoke(ctrl.decide, owner, { status: "REJECTED" }, second.data.id)).code, 400);
  assert.equal((await invoke(ctrl.decide, owner, { status: "REJECTED", reason: "Over budget" }, second.data.id)).code, 200);
  assert.equal((await invoke(ctrl.list, buyer, {}, null, { history: "true" })).data.requests.length, 2);
  assert.equal(await db.order.count({ where: { shopId } }), 1);
});

test("collection snapshots preserve variances and require independent sign-off on the latest unchanged revision", async () => {
  const ctrl = require("../src/controllers/collectionReview.controller");
  const shop = await db.shop.create({ data: { user: { create: { name: "Owner", phone: randomUUID(), pin: "test" } },
    name: "Closing", location: "TZ", referralCode: randomUUID() } });
  const owner = { userId: shop.userId, resolvedShopId: shop.id };
  const manager = { ...owner, staffId: randomUUID() };
  const day = "2025-10-04";
  const load = async () => (await invoke(ctrl.list, owner, {}, null, { day })).data;
  const initial = await load();
  const actual = Object.fromEntries(initial.methods.map(m => [m.method, m.net]));
  actual.BANK = 200;
  const input = { day, actual, requestKey: randomUUID(), revision: initial.revision };
  assert.equal((await invoke(ctrl.save, manager, input)).code, 400);
  input.note = "Pending transfer";
  const saved = await invoke(ctrl.save, manager, input);
  assert.equal(saved.code, 201);
  const { id } = saved.data;
  assert.equal((await invoke(ctrl.save, manager, input)).data.id, id);
  assert.equal((await invoke(ctrl.save, manager, { ...input, note: "Changed" })).code, 409);
  assert.equal((await invoke(ctrl.approve, manager, {}, id)).code, 403);
  assert.equal((await invoke(ctrl.approve, { ...owner, resolvedShopId: randomUUID() }, {}, id)).code, 404);
  await db.sale.create({ data: { shopId: shop.id, totalAmount: 200, paymentMethod: "BANK", createdAt: new Date(day + "T08:00:00Z") } });
  assert.equal((await invoke(ctrl.approve, owner, {}, id)).code, 409);
  assert.equal((await invoke(ctrl.save, manager, { ...input, requestKey: randomUUID() })).code, 409);
  const current = await load();
  assert.equal(current.reviews[0].stale, true);
  assert.equal(current.reviews[0].methods.find(m => m.method === "BANK").difference, 200);
  const second = await invoke(ctrl.save, manager, { ...input, revision: current.revision, requestKey: randomUUID(), note: "" });
  assert.equal((await invoke(ctrl.approve, owner, {}, second.data.id)).code, 200);
  assert.equal((await invoke(ctrl.approve, owner, {}, second.data.id)).code, 200);
  assert.ok((await load()).reviews[0].approvedAt);
});

test("manual journal balances by branch, locks dates and preserves reversal history", async () => {
  const journal = require("../src/controllers/journal.controller");
  const shop = await db.shop.create({ data: { user: { create: { name: "Owner", phone: randomUUID(), pin: "test" } },
    name: "Ledger", location: "TZ", referralCode: randomUUID() } });
  const otherShop = await db.shop.create({ data: { parentShopId: shop.id, name: "Other", location: "TZ", referralCode: randomUUID() } });
  const owner = { userId: shop.userId, resolvedShopId: shop.id };
  const other = { ...owner, resolvedShopId: otherShop.id };
  const staff = { ...owner, staffId: randomUUID() };
  const day = "2025-10-08";
  const report = async (user, query = { day }) => (await invoke(journal.report, user, {}, null, query)).data;
  const opening = { requestKey: randomUUID(), day, memo: "Opening cash", debit: "CASH", credit: "CAPITAL", amount: 5000 };
  assert.equal((await invoke(journal.report, staff)).code, 403);
  assert.equal((await invoke(journal.post, staff, opening)).code, 403);
  assert.equal((await invoke(journal.close, staff, { day, confirm: true })).code, 403);
  for (const invalid of [{ amount: -1 }, { amount: 0.5 }, { debit: "CAPITAL" }, { credit: "BAD" }, { memo: "" }]) {
    assert.equal((await invoke(journal.post, owner, { ...opening, ...invalid })).code, 400);
  }
  const first = await invoke(journal.post, owner, opening);
  assert.equal(first.code, 201);
  assert.equal((await invoke(journal.post, owner, opening)).data.entry.id, first.data.entry.id);
  assert.equal((await invoke(journal.post, owner, { ...opening, amount: 4000 })).code, 409);
  const add = (debit, credit, amount) => invoke(journal.post, owner, { ...opening, debit, credit, amount, requestKey: randomUUID() });
  await add("BANK", "LOANS", 3000);
  await add("CASH", "SALES", 1000);
  const cost = await add("EXPENSES", "CASH", 500);
  const totals = await report(owner);
  assert.equal(totals.assets, 8500);
  assert.equal(totals.liabilities, 3000);
  assert.equal(totals.equity, 5500);
  assert.equal(totals.profit, 500);
  assert.equal(totals.debitTotal, totals.creditTotal);
  assert.equal((await report(other)).entries.length, 0);
  assert.equal((await report(owner, { day, account: "BANK" })).entries.length, 1);
  assert.equal((await invoke(journal.close, owner, { day, confirm: true })).code, 200);
  assert.equal((await add("CASH", "SALES", 500)).code, 409);
  const correction = { day: "2025-10-09", memo: "Cost corrected", reversalOfId: cost.data.entry.id, requestKey: randomUUID() };
  assert.equal((await invoke(journal.post, other, correction)).code, 404);
  const results = await Promise.all([invoke(journal.post, owner, correction), invoke(journal.post, owner, { ...correction, requestKey: randomUUID() })]);
  assert.deepEqual(results.map(result => result.code).sort(), [201, 409]);
  assert.equal((await report(owner)).profit, 500);
  assert.equal((await report(owner, { day: correction.day })).profit, 1000);
  assert.equal((await report(owner, { day: correction.day })).entries.length, 5);
});

test("a verified billing report closes atomically, and a duplicate or stale report never extends twice", async () => {
  const { adminRecordPayment } = require("../src/controllers/subscription.controller");
  const { getAllReports, getMyReports } = require("../src/controllers/report.controller");
  const createShop = () => db.shop.create({ data: { user: { create: { name: "Merchant", phone: randomUUID(), pin: "test" } },
    name: "Billing test", location: "TZ", referralCode: randomUUID() } });
  const owner = await createShop();
  const shopId = owner.id;
  const other = await createShop();
  const makeReport = () => db.report.create({ data: { userId: owner.userId, type: "BILLING", title: "Payment", description: "Receipt" } });
  const report = await makeReport();
  const reference = randomUUID();
  const admin = { userId: randomUUID(), role: "ADMIN" };
  const record = (overrides = {}, target = shopId) => invoke(
    (req, res, next) => adminRecordPayment({ ...req, params: { shopId: target } }, res, next),
    admin, { plan: "BASIC", amount: 15000, months: 1, method: "BANK", reference, sourceReportId: report.id, ...overrides });
  assert.equal((await record({}, other.id)).code, 409);
  assert.equal((await record({ reference: "REPORT-123456" })).code, 400);
  assert.equal((await record({ kind: "invalid" })).code, 400);
  assert.equal((await db.report.findUnique({ where: { id: report.id } })).status, "OPEN");
  const paid = await record();
  assert.equal(paid.code, 201);
  const replay = await record();
  assert.equal(replay.data.reused, true);
  assert.deepEqual(replay.data.shop.subscriptionEndsAt, paid.data.shop.subscriptionEndsAt);
  const stale = await makeReport();
  await db.report.update({ where: { id: stale.id }, data: { status: "RESOLVED" } });
  assert.equal((await record({ sourceReportId: stale.id, reference: randomUUID() })).code, 409);
  const another = await makeReport();
  assert.equal((await record({ sourceReportId: another.id, reference: reference.toUpperCase() })).data.reused, true);
  assert.equal(await db.subscriptionPayment.count({ where: { shopId } }), 1);
  const reports = (await invoke(getAllReports, admin, {}, null, { userId: owner.userId })).data.reports;
  assert.equal(reports.find(r => r.id === another.id).status, "OPEN");
  const closed = reports.find(r => r.id === report.id);
  assert.equal(closed.status, "RESOLVED");
  assert.equal(closed.user.shop.subscriptionPayments[0].sourceReportId, report.id);
  const mine = (await invoke(getMyReports, owner)).data.reports;
  assert.equal(mine[0].user.shop.subscriptionPayments, undefined);
});
