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
  const expiredOffers = [{ ...offer, expiresOn: "2025-01-01" }];
  assert.equal((await invoke(ctrl.submit, buyer, { ...body, offers: expiredOffers })).code, 409);
  assert.equal((await invoke(ctrl.submit, buyer, { ...body, offers: [{ ...offer, expiresOn: "2026-02-30" }] })).code, 400);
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
  const pending = await db.purchaseRequest.findUniqueOrThrow({ where: { id } });
  await db.purchaseRequest.update({ where: { id }, data: { snapshot: { ...pending.snapshot, quotes: expiredOffers } } });
  assert.equal((await invoke(ctrl.decide, owner, decision, id)).code, 409);
  await db.purchaseRequest.update({ where: { id }, data: { snapshot: pending.snapshot } });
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

  const incoming = require("../src/controllers/stockReceipt.controller");
  assert.equal((await invoke(ctrl.policy, buyer, { requireOrderForStaffReceiving: false })).code, 403);
  assert.equal((await invoke(ctrl.policy, owner, { staffPurchaseLimit: -1 })).code, 400);
  assert.equal((await invoke(ctrl.policy, owner, { enabled: false, staffPurchaseLimit: 2200, requireOrderForStaffReceiving: true })).code, 200);
  assert.equal((await invoke(orders.create, buyer, { ...body, quoteExpiresOn: "2025-01-01" })).code, 409);
  const direct = await invoke(orders.create, buyer, body);
  assert.equal(direct.code, 201);
  const tooMuch = { ...body, items: [{ productId: product.id, quantity: 3, unitPrice: 1100 }] };
  assert.equal((await invoke(orders.create, buyer, tooMuch)).code, 403);
  assert.equal((await invoke(orders.update, buyer, tooMuch, direct.data.order.id)).code, 403);
  assert.equal((await invoke(orders.reorder, buyer, {}, direct.data.order.id)).code, 403);
  const receipt = { supplierId: supplier.id, requestKey: randomUUID(), paymentMethod: "CREDIT",
    paidAtReceipt: 0, items: [{ productId: product.id, quantity: 1, unitCost: 1100 }] };
  assert.equal((await invoke(incoming.receive, buyer, receipt)).code, 403);
  assert.equal((await invoke(incoming.receive, buyer, { ...receipt, sourceOrderId: direct.data.order.id })).code, 201);
  assert.equal((await invoke(incoming.receive, owner, { ...receipt, requestKey: randomUUID() })).code, 201);
  const { performance } = require("../src/controllers/supplierPerformance.controller");
  const today = require("../src/lib/businessTime").tanzaniaDateKey();
  const period = { from: today, through: today };
  await db.order.update({ where: { id: direct.data.order.id }, data: { createdAt: new Date(today + "T00:00:00+03:00") } });
  const performanceResult = await invoke(performance, buyer, {}, null, period);
  assert.equal(performanceResult.code, 200);
  assert.equal(performanceResult.data.suppliers[0].name, supplier.name);
  assert.equal(performanceResult.data.suppliers[0].orders, 2);
  assert.equal(performanceResult.data.suppliers[0].measured, 1);
  assert.equal(performanceResult.data.suppliers[0].receivedValue, "2200");
  assert.deepEqual((await invoke(performance, other, {}, null, period)).data.suppliers, []);
  assert.equal((await invoke(performance, owner, {}, null, { ...period, from: "2020-01-01" })).code, 400);
  const otherPolicy = (await invoke(orders.list, other)).data;
  assert.equal(otherPolicy.staffPurchaseLimit, null);
  assert.equal(otherPolicy.requireOrderForStaffReceiving, false);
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

async function autoFixture() {
  const journal = require("../src/controllers/journal.controller");
  const shop = await db.shop.create({ data: { user: { create: { name: "Owner", phone: randomUUID(), pin: "test" } },
    name: "Automatic", location: "TZ", referralCode: randomUUID() } });
  const shopId = shop.id;
  const owner = { userId: shop.userId, resolvedShopId: shopId };
  let version;
  const enable = async (opening = {}) => {
    version ??= (await invoke(journal.opening, owner)).data.version;
    return invoke(journal.enable, owner, { confirm: true, shopId, version, opening });
  };
  const report = async (query = {}) => (await invoke(journal.report, owner, {}, null, query)).data;
  const net = async () => Object.fromEntries((await report()).accounts.map(a => [a.code, a.debit - a.credit]));
  return { journal, owner, shopId, enable, report, net };
}

test("owner activation is branch-scoped and repeatable, sale and debt payments post once, void and returns preserve history", async () => {
  const { journal, owner, shopId, enable, report, net } = await autoFixture();
  const branch = await db.shop.create({ data: { parentShopId: shopId, name: "Child", location: "TZ", referralCode: randomUUID() } });
  const before = await db.sale.create({ data: { shopId, totalAmount: 500 } });
  assert.equal((await invoke(journal.enable, { ...owner, staffId: "staff" }, { confirm: true, shopId })).code, 403);
  assert.equal((await invoke(journal.enable, owner, { confirm: true, shopId: branch.id })).code, 400);
  assert.equal((await invoke(journal.enable, owner, { shopId })).code, 400);
  const first = await enable();
  assert.ok(first.data.automaticBooksFrom);
  assert.deepEqual((await enable()).data, first.data);
  await db.sale.update({ where: { id: before.id }, data: { status: "VOIDED" } });
  await db.sale.create({ data: { shopId: branch.id, totalAmount: 500 } });
  assert.equal(await db.journalEntry.count({ where: { shopId: branch.id } }), 0);
  await assert.rejects(db.$transaction(async tx => {
    await tx.sale.create({ data: { shopId, totalAmount: 999 } });
    throw new Error("rollback");
  }), /rollback/);
  assert.equal((await report()).entries.length, 0);
  const product = await db.product.create({ data: { shopId, name: "Bag", buyingPrice: 200, sellingPrice: 500 } });
  const data = { shopId, totalAmount: 1000, items: { create: { quantity: 2, unitPrice: 500, buyingPrice: 200, totalPrice: 1000, productId: product.id } } };
  const sale = await db.sale.create({ data });
  const posted = await report();
  assert.equal(posted.profit, 600);
  assert.equal(posted.entries.length, 2);
  assert.equal((await invoke(journal.post, owner, { requestKey: randomUUID(), day: posted.day, memo: "Test", reversalOfId: posted.entries[0].id })).code, 409);
  await db.sale.update({ where: { id: sale.id }, data: { status: "VOIDED" } });
  assert.equal((await report()).debitTotal, 0);
  const credit = await db.sale.create({ data: { ...data, paymentMethod: "CREDIT" }, include: { items: true } });
  const debt = await db.debt.create({ data: { shopId, saleId: credit.id, amount: 1000, customerPhone: "123" } });
  await db.debtPayment.create({ data: { debtId: debt.id, amount: 700, paymentMethod: "MPESA" } });
  assert.equal((await net()).RECEIVABLES, 300);
  assert.equal((await report()).profit, 600);
  const returned = await db.saleReturn.create({ data: { shopId, saleId: credit.id, totalAmount: 500,
    debtReduction: 300, refundAmount: 200, refundMethod: "MPESA", requestKey: randomUUID(), requestHash: "hash",
    reason: "test", items: { create: { saleItemId: credit.items[0].id, quantity: 1, restockQuantity: 1, buyingPrice: 200, unitPrice: 500, totalAmount: 500 } } } });
  assert.equal((await net()).MOBILE, 500);
  assert.equal((await net()).RECEIVABLES, 0);
  assert.equal((await report()).profit, 300);
  await db.saleReturnReversal.create({ data: { shopId, saleReturnId: returned.id, totalAmount: 500, reason: "test",
    debtRestored: 300, refundRecoveredAmount: 200, recoveryMethod: "BANK", requestKey: randomUUID(), requestHash: "hash" } });
  assert.equal((await net()).BANK, 200);
  assert.equal((await net()).INVENTORY, -400);
  assert.equal((await report()).profit, 600);
});

test("landed purchases, corrected partial payments and paid expenses balance across closed periods", async () => {
  const { shopId, enable, report, net } = await autoFixture();
  const old = await db.expense.create({ data: { shopId, title: "Before", amount: 150 } });
  await enable();
  await db.expense.delete({ where: { id: old.id } });
  assert.equal((await report()).entries.length, 0);
  const receipt = await db.stockReceipt.create({ data: { shopId, totalLandedCost: 2000, totalProductCost: 1800, paymentMethod: "MPESA", paidAtReceipt: 400 } });
  await db.stockReceipt.update({ where: { id: receipt.id }, data: { totalLandedCost: 2100 } });
  await db.stockReceiptPaymentCorrection.create({ data: { shopId, stockReceiptId: receipt.id, previousAmount: 400,
    correctedAmount: 600, previousMethod: "MPESA", correctedMethod: "BANK", requestKey: randomUUID(), requestHash: "hash", note: "Bank" } });
  const n = await net();
  assert.equal(n.INVENTORY, 2100);
  assert.equal(n.PAYABLES, -1500);
  assert.equal(n.CASH, 0);
  assert.equal(n.MOBILE, 0);
  assert.equal(n.BANK, -600);
  const date = new Date("2025-10-01T21:30:00Z");
  await db.shop.update({ where: { id: shopId }, data: { automaticBooksFrom: new Date("2025-10-01") } });
  const expense = await db.expense.create({ data: { shopId, title: "Fuel", spentAt: date, amount: 300 } });
  const snapshot = () => report({ day: "2025-10-02" });
  assert.equal((await snapshot()).profit, -300);
  await db.shop.update({ where: { id: shopId }, data: { journalClosedThrough: new Date("2025-10-02") } });
  await db.expense.update({ where: { id: expense.id }, data: { amount: 250, paymentMethod: "AIRTEL_MONEY" } });
  await db.expense.update({ where: { id: expense.id }, data: { title: "Note" } });
  assert.equal((await net()).MOBILE, -250);
  assert.equal((await net()).CASH, 0);
  assert.equal((await report({ day: "2025-10-03" })).profit, -250);
  await db.expense.delete({ where: { id: expense.id } });
  assert.equal((await snapshot()).profit, -300);
  assert.equal((await report()).profit, 0);
  assert.equal(await db.journalEntry.count({ where: { shopId, sourceId: expense.id } }), 4);
});

test("quote deposits move to converted sales without recording a second collection", async () => {
  const { shopId, enable, net } = await autoFixture();
  await enable();
  const customer = await db.customer.create({ data: { shopId, name: "Customer" } });
  for (const paid of [300, 1000]) {
    const quote = await db.quotation.create({ data: { shopId, quotationNumber: randomUUID(), customerId: customer.id,
      projectTitle: "Test", createdById: "owner", lastEditedById: "owner", totalAmount: 1000, taxAmount: 100, amountPaid: paid } });
    await db.quotationPayment.create({ data: { quotationId: quote.id, amount: paid, paymentMethod: "BANK", recordedById: "owner" } });
    assert.equal((await net()).DEPOSITS, -paid);
    const sale = await db.sale.create({ data: { shopId, totalAmount: 1000, paymentMethod: paid < 1000 ? "CREDIT" : "BANK", quotationId: quote.id } });
    if (paid < 1000) {
      const debt = await db.debt.create({ data: { shopId, customerPhone: "123", amount: 1000, saleId: sale.id } });
      await db.debtPayment.create({ data: { debtId: debt.id, amount: paid, paymentMethod: "BANK", isDepositTransfer: true } });
      await db.quotationPayment.create({ data: { quotationId: quote.id, amount: 700, paymentMethod: "MPESA", recordedById: "owner" } });
      await db.debtPayment.create({ data: { debtId: debt.id, amount: 700, paymentMethod: "MPESA" } });
    }
    assert.equal((await net()).DEPOSITS, 0);
  }
  const result = await net();
  assert.equal(result.BANK, 1300);
  assert.equal(result.MOBILE, 700);
  assert.equal(result.SALES, -1800);
  assert.equal(result.TAX_DUE, -200);
  assert.equal(result.RECEIVABLES, 0);
});

test("opening balances are verified once, scoped to the branch and protected against stale previews", async () => {
  const { journal, owner, shopId, report } = await autoFixture();
  const preview = async () => (await invoke(journal.opening, owner)).data;
  const staff = { ...owner, staffId: "cashier" };
  assert.equal((await invoke(journal.opening, staff)).code, 403);
  assert.equal((await invoke(journal.financials, staff)).code, 403);
  const first = await preview();
  assert.equal(first.existing, 0);
  await db.product.create({ data: { shopId, name: "Rice", currentStock: 2, buyingPrice: 2500, sellingPrice: 3000 } });
  await db.debt.create({ data: { shopId, customerPhone: "test", amount: 2000, amountPaid: 500, status: "PARTIAL" } });
  await db.stockReceipt.create({ data: { shopId, totalProductCost: 5000, totalLandedCost: 5000, paidAtReceipt: 1000 } });
  const second = await preview();
  assert.deepEqual(second.suggested, { INVENTORY: 5000, RECEIVABLES: 1500, PAYABLES: 4000, DEPOSITS: 0 });
  const opening = { ...second.suggested, CASH: 500, BANK: 2000 };
  const start = (version, amounts) => invoke(journal.enable, owner, { confirm: true, shopId, version, opening: amounts });
  assert.equal((await start(first.version, opening)).code, 409);
  for (const invalid of [{ SALES: 300 }, { CASH: -2 }, { CASH: 1.2 }, { BANK: "210" }, { LOANS: 2147483648 }])
    assert.equal((await start(second.version, invalid)).code, 400);
  assert.equal((await report()).entries.length, 0);
  await db.expense.create({ data: { shopId, title: "Fuel before activation", amount: 500 } });
  assert.equal((await start(second.version, opening)).code, 409);
  const current = await preview();
  const responses = await Promise.all([start(current.version, opening), start(current.version, opening)]);
  assert.equal(responses[0].code, 200);
  assert.deepEqual(responses[0].data, responses[1].data);
  const books = await report();
  assert.equal(books.entries.length, 5);
  assert.equal(books.assets, 9000);
  assert.equal(books.equity, 5000);
  assert.equal(books.profit, 0);
  assert.equal((await invoke(journal.opening, owner)).code, 409);
  const next = await autoFixture();
  await invoke(journal.post, next.owner, { day: first.day, memo: "Existing", debit: "CASH", credit: "CAPITAL", amount: 2000, requestKey: randomUUID() });
  assert.equal((await next.enable({ CASH: 2000 })).code, 409);
  assert.equal((await next.enable()).code, 200);
  assert.equal((await next.report()).assets, 2000);
});

test("period statements exclude transfers and opening capital from flows and separate current aging from history", async () => {
  const { journal, owner, shopId, enable } = await autoFixture();
  const day = require("../src/lib/businessTime").tanzaniaDateKey();
  const ago = days => new Date(Date.parse(day) - days * 86400000);
  const from = ago(5).toISOString().slice(0, 10);
  const statements = (query = {}) => invoke(journal.financials, owner, {}, null, { from, through: day, ...query });
  const add = async (debit, credit, amount, when = day) => {
    assert.equal((await invoke(journal.post, owner, { day: when, memo: "Manual", debit, credit, amount, requestKey: randomUUID() })).code, 201);
  };
  for (const days of [-1, 0, 1, 30, 31, 60, 61, 90, 91, null])
    await db.debt.create({ data: { shopId, customerPhone: "test", amount: 120, amountPaid: 20, status: "PARTIAL", dueDate: days === null ? null : ago(days) } });
  await db.stockReceipt.create({ data: { shopId, totalLandedCost: 700, totalProductCost: 700, paidAtReceipt: 200, paymentDueDate: ago(44) } });
  assert.equal((await enable({ CASH: 1000, MOBILE: 200, RECEIVABLES: 1000, PAYABLES: 500 })).code, 200);
  await add("CASH", "SALES", 100, ago(6).toISOString().slice(0, 10));
  await add("BANK", "CASH", 500);
  await add("BANK", "SALES", 300, from);
  await add("RECEIVABLES", "SALES", 200);
  await add("COST_OF_SALES", "INVENTORY", 150);
  await add("EXPENSES", "MOBILE", 30);
  await add("EQUIPMENT", "BANK", 100);
  await add("BANK", "LOANS", 200);
  await add("CASH", "OTHER_INCOME", 50);
  const result = (await statements()).data;
  assert.equal(result.profit, 470);
  assert.deepEqual(result.income, { sales: 500, gross: 350, cost: 150, expenses: 30, other: 50, profit: 370 });
  assert.deepEqual(result.cash, { opening: 1300, closing: 1720, receipts: 550, payments: 130, change: 420,
    operating: 320, financing: 200, investing: -100 });
  assert.deepEqual(result.aging.customer, { current: 200, days1: 200, days31: 200, days61: 200, days91: 100,
    credit: 0, undated: 100, net: 1000, overdue: 700 });
  assert.equal(result.aging.supplier.days31, 500);
  assert.deepEqual(result.differences, { receivables: 200, payables: 0 });
  const prior = (await statements({ through: from })).data;
  assert.equal(prior.differences, null);
  assert.equal(prior.income.profit, 300);
  assert.equal(prior.cash.closing, 400);
  assert.equal((await statements({ from: day, through: from })).code, 400);
  assert.equal((await statements({ from: "2026-02-30" })).code, 400);
  assert.equal((await statements({ scope: "other" })).code, 400);
  const unrelated = await autoFixture();
  await unrelated.enable({ BANK: 999 });
  const child = await db.shop.create({ data: { parentShopId: shopId, name: "Child", location: "TZ", referralCode: randomUUID(), automaticBooksFrom: new Date() } });
  await db.sale.create({ data: { shopId: child.id, totalAmount: 600 } });
  await db.shop.update({ where: { id: shopId }, data: { plan: "PRO", isActive: true, subscriptionEndsAt: ago(-10) } });
  const all = (await statements({ scope: "all" })).data;
  assert.equal(all.branches.length, 2);
  assert.equal(all.cash.closing, 2320);
  assert.equal(all.income.profit, 970);
  await db.shop.update({ where: { id: child.id }, data: { branchArchived: true } });
  assert.equal((await statements({ scope: "all" })).data.cash.closing, 1720);
  await db.shop.update({ where: { id: shopId }, data: { plan: "BASIC" } });
  assert.equal((await statements({ scope: "all" })).code, 403);
});

test("a payment racing activation waits and posts to the newly enabled books", async () => {
  const { shopId, net } = await autoFixture();
  const debt = await db.debt.create({ data: { shopId, customerPhone: "test", amount: 3000 } });
  const locked = Promise.withResolvers();
  const release = Promise.withResolvers();
  const activating = db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
    locked.resolve();
    await release.promise;
    await tx.shop.update({ where: { id: shopId }, data: { automaticBooksFrom: new Date() } });
  });
  await locked.promise;
  const started = Promise.withResolvers();
  const payment = db.$transaction(async tx => {
    const [session] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
    started.resolve(session.pid);
    await tx.debtPayment.create({ data: { debtId: debt.id, amount: 500, paymentMethod: "BANK" } });
  });
  const pid = await started.promise;
  let waiting = false;
  try {
    for (let i = 0; i < 50 && !waiting; i++) {
      const [result] = await db.$queryRaw`SELECT cardinality(pg_blocking_pids(${pid}::int)) > 0 AS blocked`;
      waiting = result.blocked;
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
    }
  } finally { release.resolve(); }
  await Promise.all([activating, payment]);
  assert.equal(waiting, true);
  assert.equal((await net()).BANK, 500);
});

test("authenticated accounting and purchasing routes enforce actor, branch and granted permissions", async () => {
  const express = require("express");
  const jwt = require("jsonwebtoken");
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "local-reconciliation-permissions-fixture";
  const shop = await db.shop.create({ data: { user: { create: { name: "Owner", phone: randomUUID(), pin: "test", role: "ADMIN" } },
    name: "Route permissions", location: "TZ", referralCode: randomUUID(), plan: "PRO", isActive: true,
    subscriptionEndsAt: new Date(Date.now() + 86400000) } });
  const branch = await db.shop.create({ data: { parentShopId: shop.id, name: "Branch", location: "TZ", referralCode: randomUUID() } });
  const unrelated = await db.shop.create({ data: { user: { create: { name: "Other owner", phone: randomUUID(), pin: "test" } },
    name: "Other business", location: "TZ", referralCode: randomUUID() } });
  const buyer = await db.staffMember.create({ data: { name: "Buyer", shopId: shop.id, canManageStock: true, canViewReports: true, canManageCashSessions: true } });
  const manager = await db.staffMember.create({ data: { name: "Delegate", shopId: shop.id, canManageStaff: true } });
  const stock = await db.staffMember.create({ data: { name: "Stock only", shopId: shop.id, canManageStock: true } });
  const app = express();
  app.use(express.json());
  app.use("/journal", require("../src/routes/journal.routes"));
  app.use("/orders", require("../src/routes/order.routes"));
  app.use("/receiving", require("../src/routes/stockReceipt.routes"));
  app.use("/suppliers", require("../src/routes/supplier.routes"));
  app.use("/reports", require("../src/routes/report.routes"));
  app.use("/staff", require("../src/routes/staff.routes"));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  try {
    const ownerToken = jwt.sign({ userId: shop.userId, sessionVersion: 1 }, process.env.JWT_SECRET);
    const staffToken = member => jwt.sign({ userId: shop.userId, staffId: member.id, sessionVersion: 1 }, process.env.JWT_SECRET);
    const request = async (path, token, { branchId, method = "GET", data = {} } = {}) => {
      const headers = { "Content-Type": "application/json" };
      if (token) headers.Authorization = "Bearer " + token;
      if (branchId) headers["x-dukapilot-branch"] = branchId;
      return fetch("http://127.0.0.1:" + server.address().port + path, { headers, method, body: method === "GET" ? undefined : JSON.stringify(data) });
    };
    const call = async (...args) => (await request(...args)).status;
    assert.equal(await call("/journal"), 401);
    assert.equal(await call("/journal/reconciliation"), 401);
    assert.equal(await call("/journal/reconciliation", staffToken(buyer)), 403);
    assert.equal(await call("/journal/reconciliation/import", staffToken(buyer), { method: "POST" }), 403);
    assert.equal(await call("/journal/reconciliation/unknown", staffToken(buyer), { method: "POST" }), 403);
    assert.equal(await call("/journal", ownerToken, { branchId: branch.id }), 200);
    assert.equal(await call("/journal", ownerToken, { branchId: unrelated.id }), 403);
    for (const [method, path] of [["GET", ""], ["GET", "/opening"], ["GET", "/statements"],
      ["POST", ""], ["POST", "/enable"], ["POST", "/close"]]) {
      assert.equal(await call("/journal" + path, staffToken(buyer), { method }), 403);
    }
    assert.equal(await call("/reports/admin", ownerToken), 200);
    assert.equal(await call("/reports/admin", staffToken(buyer)), 403);
    assert.equal(await call("/orders/requests", staffToken(buyer)), 200);
    assert.equal(await call("/orders/requests", staffToken(buyer), { branchId: branch.id }), 403);
    assert.equal(await call("/orders/requests", staffToken(stock)), 403);
    assert.equal(await call("/orders/supplier-performance", staffToken(stock)), 403);
    assert.equal(await call("/staff/" + manager.id, staffToken(manager), { method: "PATCH", data: { canViewReports: true } }), 403);
    assert.equal(await call("/staff/" + buyer.id, staffToken(manager), { method: "PATCH", data: { pin: "1357", phone: "0711112233" } }), 403);
    assert.equal(await call("/staff", staffToken(manager), { method: "POST", data: { name: "Overreach", phone: "0711112233", role: "MANAGER" } }), 403);
    assert.equal(await call("/staff/" + manager.id, staffToken(manager), { method: "PATCH", data: { name: "Same access" } }), 200);
    assert.equal(await call("/receiving", staffToken(stock)), 403);
    const supplier = await db.supplier.create({ data: { name: "Quote supplier", phone: randomUUID(),
      user: { create: { name: "Supplier", phone: randomUUID(), pin: "test", role: "SUPPLIER" } } } });
    const wrongSupplier = await db.user.create({ data: { name: "Another supplier", phone: randomUUID(), pin: "test", role: "SUPPLIER" } });
    const product = await db.product.create({ data: { name: "Rice", shopId: shop.id, buyingPrice: 800, sellingPrice: 1000 } });
    const tokenFor = userId => jwt.sign({ userId, sessionVersion: 1 }, process.env.JWT_SECRET);
    const quoteBody = { supplierId: supplier.id, requestKey: randomUUID(), items: [{ productId: product.id, quantity: 2 }] };
    const createQuote = { method: "POST", data: quoteBody };
    const created = await request("/orders/quote-requests", staffToken(buyer), createQuote);
    assert.equal(created.status, 201);
    const { request: quote } = await created.json();
    assert.equal(await call("/orders/quote-requests", staffToken(buyer), createQuote), 200);
    assert.equal(await call("/orders/quote-requests", staffToken(buyer), { ...createQuote,
      data: { ...quoteBody, items: [{ productId: product.id, quantity: 3 }] } }), 409);
    const replyPath = "/suppliers/portal/quote-requests/" + quote.id + "/reply";
    const offer = { method: "POST", data: { prices: [700], delivery: 100 } };
    assert.equal(await call(replyPath, tokenFor(wrongSupplier.id), offer), 404);
    assert.equal(await call(replyPath, ownerToken, offer), 403);
    const portal = await request("/suppliers/portal/quote-requests", tokenFor(supplier.userId));
    assert.equal(portal.status, 200);
    assert.equal((await portal.json()).requests[0].lines[0].quantity, 2);
    assert.equal(await call(replyPath, tokenFor(supplier.userId), offer), 201);
    assert.equal(await call(replyPath, tokenFor(supplier.userId), offer), 200);
    assert.equal(await call(replyPath, tokenFor(supplier.userId), { ...offer, data: { prices: [750], delivery: 100 } }), 409);
    const received = await request("/orders/quote-requests/" + quote.id, ownerToken);
    assert.equal((await received.json()).request.response.total, 1500);
    assert.equal(await call("/orders/quote-requests/" + quote.id, ownerToken, { branchId: branch.id }), 404);
    assert.equal(await call("/orders/approval-policy", staffToken(buyer), { method: "PATCH" }), 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("statement imports, matching and suspense preserve branch, journal and period boundaries", async () => {
  const reconcile = require("../src/controllers/statementReconciliation.controller");
  const journal = require("../src/controllers/journal.controller");
  const shop = await db.shop.create({ data: { user: { create: { name: "Statement owner", phone: randomUUID(), pin: "test" } },
    name: "Statements", location: "TZ", referralCode: randomUUID(), automaticBooksFrom: new Date("2025-01-01") } });
  const owner = { userId: shop.userId, resolvedShopId: shop.id };
  const staff = { ...owner, staffId: "manager", permissions: { canViewReports: true, canManageCashSessions: true } };
  const branch = await db.shop.create({ data: { parentShopId: shop.id, name: "Branch", location: "TZ", referralCode: randomUUID() } });
  const other = { ...owner, resolvedShopId: branch.id };
  const day = "2025-10-01";
  const csv = "date,reference,amount,description\n2025-10-01,Ref A,1200,\"Payment, note\"\n2025-10-01,fee-1,-50,Fee\n2025-10-01,duplicate-1,1200,Duplicate evidence";
  const body = { account: "BANK", csv };
  const period = { account: "BANK", from: day, through: "2025-10-03", status: "ALL" };
  assert.equal((await invoke(reconcile.importCsv, staff, body)).code, 403);
  assert.equal((await invoke(reconcile.list, staff, {}, null, period)).code, 403);
  assert.equal((await invoke(reconcile.importCsv, owner, { ...body, csv: "x,y,z\n1,2,3" })).code, 400);
  const imported = await invoke(reconcile.importCsv, owner, body);
  assert.deepEqual(imported.data, { added: 3, repeated: 0 });
  assert.deepEqual((await invoke(reconcile.importCsv, owner, body)).data, { added: 0, repeated: 3 });
  assert.equal((await invoke(reconcile.importCsv, owner, { ...body, csv: csv.replace("Ref A,1200", "REFa,1201") })).code, 409);
  assert.equal(await db.journalEntry.count({ where: { shopId: shop.id } }), 0);
  const sale = await db.sale.create({ data: { shopId: shop.id, totalAmount: 1200, paymentMethod: "BANK",
    paymentRef: "REFA", createdAt: new Date(day + "T09:00:00Z") } });
  const list = async () => (await invoke(reconcile.list, owner, {}, null, period)).data;
  const initial = await list();
  assert.equal(initial.bookBalance, 1200);
  assert.equal(initial.unmatchedBookCount, 1);
  const first = initial.lines.find(line => line.reference === "Ref A");
  const second = initial.lines.find(line => line.reference === "duplicate-1");
  const fee = initial.lines.find(line => line.reference === "fee-1");
  assert.equal((await invoke(reconcile.detail, other, {}, first.id)).code, 404);
  const detail = (await invoke(reconcile.detail, owner, {}, first.id)).data;
  assert.equal(detail.suggestions[0].exactReference, true);
  assert.equal(detail.suggestions[0].entries[0].sourceId, sale.id);
  const match = { action: "MATCH", requestKey: randomUUID(), entryIds: detail.suggestions[0].entries.map(entry => entry.id), confirm: true };
  const attempt = (id, data, user = owner) => invoke(reconcile.change, user, { requestKey: randomUUID(), reason: "Verified from statement", ...data }, id);
  assert.equal((await attempt(first.id, match, staff)).code, 403);
  assert.equal((await attempt(first.id, match, other)).code, 404);
  const sameRetry = await Promise.all([attempt(first.id, match), attempt(first.id, match)]);
  assert.deepEqual(sameRetry.map(result => result.code), [200, 200]);
  assert.equal(sameRetry.filter(result => result.data.replay).length, 1);
  assert.equal((await attempt(second.id, { ...match, requestKey: randomUUID() })).code, 409);
  assert.equal((await list()).unmatchedBookCount, 0);
  assert.equal((await attempt(second.id, { action: "EXCLUDE" })).data.status, "EXCLUDED");
  assert.equal((await attempt(second.id, { action: "RESTORE" })).data.status, "OPEN");
  await db.shop.update({ where: { id: shop.id }, data: { journalClosedThrough: new Date(day) } });
  assert.equal((await attempt(fee.id, { action: "SUSPENSE", day, confirm: true })).code, 409);
  assert.equal((await attempt(fee.id, { action: "SUSPENSE", day: "2025-10-02", confirm: true })).data.status, "SUSPENSE");
  assert.equal((await list()).bookBalance, 1150);
  assert.equal((await list()).suspenseCount, 1);
  assert.equal((await attempt(fee.id, { action: "CLEAR", day: "2025-10-02", category: "PAYABLES" })).code, 409);
  assert.equal((await attempt(fee.id, { action: "CLEAR", day: "2025-10-02", category: "EXPENSES" })).data.status, "CLEARED");
  const reports = (await invoke(journal.financials, owner, {}, null, { from: day, through: "2025-10-03" })).data;
  assert.equal(reports.income.expenses, 50);
  assert.equal(reports.cash.unclassified, -50);
  assert.equal(reports.accounts.find(a => a.code === "SUSPENSE_OUT").debitBalance, 0);
  assert.equal((await attempt(fee.id, { action: "UNDO_CLEAR", day: "2025-10-03" })).data.status, "SUSPENSE");
  assert.equal((await attempt(fee.id, { action: "UNDO_SUSPENSE", day: "2025-10-03" })).data.status, "OPEN");
  assert.equal((await list()).bookBalance, 1200);
  const mobile = { account: "MOBILE", csv: "date,reference,amount\n2025-10-01,Ref A,150" };
  assert.equal((await invoke(reconcile.importCsv, owner, mobile)).code, 201);
  const mobileRow = (await invoke(reconcile.list, owner, {}, null, { ...period, account: "MOBILE" })).data.lines[0];
  assert.equal((await attempt(mobileRow.id, { action: "SUSPENSE", day: "2025-10-02", confirm: true })).code, 200);
  const books = (await invoke(journal.report, owner, {}, null, { day: "2025-10-03" })).data;
  assert.equal(books.accounts.find(a => a.code === "SUSPENSE_IN").creditBalance, 150);
  assert.equal(books.debitTotal, books.creditTotal);
});

test("synthetic merchant pilot reconciles two accounts from opening balances through period close", async () => {
  const { journal, owner, shopId, enable } = await autoFixture();
  const reconcile = require("../src/controllers/statementReconciliation.controller");
  const today = require("../src/lib/businessTime").tanzaniaDateKey();
  const activated = await enable({ BANK: 50000, MOBILE: 20000 });
  assert.equal(activated.code, 200);
  const start = new Date(today + "T00:00:00+03:00");
  for (const [paymentMethod, paymentRef, totalAmount] of [["BANK", "PILOT-BANK-SALE", 12000], ["MPESA", "PILOT-MOBILE-SALE", 8000]]) {
    await db.sale.create({ data: { shopId, totalAmount, paymentMethod, paymentRef, createdAt: start } });
  }
  const runAccount = async ({ account, saleRef, saleAmount, fee, expected }) => {
    const csv = [
      "date,reference,amount,description",
      [today, saleRef, saleAmount, "Synthetic sale"].join(","),
      [today, saleRef + "-FEE", -fee, "Synthetic fee"].join(","),
    ].join("\n");
    assert.equal((await invoke(reconcile.importCsv, owner, { account, csv })).code, 201);
    const query = { account, from: today, through: today, status: "ALL" };
    const list = async () => (await invoke(reconcile.list, owner, {}, null, query)).data;
    const lines = (await list()).lines;
    const saleLine = lines.find(line => line.reference === saleRef);
    const feeLine = lines.find(line => line.amount === -fee);
    const detail = (await invoke(reconcile.detail, owner, {}, saleLine.id)).data;
    assert.equal(detail.suggestions[0].exactReference, true);
    const act = async (line, action, extra = {}) => invoke(reconcile.change, owner,
      { action, confirm: true, day: today, reason: "Synthetic statement drill", requestKey: randomUUID(), ...extra }, line.id);
    assert.equal((await act(saleLine, "MATCH", { entryIds: detail.suggestions[0].entries.map(entry => entry.id) })).code, 200);
    assert.equal((await act(feeLine, "SUSPENSE")).data.status, "SUSPENSE");
    assert.equal((await act(feeLine, "CLEAR", { category: "EXPENSES" })).data.status, "CLEARED");
    const finished = await list();
    assert.equal(finished.bookBalance, expected);
    assert.equal(finished.unmatchedBookCount, 0);
    assert.equal(finished.suspenseCount, 0);
    assert.equal(finished.states.some(state => state.status === "OPEN"), false);
  };
  await runAccount({ account: "BANK", saleRef: "PILOT-BANK-SALE", saleAmount: 12000, fee: 500, expected: 61500 });
  await runAccount({ account: "MOBILE", saleRef: "PILOT-MOBILE-SALE", saleAmount: 8000, fee: 200, expected: 27800 });
  const report = (await invoke(journal.financials, owner, {}, null, { from: today, through: today })).data;
  assert.equal(report.income.profit, 19300);
  assert.equal(report.cash.closing, 89300);
  assert.equal(report.debitTotal, report.creditTotal);
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  assert.equal((await invoke(journal.close, owner, { day: yesterday, confirm: true })).code, 200);
  assert.equal((await invoke(journal.post, owner, { day: yesterday, requestKey: randomUUID(), debit: "BANK", credit: "EXPENSES",
    amount: 200, memo: "Synthetic locked-period check" })).code, 409);
});
