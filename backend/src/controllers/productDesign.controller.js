const { createHash } = require("node:crypto");
const prisma = require("../lib/prisma");
const { getShopIdForUser, getBillingShopIdForUser } = require("../lib/shopAccess");
const { redactProduct } = require("../lib/productRedaction");

const selection = {
  id: true, name: true, sellingPrice: true,
  products: { select: { id: true, name: true, sku: true, variantSize: true, variantColour: true, currentStock: true, isActive: true }, orderBy: [{ variantSize: "asc" }, { variantColour: "asc" }] },
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const money = (value) => Number.isInteger(value) && value >= 0 && value <= 2147483647;
const trimmed = (value) => typeof value === "string" ? value.trim() : "";

function ownerAction(fn) {
  return (req, res, next) => {
    if (req.user.staffId || req.user.role !== "MERCHANT") return res.status(403).json({ error: "Only the business owner can manage product designs." });
    return Promise.resolve(fn(req, res)).catch((error) => error.code === "P2002"
      ? res.status(409).json({ error: "A size and colour already exist for this design. Refresh and review the saved sizes." })
      : next(error));
  };
}

function parseVariants(variants) {
  if (!Array.isArray(variants) || variants.length > 50) throw fail(400, "Enter up to 50 sizes for a design.");
  const keys = new Set();
  const linked = new Set();
  return variants.map((row) => {
    const size = trimmed(row?.size).toUpperCase();
    const colour = trimmed(row?.colour).toLowerCase();
    const productId = trimmed(row?.productId);
    if (!size || size.length > 24 || colour.length > 32 || productId.length > 100) throw fail(400, "Enter a valid size and optional colour.");
    const key = JSON.stringify([size, colour]);
    if (keys.has(key) || (productId && linked.has(productId))) throw fail(400, "Each size and colour or existing item can be added only once.");
    keys.add(key);
    if (productId) linked.add(productId);
    if (!productId && (!money(row.quantity) || !money(row.buyingPrice))) throw fail(400, "Enter a whole opening quantity and unit cost.");
    return { size, colour, productId, ...(productId ? {} : { quantity: row.quantity, buyingPrice: row.buyingPrice }) };
  });
}

function itemName(name, size, colour) {
  return [name, size, colour].filter(Boolean).join(" - ");
}

async function addVariants(tx, design, rows) {
  for (const row of [...rows].sort((a, b) => a.productId.localeCompare(b.productId))) {
    const name = itemName(design.name, row.size, row.colour);
    const variant = { name, variantGroupId: design.id, variantSize: row.size, variantColour: row.colour };
    if (row.productId) {
      const result = await tx.product.updateMany({
        where: { id: row.productId, shopId: design.shopId, variantGroupId: null, sellingPrice: design.sellingPrice,
          isActive: true, isInternalUse: false, batchTracked: false, wholesalePrice: null, wholesaleMinQty: null, promotionPrice: null },
        data: variant,
      });
      if (result.count !== 1) throw fail(409, "An item is unavailable, already linked, or has a different price, promotion or wholesale price. No changes were saved.");
      continue;
    }
    const product = await tx.product.create({
      data: { ...variant, shopId: design.shopId, sellingPrice: design.sellingPrice, buyingPrice: row.buyingPrice,
        unit: "pair", currentStock: row.quantity, doesNotExpire: true, isCatalogVisible: false },
    });
    if (row.quantity) await tx.stockMovement.create({ data: { productId: product.id, type: "IN", quantity: row.quantity,
      stockBefore: 0, stockAfter: row.quantity, note: "Opening stock for product design" } });
  }
}

const list = ownerAction(async (req, res) => {
  const [shopId, businessId] = await Promise.all([getShopIdForUser(req.user), getBillingShopIdForUser(req.user)]);
  const page = Math.min(10000, Math.max(1, Math.trunc(Number(req.query.page) || 1)));
  const search = trimmed(req.query.search).slice(0, 100);
  const where = { shopId, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}) };
  const [business, designs, total] = await Promise.all([
    prisma.shop.findUnique({ where: { id: businessId }, select: { productVariantsEnabled: true } }),
    prisma.productDesign.findMany({ where, skip: (page - 1) * 20, take: 20, select: selection, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    prisma.productDesign.count({ where }),
  ]);
  res.json({ enabled: business?.productVariantsEnabled === true, designs, total });
});

async function options(req, res, next) {
  try {
    const shopId = await getShopIdForUser(req.user);
    const products = await prisma.product.findMany({
      where: { shopId, variantGroupId: req.params.designId, isActive: true, isInternalUse: false },
      orderBy: [{ variantSize: "asc" }, { variantColour: "asc" }], take: 50,
    });
    res.json({ products: products.map((product) => redactProduct(product, req)) });
  } catch (error) { next(error); }
}

async function lockBusiness(tx, id) {
  const [business] = await tx.$queryRaw`SELECT "productVariantsEnabled" FROM "shops" WHERE id = ${id} FOR UPDATE`;
  if (!business) throw fail(404, "Business not found.");
  return business.productVariantsEnabled;
}

const create = ownerAction(async (req, res) => {
  const name = trimmed(req.body?.name);
  const sellingPrice = req.body?.sellingPrice;
  const requestKey = trimmed(req.body?.requestKey);
  const rows = parseVariants(req.body?.variants);
  if (!name || name.length > 80 || !money(sellingPrice) || !rows.length || !/^[a-f0-9-]{16,80}$/i.test(requestKey)) {
    throw fail(400, "Enter a design name, selling price and at least one size.");
  }
  const [shopId, businessId] = await Promise.all([getShopIdForUser(req.user), getBillingShopIdForUser(req.user)]);
  const requestHash = createHash("sha256").update(JSON.stringify({ name, sellingPrice, rows })).digest("hex");
  const result = await prisma.$transaction(async (tx) => {
    const enabled = await lockBusiness(tx, businessId);
    const existing = await tx.productDesign.findUnique({ where: { shopId_requestKey: { shopId, requestKey } } });
    if (existing) {
      if (existing.requestHash !== requestHash) throw fail(409, "This request was already used for another design.");
      return { id: existing.id, reused: true };
    }
    if (!enabled) throw fail(403, "Enable product variants in Settings before creating a design.");
    const design = await tx.productDesign.create({ data: { name, sellingPrice, shopId, requestKey, requestHash } });
    await addVariants(tx, design, rows);
    return { id: design.id, reused: false };
  });
  req.audit = { action: "product_design.create", resourceType: "product_design", resourceId: result.id };
  res.status(result.reused ? 200 : 201).json(result);
});

const update = ownerAction(async (req, res) => {
  const sellingPrice = req.body?.sellingPrice;
  const rows = parseVariants(req.body?.variants ?? []);
  if (!money(sellingPrice)) throw fail(400, "Enter a valid shared selling price.");
  const [shopId, businessId] = await Promise.all([getShopIdForUser(req.user), getBillingShopIdForUser(req.user)]);
  await prisma.$transaction(async (tx) => {
    const enabled = await lockBusiness(tx, businessId);
    if (rows.length && !enabled) throw fail(403, "Enable product variants in Settings before adding sizes.");
    const design = await tx.productDesign.findFirst({ where: { id: req.params.designId, shopId } });
    if (!design) throw fail(404, "Product design not found.");
    const count = await tx.product.count({ where: { variantGroupId: design.id, shopId } });
    if (count + rows.length > 50) throw fail(400, "A design can have up to 50 sizes and colours.");
    if (sellingPrice !== design.sellingPrice) await tx.productDesign.update({ where: { id: design.id }, data: { sellingPrice } });
    await addVariants(tx, { ...design, sellingPrice }, rows);
  });
  req.audit = { action: "product_design.update", resourceType: "product_design", resourceId: req.params.designId };
  res.json({ saved: true });
});

const updateSetting = ownerAction(async (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") throw fail(400, "Choose whether product variants are enabled.");
  const id = await getBillingShopIdForUser(req.user);
  const result = await prisma.shop.updateMany({ where: { id, userId: req.user.userId, parentShopId: null }, data: { productVariantsEnabled: enabled } });
  if (!result.count) throw fail(403, "Only the primary owner can change product settings.");
  req.audit = { action: "settings.product_variants.update", resourceType: "shop", resourceId: id, metadata: { enabled } };
  res.json({ productVariantsEnabled: enabled });
});

module.exports = { list, options, create, update, updateSetting, parseVariants };
