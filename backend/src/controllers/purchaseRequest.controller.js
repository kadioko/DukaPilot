const crypto = require("node:crypto");
const db = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { supplierVisibilityWhere } = require("../lib/supplierAccess");
const { prepareOrder, quoteExpiry, requireValidQuote } = require("./order.controller");

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
function reject(message, status = 400) { throw Object.assign(new Error(message), { status }); }
const fields = {
  id: true, staffName: true, submittedAt: true, snapshot: true, status: true,
  decidedAt: true, reason: true, orderId: true,
};

const policy = wrap(async (req, res) => {
  if (req.user.staffId) reject("Only the owner can change purchase approval.", 403);
  const shopId = await getShopIdForUser(req.user);
  const { enabled, staffPurchaseLimit, requireOrderForStaffReceiving } = req.body;
  const data = {};
  if (enabled !== undefined) {
    if (typeof enabled !== "boolean") reject("Choose whether to require approval.");
    data.requirePurchaseApproval = enabled;
  }
  if (staffPurchaseLimit !== undefined) {
    if (staffPurchaseLimit !== null && (!Number.isInteger(staffPurchaseLimit) || staffPurchaseLimit < 1 || staffPurchaseLimit > 2147483647))
      reject("Use a positive whole TZS limit or leave it blank.");
    data.staffPurchaseLimit = staffPurchaseLimit;
  }
  if (requireOrderForStaffReceiving !== undefined) {
    if (typeof requireOrderForStaffReceiving !== "boolean") reject("Choose whether staff need an order to receive stock.");
    data.requireOrderForStaffReceiving = requireOrderForStaffReceiving;
  }
  if (!Object.keys(data).length) reject("Choose a purchasing setting to update.");
  const shop = await db.shop.update({ where: { id: shopId }, data,
    select: { requirePurchaseApproval: true, staffPurchaseLimit: true, requireOrderForStaffReceiving: true } });
  req.audit = { action: "purchases.policy", resourceType: "shop", resourceId: shopId, metadata: shop };
  res.json(shop);
});

const list = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const page = Math.min(10000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const rows = await db.purchaseRequest.findMany({
    where: { shopId, ...(req.user.staffId ? { submittedBy: req.user.staffId } : {}),
      status: req.query.history === "true" ? { not: "PENDING" } : "PENDING" },
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }], take: 21, skip: (page - 1) * 20, select: fields,
  });
  res.set("Cache-Control", "private, no-store");
  res.json({ requests: rows.slice(0, 20), more: rows.length > 20 });
});

// Store only verified product and supplier names. Never expose competing quotes on a supplier order.
async function validateOffers(tx, shopId, prepared, offers = []) {
  if (!Array.isArray(offers) || offers.length > 30) reject("Compare up to 30 suppliers.");
  if (!offers.length) return [];
  const ids = offers.map(row => row?.supplierId);
  if (ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length || !ids.includes(prepared.supplierId)) {
    reject("Select a unique quote for this supplier.");
  }
  const suppliers = await tx.supplier.findMany({
    where: { ...supplierVisibilityWhere(shopId), id: { in: ids } }, select: { id: true, name: true },
  });
  if (suppliers.length !== ids.length) reject("Supplier unavailable.", 404);
  return offers.map(({ supplierId, prices, delivery, expiresOn }) => {
    if (!Number.isSafeInteger(delivery) || delivery < 0) reject("Invalid delivery amount.");
    let total = delivery;
    const unitPrices = prepared.lines.map(item => {
      const price = prices?.[item.productId];
      if (!Number.isSafeInteger(price) || price <= 0) reject("Each quote needs positive whole unit prices.");
      if (supplierId === prepared.supplierId && item.unitPrice !== price) reject("Selected quote and order prices differ.");
      total += price * item.quantity;
      return price;
    });
    if (total > 2147483647) reject("Quote total exceeds the supported range.");
    const expiry = quoteExpiry(expiresOn);
    return { supplierId, name: suppliers.find(s => s.id === supplierId).name, unitPrices, delivery, total, ...(expiry ? { expiresOn: expiry } : {}) };
  });
}

const submit = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const staffId = req.user.staffId;
  if (!staffId) reject("Only staff submit requests to the owner.", 403);
  const { requestKey, supplierId, items, offers, note, invoiceNumber } = req.body;
  if (typeof requestKey !== "string" || !/^[a-f0-9-]{16,80}$/i.test(requestKey)) reject("A retry key is required.");
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify([staffId, supplierId, items, offers, note, invoiceNumber])).digest("hex");
  const result = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
    const previous = await tx.purchaseRequest.findUnique({ where: { shopId_requestKey: { shopId, requestKey } } });
    if (previous) {
      if (previous.fingerprint !== fingerprint) reject("This retry key belongs to another request.", 409);
      return { id: previous.id, replay: true };
    }
    const staff = await tx.staffMember.findFirst({ where: { id: staffId, shopId, isActive: true }, select: { name: true } });
    if (!staff) reject("Staff access expired.", 403);
    const prepared = await prepareOrder({ id: shopId }, req.body, tx);
    const quotes = await validateOffers(tx, shopId, prepared, offers);
    requireValidQuote(quotes.find(quote => quote.supplierId === supplierId)?.expiresOn);
    const { orderItemsData, ...snapshot } = prepared;
    return tx.purchaseRequest.create({ data: {
      shopId, requestKey, fingerprint, submittedBy: staffId, staffName: staff.name, snapshot: { ...snapshot, quotes },
    }, select: { id: true } });
  });
  req.audit = { action: "purchase_request.submit", resourceType: "purchase_request", resourceId: result.id };
  res.status(result.replay ? 200 : 201).json(result);
});

const decide = wrap(async (req, res) => {
  if (req.user.staffId) reject("Only the owner can decide a purchase request.", 403);
  const shopId = await getShopIdForUser(req.user);
  const { id } = req.params;
  const { status } = req.body;
  const reason = String(req.body.reason || "").trim();
  if (!["APPROVED", "REJECTED"].includes(status) || (status === "REJECTED" && !reason) || reason.length > 500) {
    reject("Choose a decision and include a reason for rejection.");
  }
  const result = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM purchase_requests WHERE id = ${id} AND "shopId" = ${shopId} FOR UPDATE`;
    const current = await tx.purchaseRequest.findFirst({ where: { id, shopId }, select: fields });
    if (!current) reject("Request not found.", 404);
    if (current.status !== "PENDING") {
      if (current.status === status && (current.reason || "") === reason) return current;
      reject("This request was already decided.", 409);
    }
    let orderId = null;
    if (status === "APPROVED") {
      const snapshot = current.snapshot;
      requireValidQuote(snapshot.quotes?.find(quote => quote.supplierId === snapshot.supplierId)?.expiresOn);
      const prepared = await prepareOrder({ id: shopId }, { ...snapshot, items: snapshot.lines }, tx);
      if (prepared.lines.some((line, i) => line.unit !== snapshot.lines[i].unit || line.name !== snapshot.lines[i].name)
          || prepared.supplierName !== snapshot.supplierName || prepared.totalAmount !== snapshot.totalAmount) {
        reject("The supplier or products changed. Reject this request and ask for a new one.", 409);
      }
      const order = await tx.order.create({ data: {
        shopId, supplierId: prepared.supplierId, totalAmount: prepared.totalAmount, note: prepared.note,
        invoiceNumber: prepared.invoiceNumber, items: { create: prepared.orderItemsData },
      }, select: { id: true } });
      orderId = order.id;
    }
    return tx.purchaseRequest.update({ where: { id }, data: {
      status, reason: reason || null, decidedAt: new Date(), decidedBy: req.user.userId, orderId,
    }, select: fields });
  });
  req.audit = { action: "purchase_request.decide", resourceType: "purchase_request", resourceId: id, metadata: { status, orderId: result.orderId } };
  res.json({ request: result });
});

module.exports = { policy, list, submit, decide };
