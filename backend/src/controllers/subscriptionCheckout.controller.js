const prisma = require("../lib/prisma");
const ntzs = require("../lib/ntzs");
const merchantWallet = require("../services/merchantWallet.service");
const { getBillingShopIdForUser: getShopIdForUser } = require("../lib/shopAccess");
const { normalizePhone } = require("../lib/phone");
const { priceSubscription, validateBranchCapacity } = require("../lib/subscriptionPricing");
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const publicCheckout = ({ id, plan, amount, status, createdAt, kind, extraBranches }) => ({ id, plan, amount, status, createdAt, kind, extraBranches });

function providerDefinitelyRejectedInitiation(error) {
  const code = String(error?.providerCode || error?.code || "").toLowerCase();
  return code === "initiation_failed" || [400, 401, 403, 404].includes(Number(error?.providerStatus));
}

// A webhook or another retry can finish while the provider call is in flight.
// Update only the same open attempt and never reset a confirmed checkout.
async function updateOpenCheckout(record, data) {
  try {
    return await prisma.subscriptionCheckout.update({
      where: { id: record.id, AND: [{ providerId: record.providerId ?? null }], status: { in: ["PENDING", "REVIEW"] } },
      data,
    });
  } catch (error) {
    if (error.code !== "P2025") throw error;
    return prisma.subscriptionCheckout.findUniqueOrThrow({ where: { id: record.id } });
  }
}

async function markCheckoutAfterProviderError(checkoutId, error) {
  const current = await prisma.subscriptionCheckout.findUnique({ where: { id: checkoutId } });
  if (!current || ["CONFIRMED", "FAILED"].includes(current.status)) return current;
  const failed = !current.providerId && providerDefinitelyRejectedInitiation(error);
  return updateOpenCheckout(current, { status: failed ? "FAILED" : "REVIEW", ...(failed ? { activeShopKey: null } : {}) });
}

function ownerOnly(req, res, next) {
  if (req.user.staffId || req.user.role !== "MERCHANT") return res.status(403).json({ error: "Only the shop owner can pay for a subscription." });
  next();
}

async function initiateProviderCheckout(record) {
  // Online subscriptions are DukaPilot revenue, so the current nTZS contract
  // collects them directly to the partner treasury by omitting userId. A payer
  // wallet is only appropriate for money the merchant should continue to own.
  // Older checkouts may already have created a payer reference before a deposit
  // response was lost. Their retry must reproduce the original request exactly
  // because the checkout ID is also the provider idempotency key.
  const destination = record.providerUserId
    ? { userId: record.providerUserId, collectToTreasury: true }
    : {};
  const deposit = await ntzs.request("/deposits", {
    method: "POST",
    headers: { "Idempotency-Key": record.id },
    body: JSON.stringify({ ...destination, amountTzs: record.amount, phoneNumber: record.phone.slice(1), paymentMethod: "mobile_money" }),
  });
  if (typeof deposit.id !== "string" || !/^[a-f0-9-]{36}$/i.test(deposit.id)) throw new Error("Missing deposit identifier");
  return updateOpenCheckout(record, { providerId: deposit.id, status: "PENDING" });
}

async function isDemo(shopId) {
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { isDemo: true } });
  if (!shop) fail("Business not found.", 404);
  return shop.isDemo;
}

const getCheckoutConfig = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  if (await isDemo(shopId)) return res.json({ enabled: false, prices: ntzs.PRICES, pending: null });
  const pending = await prisma.subscriptionCheckout.findFirst({ where: { shopId, activeShopKey: shopId }, orderBy: { createdAt: "desc" } });
  res.json({ enabled: ntzs.configured(), prices: ntzs.PRICES, pending: pending ? publicCheckout(pending) : null });
});

const createCheckout = wrap(async (req, res) => {
  if (!ntzs.configured()) fail("Online payments are unavailable. Use Lipa number instead.", 503);
  const { plan, requestKey } = req.body;
  const phone = normalizePhone(req.body.phone);
  if (!Object.hasOwn(ntzs.PRICES, plan) || !/^[a-f0-9-]{36}$/i.test(requestKey || "") || !/^\+255[67]\d{8}$/.test(phone)) fail("Select Basic or Pro and enter a valid Tanzanian mobile number.");
  const shopId = await getShopIdForUser(req.user);
  if (await isDemo(shopId)) fail("Live checkout is unavailable in demo accounts.", 403);
  const checkout = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
    const prior = await tx.subscriptionCheckout.findUnique({ where: { requestKey } });
    if (prior) {
      if (prior.shopId !== shopId || prior.plan !== plan || prior.phone !== phone || prior.kind !== (req.body.kind || "RENEWAL") || prior.extraBranches !== Number(req.body.extraBranches || 0)) fail("Payment request does not match.", 409);
      return { record: prior, created: false };
    }
    const pending = await tx.subscriptionCheckout.findUnique({ where: { activeShopKey: shopId } });
    if (pending) return { record: pending, created: false };
    const shop = await tx.shop.findUnique({ where: { id: shopId }, include: { user: { select: { id: true, name: true } } } });
    const quote = priceSubscription(shop, { ...req.body, months: 1 });
    if (quote.amount < 500) fail("The remaining period costs less than the provider minimum. Use manual payment or renew first.");
    await validateBranchCapacity(tx, shopId, quote.plan, quote.extraBranches);
    if (!shop.isActive) fail("Your shop is suspended. Contact support before paying.", 403);
    if (shop.subscriptionEndsAt > new Date() && shop.plan !== plan) fail("Contact support to change plans before your current subscription ends.", 409);
    const attempts = await tx.subscriptionCheckout.count({ where: { shopId, createdAt: { gte: new Date(Date.now() - 86400000) } } });
    if (attempts >= 3) fail("Too many payment attempts today. Contact support.", 429);
    const record = await tx.subscriptionCheckout.create({ data: { shopId, activeShopKey: shopId, requestKey, plan, amount: quote.amount, phone, kind: quote.kind, extraBranches: quote.extraBranches, expectedEndsAt: quote.expectedEndsAt } });
    return { record, created: true, owner: shop.user };
  });
  if (!checkout.created) return res.json(publicCheckout(checkout.record));
  let record = checkout.record;
  try {
    record = await initiateProviderCheckout(record);
    record = await reconcile(record);
  } catch (error) {
    // Keep uncertain results locked because the phone may already have been
    // charged. Only a deterministic pre-collection rejection releases the
    // shop to start a fresh checkout.
    record = await markCheckoutAfterProviderError(record.id, error);
  }
  res.status(201).json(publicCheckout(record));
});

async function reconcile(checkout) {
  if (checkout.status === "CONFIRMED" || checkout.status === "FAILED" || !checkout.providerId) return checkout;
  const deposit = await ntzs.request(`/deposits/${encodeURIComponent(checkout.providerId)}`);
  const completed = ntzs.verifyDeposit(checkout, deposit);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${checkout.shopId} FOR UPDATE`;
    const current = await tx.subscriptionCheckout.findUnique({ where: { id: checkout.id } });
    if (current.status === "CONFIRMED" || current.status === "FAILED") return current;
    if (!completed) {
      const failed = ntzs.isDepositTerminalFailureStatus(deposit.status);
      return tx.subscriptionCheckout.update({ where: { id: current.id }, data: {
        status: failed ? "FAILED" : ntzs.isDepositReviewStatus(deposit.status) ? "REVIEW" : "PENDING",
        ...(failed ? { activeShopKey: null } : {}),
      } });
    }
    const shop = await tx.shop.findUnique({ where: { id: current.shopId } });
    if (current.kind === "BRANCH_ADDON" && (+shop.subscriptionEndsAt !== +current.expectedEndsAt || shop.subscriptionEndsAt <= new Date() || current.extraBranches <= shop.additionalBranchSlots)) {
      return tx.subscriptionCheckout.update({ where: { id: current.id }, data: { status: "REVIEW" } });
    }
    // Do not undo an admin suspension or silently alter prepaid plan terms.
    if (!shop.isActive || (shop.subscriptionEndsAt > new Date() && shop.plan !== current.plan)) {
      return tx.subscriptionCheckout.update({ where: { id: current.id }, data: { status: "REVIEW" } });
    }
    try { await validateBranchCapacity(tx, current.shopId, current.plan, current.extraBranches || 0); }
    catch (error) {
      if (error.status !== 400) throw error;
      return tx.subscriptionCheckout.update({ where: { id: current.id }, data: { status: "REVIEW" } });
    }
    await tx.subscriptionPayment.create({ data: { shopId: current.shopId, plan: current.plan, amount: current.amount, months: current.kind === "BRANCH_ADDON" ? 0 : 1, kind: current.kind || "RENEWAL", extraBranches: current.extraBranches || 0, method: "NTZS", reference: current.providerId, normalizedReference: `NTZS:${current.providerId}`, status: "CONFIRMED", reviewedAt: new Date(), note: `Verified nTZS checkout ${current.id}` } });
    await tx.shop.update({ where: { id: current.shopId }, data: { plan: current.plan, additionalBranchSlots: current.extraBranches || 0, ...(current.kind === "BRANCH_ADDON" ? {} : { subscriptionEndsAt: ntzs.renewalEnd(shop) }) } });
    return tx.subscriptionCheckout.update({ where: { id: current.id }, data: { status: "CONFIRMED", activeShopKey: null } });
  });
}

const checkCheckout = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const record = await prisma.subscriptionCheckout.findFirst({ where: { id: req.params.id, shopId } });
  if (!record) fail("Payment not found.", 404);
  res.json(publicCheckout(await reconcile(record)));
});

const retryCheckout = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  if (await isDemo(shopId)) fail("Live checkout is unavailable in demo accounts.", 403);
  let record = await prisma.subscriptionCheckout.findFirst({ where: { id: req.params.id, shopId } });
  if (!record) fail("Payment not found.", 404);
  if (record.status !== "REVIEW") fail("Only a payment needing review can be retried.", 409);
  try {
    if (!record.providerId) record = await initiateProviderCheckout(record);
    record = await reconcile(record);
  } catch (error) {
    record = await markCheckoutAfterProviderError(record.id, error);
  }
  req.audit = { action: "subscription.checkout.retry", resourceType: "subscription_checkout", resourceId: record.id, metadata: { shopId } };
  res.json(publicCheckout(record));
});

const adminListExceptions = wrap(async (req, res) => {
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 25));
  const requestedPage = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const search = String(req.query.search || "").trim().slice(0, 120);
  const where = {
    status: "REVIEW",
    ...(search ? { OR: [
      { phone: { contains: search } },
      { providerId: { contains: search, mode: "insensitive" } },
      { shop: { is: { name: { contains: search, mode: "insensitive" } } } },
      { shop: { is: { user: { is: { name: { contains: search, mode: "insensitive" } } } } } },
      { shop: { is: { user: { is: { phone: { contains: search } } } } } },
    ] } : {}),
  };
  const total = await prisma.subscriptionCheckout.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const checkouts = await prisma.subscriptionCheckout.findMany({
    where,
    orderBy: { updatedAt: "asc" },
    skip: (page - 1) * limit,
    take: limit,
    include: { shop: { select: { id: true, name: true, user: { select: { name: true, phone: true } } } } },
  });
  res.json({ checkouts: checkouts.map((record) => ({ ...publicCheckout(record), phone: record.phone, providerId: record.providerId, updatedAt: record.updatedAt, shop: record.shop })), total, page, limit, totalPages });
});

const adminRetryException = wrap(async (req, res) => {
  let record = await prisma.subscriptionCheckout.findUnique({ where: { id: req.params.id } });
  if (!record) fail("Payment exception not found.", 404);
  if (record.status !== "REVIEW") fail("This payment no longer needs review.", 409);
  if (!record.providerId && await isDemo(record.shopId)) fail("Live checkout is unavailable in demo accounts.", 403);
  try {
    if (!record.providerId) record = await initiateProviderCheckout(record);
    record = await reconcile(record);
  } catch (error) {
    record = await markCheckoutAfterProviderError(record.id, error);
  }
  req.audit = { action: "admin.subscription.checkoutRetried", resourceType: "subscription_checkout", resourceId: record.id, metadata: { adminId: req.user.userId, shopId: record.shopId, status: record.status } };
  res.json({ checkout: publicCheckout(record) });
});

const webhook = wrap(async (req, res) => {
  const timestamp = req.headers["x-webhook-timestamp"];
  const signature = req.headers["x-webhook-signature"];
  const event = {
    type: req.body?.event ?? req.body?.type,
    data: req.body?.data,
  };
  const isSandboxEvent = event.data?.livemode === false || event.type === "webhook.test";
  if (isSandboxEvent && ntzs.verifySignature(req.rawBody, timestamp, signature, process.env.NTZS_SANDBOX_WEBHOOK_SECRET)) {
    return res.json({ received: true });
  }
  if (!ntzs.verifySignature(req.rawBody, timestamp, signature, process.env.NTZS_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: "Invalid signature" });
  }
  // Wallet events are verified again against the provider record before the
  // internal ledger changes. Returning 503 for a matching event that cannot
  // yet be reconciled asks the provider to retry rather than losing it.
  if (event.data?.livemode !== false && await merchantWallet.reconcileWebhook(event)) return res.json({ received: true });
  if (event.type !== "deposit.completed" || event.data?.livemode !== true) return res.json({ received: true });
  if (typeof event.data.depositId !== "string") return res.status(400).json({ error: "Invalid deposit" });
  const record = await prisma.subscriptionCheckout.findUnique({ where: { providerId: event.data.depositId } });
  // A notification can arrive before the initiation response has been stored.
  if (!record) return res.status(503).json({ error: "Payment not matched yet" });
  await reconcile(record);
  res.json({ received: true });
});

async function reconcilePendingCheckouts(limit = 100) {
  const take = Math.min(Math.max(Number(limit) || 100, 1), 100);
  const checkouts = await prisma.subscriptionCheckout.findMany({
    where: { status: { in: ["PENDING", "REVIEW"] }, providerId: { not: null } },
    orderBy: { updatedAt: "asc" },
    take,
  });
  const results = [];
  for (const checkout of checkouts) {
    try {
      const current = await reconcile(checkout);
      results.push({ id: checkout.id, status: current?.status || checkout.status });
    } catch {
      results.push({ id: checkout.id, status: "REVIEW" });
    }
  }
  return { checked: checkouts.length, results };
}

module.exports = { ownerOnly, getCheckoutConfig, createCheckout, checkCheckout, retryCheckout, adminListExceptions, adminRetryException, webhook, reconcile, reconcilePendingCheckouts, publicCheckout, initiateProviderCheckout, providerDefinitelyRejectedInitiation };
