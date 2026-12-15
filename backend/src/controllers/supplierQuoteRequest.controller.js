const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { findVisibleSupplier } = require("../lib/supplierAccess");
const { requireValidQuote, quoteExpiry } = require("./order.controller");

const handle = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const fields = { id: true, supplierId: true, lines: true, response: true, respondedAt: true, createdAt: true };
const recent = [{ createdAt: "desc" }, { id: "desc" }];
const actor = user => user.staffId || user.userId;
const pageStart = req => (Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1)) - 1) * 20;

const create = handle(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { requestKey, supplierId, items } = req.body;
  if (typeof requestKey !== "string" || !/^[a-f0-9-]{16,80}$/i.test(requestKey) || typeof supplierId !== "string" ||
      !Array.isArray(items) || items.length < 1 || items.length > 50 ||
      items.some(item => typeof item?.productId !== "string" || !Number.isInteger(item.quantity) ||
        item.quantity < 1 || item.quantity > 2147483647)) {
    return res.status(400).json({ error: "Choose a supplier and 1 to 50 items with positive whole quantities." });
  }
  const ids = items.map(item => item.productId);
  if (new Set(ids).size !== ids.length) return res.status(400).json({ error: "Include each product once." });
  const previous = await prisma.supplierQuoteRequest.findUnique({ where: { shopId_requestKey: { shopId, requestKey } }, select: { ...fields, requestedBy: true } });
  if (previous) {
    if (previous.requestedBy !== actor(req.user) || previous.supplierId !== supplierId ||
        previous.lines.length !== items.length ||
        previous.lines.some((line, i) => line.productId !== ids[i] || line.quantity !== items[i].quantity)) {
      return res.status(409).json({ error: "This retry key belongs to another quote request." });
    }
    const { requestedBy, ...request } = previous;
    return res.json({ request });
  }
  const [supplier, products, shop] = await Promise.all([
    findVisibleSupplier(prisma, supplierId, shopId, { select: { id: true, userId: true } }),
    prisma.product.findMany({ where: { shopId, id: { in: ids }, isActive: true }, select: { id: true, name: true, unit: true } }),
    prisma.shop.findUniqueOrThrow({ where: { id: shopId }, select: { isDemo: true, parentShop: { select: { isDemo: true } } } }),
  ]);
  if (shop.isDemo || shop.parentShop?.isDemo) return res.status(403).json({ error: "Portal quote requests require a business account." });
  if (!supplier?.userId) return res.status(409).json({ error: "This supplier needs a portal account. You can still send a WhatsApp enquiry." });
  if (products.length !== ids.length) return res.status(400).json({ error: "Include active products from this branch." });
  const byId = new Map(products.map(product => [product.id, product]));
  const lines = items.map(({ productId, quantity }) => {
    const { name, unit } = byId.get(productId);
    return { productId, name, unit, quantity };
  });
  const inserted = await prisma.supplierQuoteRequest.createMany({
    data: { shopId, requestKey, supplierId, requestedBy: actor(req.user), lines },
    skipDuplicates: true,
  });
  const stored = await prisma.supplierQuoteRequest.findUniqueOrThrow({
    where: { shopId_requestKey: { shopId, requestKey } }, select: { ...fields, requestedBy: true },
  });
  if (stored.requestedBy !== actor(req.user) || stored.supplierId !== supplierId ||
      stored.lines.length !== items.length ||
      stored.lines.some((line, i) => line.productId !== ids[i] || line.quantity !== items[i].quantity)) {
    return res.status(409).json({ error: "This retry key belongs to another quote request." });
  }
  const { requestedBy, ...request } = stored;
  if (inserted.count) req.audit = { action: "supplier_quote.request", resourceType: "supplier_quote_request", resourceId: request.id };
  res.status(inserted.count ? 201 : 200).json({ request });
});

const get = handle(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const request = await prisma.supplierQuoteRequest.findFirst({
    where: { id: req.params.id, shopId, ...(req.user.staffId ? { requestedBy: req.user.staffId } : {}) }, select: fields,
  });
  if (!request) return res.status(404).json({ error: "Quote request not found." });
  res.set("Cache-Control", "private, no-store");
  res.json({ request });
});

const sent = handle(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const requests = await prisma.supplierQuoteRequest.findMany({
    where: { shopId, ...(req.user.staffId ? { requestedBy: req.user.staffId } : {}) },
    select: { ...fields, supplier: { select: { name: true } } }, orderBy: recent, take: 21, skip: pageStart(req),
  });
  res.set("Cache-Control", "private, no-store");
  res.json({ requests: requests.slice(0, 20), more: requests.length > 20 });
});

const inbox = handle(async (req, res) => {
  const requests = await prisma.supplierQuoteRequest.findMany({
    where: { supplier: { userId: req.user.userId } },
    select: { id: true, lines: true, response: true, createdAt: true, shop: { select: { name: true } } },
    orderBy: recent, take: 21, skip: pageStart(req),
  });
  res.set("Cache-Control", "private, no-store");
  res.json({ requests: requests.slice(0, 20).map(request => ({ ...request, lines: request.lines.map(({ name, unit, quantity }) =>
    ({ name, unit, quantity })) })), more: requests.length > 20 });
});

const reply = handle(async (req, res) => {
  const request = await prisma.supplierQuoteRequest.findFirst({
    where: { id: req.params.id, supplier: { userId: req.user.userId } }, select: fields,
  });
  if (!request) return res.status(404).json({ error: "Quote request not found." });
  const { prices, delivery } = req.body;
  const note = typeof req.body.note === "string" ? req.body.note.trim() : "";
  const expiry = quoteExpiry(req.body.expiresOn);
  const validPrice = (n, min) => Number.isInteger(n) && n >= min && n <= 2147483647;
  if (!Array.isArray(prices) || prices.length !== request.lines.length || prices.some(n => !validPrice(n, 1)) ||
      !validPrice(delivery, 0) || note.length > 500) {
    return res.status(400).json({ error: "Enter a positive whole TZS price for each item, delivery and up to 500 characters of notes." });
  }
  const total = request.lines.reduce((sum, line, i) => sum + prices[i] * line.quantity, delivery);
  if (!validPrice(total, 1)) return res.status(400).json({ error: "The quote total is too large." });
  const response = { prices, delivery, note, expiresOn: expiry, total };
  if (!request.respondedAt) {
    requireValidQuote(expiry);
    const updated = await prisma.supplierQuoteRequest.updateMany({
      where: { id: request.id, supplier: { userId: req.user.userId }, respondedAt: null },
      data: { response, respondedAt: new Date() },
    });
    if (updated.count) {
      req.audit = { action: "supplier_quote.reply", resourceType: "supplier_quote_request", resourceId: request.id };
      return res.status(201).json({ response });
    }
  }
  const saved = await prisma.supplierQuoteRequest.findFirst({
    where: { id: request.id, supplier: { userId: req.user.userId } }, select: { response: true },
  });
  if (saved?.response && Object.keys(response).every(key => JSON.stringify(response[key]) === JSON.stringify(saved.response[key]))) {
    return res.json({ response: saved.response });
  }
  res.status(409).json({ error: "A reply has already been recorded. Ask the buyer for a new request if the offer changed." });
});

module.exports = { create, get, sent, inbox, reply };
