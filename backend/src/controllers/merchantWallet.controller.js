const prisma = require("../lib/prisma");
const { getBillingShopIdForUser } = require("../lib/shopAccess");
const wallet = require("../services/merchantWallet.service");

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function ownerOnly(req, res, next) {
  if (req.user.role !== "MERCHANT" || req.user.staffId) {
    return res.status(403).json({ error: "Only the business owner can access the merchant balance." });
  }
  return next();
}

function pageValue(value, fallback, maximum) {
  return Math.min(Math.max(Number(value) || fallback, 1), maximum);
}

async function merchantShopId(req) {
  const id = await getBillingShopIdForUser(req.user);
  const shop = await prisma.shop.findUnique({ where: { id }, select: { isDemo: true } });
  if (!shop) throw Object.assign(new Error("Business not found."), { status: 404 });
  if (shop.isDemo) throw Object.assign(new Error("Live wallet actions are unavailable in demo accounts."), { status: 403 });
  return id;
}

const overview = asyncHandler(async (req, res) => {
  const shopId = await getBillingShopIdForUser(req.user);
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { isDemo: true } });
  if (shop?.isDemo) return res.json({
    config: { enabled: false, subscriptionSettlementEnabled: false, demo: true },
    wallet: { balanceTzs: 0, pendingDepositTzs: 0, pendingWithdrawalTzs: 0 },
    transactions: [], pagination: { page: 1, totalPages: 1, total: 0 },
  });
  const data = await wallet.merchantWalletOverview(shopId, {
    page: pageValue(req.query.page, 1, 100000),
    limit: pageValue(req.query.limit, 20, 50),
    status: req.query.status,
    kind: req.query.kind,
  });
  res.json(data);
});

const deposit = asyncHandler(async (req, res) => {
  const shopId = await merchantShopId(req);
  const result = await wallet.createDeposit({
    shopId,
    userId: req.user.userId,
    amountTzs: req.body.amountTzs,
    phone: req.body.phone,
    requestKey: req.body.requestKey,
  });
  req.audit = {
    action: "merchant_wallet.deposit.request",
    resourceType: "merchant_wallet_transaction",
    resourceId: result.transaction.id,
    metadata: { shopId, amountTzs: result.transaction.amountTzs, status: result.transaction.status, reused: result.reused },
  };
  res.status(result.reused ? 200 : 201).json({ transaction: wallet.publicTransaction(result.transaction), reused: result.reused });
});

const withdrawalQuote = asyncHandler(async (req, res) => {
  const shopId = await merchantShopId(req);
  const quote = await wallet.getWithdrawalQuote({ shopId, amountTzs: req.body.amountTzs, phone: req.body.phone });
  res.json({ quote });
});

const withdrawal = asyncHandler(async (req, res) => {
  const shopId = await merchantShopId(req);
  const result = await wallet.createWithdrawal({
    shopId,
    userId: req.user.userId,
    amountTzs: req.body.amountTzs,
    phone: req.body.phone,
    requestKey: req.body.requestKey,
    confirmedQuote: req.body.confirmedQuote,
  });
  req.audit = {
    action: "merchant_wallet.withdrawal.request",
    resourceType: "merchant_wallet_transaction",
    resourceId: result.transaction.id,
    metadata: {
      shopId,
      amountTzs: result.transaction.amountTzs,
      platformFeeTzs: result.transaction.platformFeeTzs,
      providerFeeTzs: result.transaction.providerFeeTzs,
      totalDebitTzs: result.transaction.totalDebitTzs,
      status: result.transaction.status,
      reused: result.reused,
    },
  };
  res.status(result.reused ? 200 : 201).json({ transaction: wallet.publicTransaction(result.transaction), reused: result.reused });
});

const subscriptionPayment = asyncHandler(async (req, res) => {
  const shopId = await merchantShopId(req);
  const result = await wallet.paySubscriptionFromBalance({
    shopId,
    userId: req.user.userId,
    requestKey: req.body.requestKey,
    plan: req.body.plan,
    kind: req.body.kind,
    extraBranches: req.body.extraBranches,
  });
  req.audit = {
    action: "merchant_wallet.subscription.pay",
    resourceType: "merchant_wallet_transaction",
    resourceId: result.transaction.id,
    metadata: {
      shopId,
      amountTzs: result.transaction.amountTzs,
      plan: result.transaction.metadata?.plan || req.body.plan,
      kind: result.transaction.metadata?.kind || req.body.kind || "RENEWAL",
      extraBranches: Number(result.transaction.metadata?.extraBranches ?? req.body.extraBranches ?? 0),
      reused: result.reused,
    },
  };
  res.status(result.reused ? 200 : 201).json({
    transaction: wallet.publicTransaction(result.transaction),
    balanceTzs: result.balanceTzs,
    subscriptionEndsAt: result.subscriptionEndsAt,
    reused: result.reused,
  });
});

const reconcileOwn = asyncHandler(async (req, res) => {
  const shopId = await merchantShopId(req);
  const transaction = await prisma.merchantWalletTransaction.findFirst({ where: { id: req.params.id, shopId } });
  if (!transaction) return res.status(404).json({ error: "Wallet transaction not found." });
  const current = await wallet.resumeMerchantTransaction(transaction.id);
  req.audit = { action: "merchant_wallet.transaction.check", resourceType: "merchant_wallet_transaction", resourceId: transaction.id, metadata: { shopId, status: current?.status || transaction.status } };
  res.json({ transaction: wallet.publicTransaction(current || transaction) });
});

const adminSummary = asyncHandler(async (_req, res) => {
  const { sweepHealth } = require("../services/paymentSweep.service");
  const [overview, sweeps] = await Promise.all([wallet.adminOverview(), sweepHealth()]);
  res.json({ ...overview, sweeps });
});

const adminTransactions = asyncHandler(async (req, res) => {
  res.json(await wallet.listAdminTransactions({
    page: pageValue(req.query.page, 1, 100000),
    limit: pageValue(req.query.limit, 25, 100),
    status: req.query.status,
    kind: req.query.kind,
    search: req.query.search,
  }));
});

const adminReconcile = asyncHandler(async (req, res) => {
  const transaction = await prisma.merchantWalletTransaction.findUnique({ where: { id: req.params.id } });
  if (!transaction) return res.status(404).json({ error: "Wallet transaction not found." });
  const operatorRetry = transaction.kind === "SUBSCRIPTION" && transaction.failureCode?.toLowerCase() === "insufficient_balance";
  if (operatorRetry) {
    if (req.body?.confirmFunds !== true) return res.status(409).json({ error: "Confirm provider funds before retrying." });
    const { provider } = await wallet.adminOverview();
    if (!provider.withinPendingSettlementRange || provider.balanceTzs < transaction.amountTzs) {
      return res.status(409).json({ error: "Verify the pooled balance against the ledger before retrying." });
    }
  }
  const current = await wallet.resumeMerchantTransaction(transaction.id, { operatorRetry });
  req.audit = { action: "admin.merchant_wallet.reconcile", resourceType: "merchant_wallet_transaction", resourceId: transaction.id, metadata: { status: current?.status || transaction.status } };
  res.json({ transaction: wallet.adminTransaction(current || transaction) });
});

const adminReconcilePending = asyncHandler(async (req, res) => {
  const { runSweep, summarize } = require("../services/paymentSweep.service");
  const result = await runSweep("admin", async () => summarize([await wallet.reconcilePending(req.body.limit)]));
  if (result.busy) return res.status(409).json({ error: "A payment check is in progress." });
  req.audit = { action: "admin.merchant_wallet.reconcilePending", resourceType: "merchant_wallet", metadata: { checked: result.checked } };
  res.json(result);
});

const adminAdjustment = asyncHandler(async (req, res) => {
  const shopId = String(req.body.shopId || "").trim();
  const shop = await prisma.shop.findFirst({ where: { id: shopId, parentShopId: null }, select: { id: true, name: true, isDemo: true } });
  if (shop?.isDemo) return res.status(403).json({ error: "Demo accounts cannot receive live wallet adjustments." });
  if (!shop) return res.status(404).json({ error: "Main business not found." });
  if (!req.body.requestKey) return res.status(400).json({ error: "A retry key is required for an adjustment." });
  const transaction = await wallet.createAdminAdjustment({
    shopId: shop.id,
    userId: req.user.userId,
    direction: req.body.direction,
    amountTzs: req.body.amountTzs,
    reason: req.body.reason,
    requestKey: req.body.requestKey,
  });
  req.audit = {
    action: "admin.merchant_wallet.adjust",
    resourceType: "merchant_wallet_transaction",
    resourceId: transaction.id,
    metadata: { shopId: shop.id, direction: req.body.direction, amountTzs: transaction.amountTzs, reason: String(req.body.reason || "").slice(0, 160) },
  };
  res.status(201).json({ transaction: wallet.publicTransaction(transaction), shop });
});

module.exports = {
  ownerOnly,
  overview,
  deposit,
  withdrawalQuote,
  withdrawal,
  subscriptionPayment,
  reconcileOwn,
  adminSummary,
  adminTransactions,
  adminReconcile,
  adminReconcilePending,
  adminAdjustment,
};
