const prisma = require("../lib/prisma");
const { Prisma } = require("@prisma/client");
const crypto = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { parse } = require("csv-parse/sync");
const { getShopIdForUser } = require("../lib/shopAccess");
const { inferBarcodeType, validateBarcode, validateSku, nextInternalBarcode, nextInternalSku } = require("../lib/barcode");
const { getRequestLanguage } = require("../lib/requestLanguage");
const { findVisibleSupplier } = require("../lib/supplierAccess");
const { hasPromotionInput, normalizePromotion } = require("../lib/productPricing");
const { redactProduct } = require("../lib/productRedaction");
const { recordRequestPhase } = require("../middleware/requestDiagnostics");
const { startOfTanzaniaDay } = require("../lib/businessTime");
const { expiryFilter, expirySql, attachAvailableBatches } = require("../lib/stockBatches");

const PRODUCT_IMPORT_MAX_ROWS = 200;
const PRODUCT_IMPORT_MAX_BYTES = 500_000;

function expiryWindow(now = new Date()) {
  const today = startOfTanzaniaDay(now);
  return { today, end: new Date(today.getTime() + 31 * 86400000) };
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableJson(value[key])]));
  }
  return value;
}

function productCreateHash(body) {
  const payload = { ...body };
  delete payload.createRequestId;
  return crypto.createHash("sha256").update(JSON.stringify(stableJson(payload))).digest("hex");
}

function validCreateRequestId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function idempotencyConflict() {
  return Object.assign(new Error("This product save key was already used with different details. Check the inventory before starting a new product save."), { status: 409, code: "PRODUCT_CREATE_KEY_CONFLICT" });
}
const PRODUCT_IMPORT_COLUMNS = {
  name: "name",
  labelname: "labelName",
  sku: "sku",
  unit: "unit",
  buyingprice: "buyingPrice",
  sellingprice: "sellingPrice",
  currentstock: "currentStock",
  minimumstock: "minimumStock",
  barcode: "barcode",
  expirydate: "expiryDate",
  doesnotexpire: "doesNotExpire",
  wholesaleenabled: "wholesaleEnabled",
  wholesaleprice: "wholesalePrice",
  wholesaleminqty: "wholesaleMinQty",
  isinternaluse: "isInternalUse",
};

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch((error) => {
    if (error?.code === "P2002") {
      const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(" ") : String(error?.meta?.target || "");
      if (target.includes("barcode")) {
        req.audit = { action: "barcode.duplicate_attempt", resourceType: "product", metadata: { shopId: req.user?.shopId || null } };
        return res.status(409).json({ error: "This barcode is already used by another product." });
      }
      if (target.includes("sku")) return res.status(409).json({ error: "This SKU is already used by another product." });
    }
    return next(error);
  });
}

function canGenerateBarcode(req) {
  return req.user.role === "ADMIN" || !req.user.staffId || Boolean(req.user.permissions?.canManageStock);
}

function canManageCatalogVisibility(req) {
  return req.user.role === "ADMIN" || !req.user.staffId;
}

function normalizedUnit(value) {
  return String(value == null ? "pcs" : value).trim() || "pcs";
}

function normalizedLabelName(value) {
  const labelName = String(value || "").trim();
  return labelName || null;
}

async function findBarcodeDuplicate(tx, shopId, values, excludeId) {
  const uniqueValues = [...new Set(values.filter(Boolean))];
  if (!uniqueValues.length) return null;
  return tx.product.findFirst({
    where: {
      shopId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: uniqueValues.flatMap((barcode) => [
        { barcode },
        { manufacturerBarcode: barcode },
        { internalBarcode: barcode },
      ]),
    },
    select: { id: true },
  });
}

function normalizeImportHeader(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function parseImportInteger(value, { row, field, fallback, minimum = 0, required = false, errors }) {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (required) errors.push({ row, field, message: `${field} is required` });
    return fallback;
  }
  const raw = String(value).trim();
  // CSVs opened in Excel commonly format TZS as 12,500 or 12 500. Keep the
  // import friendly while still refusing decimals and malformed text.
  const amount = raw.replace(/^TZS\s*/i, "").trim();
  const validAmount = /^\d+$/.test(amount)
    || /^\d{1,3}(?:,\d{3})+$/.test(amount)
    || /^\d{1,3}(?:\s\d{3})+$/.test(amount);
  const normalized = validAmount ? amount.replace(/[\s,]/g, "") : "";
  const parsed = normalized ? Number(normalized) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < minimum) {
    errors.push({ row, field, message: `${field} must be a whole number${minimum > 0 ? ` of at least ${minimum}` : " of 0 or more"}` });
    return fallback;
  }
  return parsed;
}

function parseImportDate(value, row, errors) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    errors.push({ row, field: "expiryDate", message: "expiryDate must use YYYY-MM-DD" });
    return null;
  }
  const date = new Date(`${text}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    errors.push({ row, field: "expiryDate", message: "expiryDate is not a real calendar date" });
    return null;
  }
  return date;
}

function parseImportBoolean(value, row, errors, field = "doesNotExpire") {
  if (value === undefined || value === null || String(value).trim() === "") return false;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "yes", "1", "ndio"].includes(normalized)) return true;
  if (["false", "no", "0", "hapana"].includes(normalized)) return false;
  errors.push({ row, field, message: `${field} must be true or false` });
  return false;
}

function parseProductImport(csv) {
  if (typeof csv !== "string" || !csv.trim()) {
    return { errors: [{ row: 1, field: "file", message: "Choose a CSV file with a header row" }], products: [] };
  }
  if (Buffer.byteLength(csv, "utf8") > PRODUCT_IMPORT_MAX_BYTES) {
    return { errors: [{ row: 1, field: "file", message: "CSV file is too large. Import up to 200 products at a time." }], products: [] };
  }

  let rows;
  try {
    rows = parse(csv, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: false });
  } catch (error) {
    return { errors: [{ row: 1, field: "file", message: `CSV could not be read: ${error.message}` }], products: [] };
  }
  if (rows.length < 2) {
    return { errors: [{ row: 1, field: "file", message: "Add at least one product row below the header" }], products: [] };
  }
  if (rows.length - 1 > PRODUCT_IMPORT_MAX_ROWS) {
    return { errors: [{ row: 1, field: "file", message: `Import up to ${PRODUCT_IMPORT_MAX_ROWS} products at a time` }], products: [] };
  }

  const headers = rows[0].map(normalizeImportHeader);
  const headerMap = new Map();
  headers.forEach((header, index) => {
    if (PRODUCT_IMPORT_COLUMNS[header] && !headerMap.has(PRODUCT_IMPORT_COLUMNS[header])) {
      headerMap.set(PRODUCT_IMPORT_COLUMNS[header], index);
    }
  });
  const missing = ["name", "buyingPrice", "sellingPrice"].filter((field) => !headerMap.has(field));
  if (missing.length) {
    return { errors: [{ row: 1, field: "header", message: `Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` }], products: [] };
  }

  const errors = [];
  const products = [];
  const localBarcodes = new Set();
  const localSkus = new Set();
  for (let index = 1; index < rows.length; index += 1) {
    const row = index + 1;
    const values = rows[index];
    const get = (field) => {
      const column = headerMap.get(field);
      return column === undefined ? undefined : values[column];
    };
    const name = String(get("name") || "").trim();
    const labelName = normalizedLabelName(get("labelName"));
    const skuCheck = validateSku(get("sku"));
    const sku = skuCheck.value;
    const unit = String(get("unit") || "pcs").trim() || "pcs";
    if (!name) errors.push({ row, field: "name", message: "name is required" });
    if (name.length > 150) errors.push({ row, field: "name", message: "name must be 150 characters or less" });
    if (labelName && labelName.length > 100) errors.push({ row, field: "labelName", message: "labelName must be 100 characters or less" });
    if (skuCheck.error) errors.push({ row, field: "sku", message: skuCheck.error });
    if (sku && localSkus.has(sku)) errors.push({ row, field: "sku", message: "sku is repeated in this CSV" });
    if (sku) localSkus.add(sku);
    if (unit.length > 30) errors.push({ row, field: "unit", message: "unit must be 30 characters or less" });

    const isInternalUse = parseImportBoolean(get("isInternalUse"), row, errors, "isInternalUse");
    const buyingPrice = parseImportInteger(get("buyingPrice"), { row, field: "buyingPrice", fallback: 0, required: true, errors });
    const sellingPrice = parseImportInteger(get("sellingPrice"), { row, field: "sellingPrice", fallback: 0, required: !isInternalUse, errors });
    const currentStock = parseImportInteger(get("currentStock"), { row, field: "currentStock", fallback: 0, errors });
    const minimumStock = parseImportInteger(get("minimumStock"), { row, field: "minimumStock", fallback: 5, errors });
    const doesNotExpire = parseImportBoolean(get("doesNotExpire"), row, errors);
    const expiryDate = doesNotExpire ? null : parseImportDate(get("expiryDate"), row, errors);
    const wholesaleEnabled = parseImportBoolean(get("wholesaleEnabled"), row, errors, "wholesaleEnabled");
    const wholesaleValuesProvided = [get("wholesalePrice"), get("wholesaleMinQty")]
      .some((value) => value !== undefined && value !== null && String(value).trim() !== "");
    let wholesalePrice = null;
    let wholesaleMinQty = null;
    if (isInternalUse && (wholesaleEnabled || wholesaleValuesProvided)) {
      errors.push({ row, field: "wholesaleEnabled", message: "Internal-use products cannot have wholesale pricing" });
    } else if (wholesaleEnabled) {
      wholesalePrice = parseImportInteger(get("wholesalePrice"), { row, field: "wholesalePrice", fallback: 0, required: true, errors });
      wholesaleMinQty = parseImportInteger(get("wholesaleMinQty"), { row, field: "wholesaleMinQty", fallback: 5, minimum: 1, errors });
      if (wholesalePrice > sellingPrice) {
        errors.push({ row, field: "wholesalePrice", message: "wholesalePrice cannot be higher than sellingPrice" });
      }
    } else if (wholesaleValuesProvided) {
      errors.push({ row, field: "wholesaleEnabled", message: "Set wholesaleEnabled to true before adding wholesalePrice or wholesaleMinQty" });
    }
    const barcodeCheck = validateBarcode(get("barcode"));
    if (barcodeCheck.error) errors.push({ row, field: "barcode", message: barcodeCheck.error });
    if (barcodeCheck.value && localBarcodes.has(barcodeCheck.value)) {
      errors.push({ row, field: "barcode", message: "barcode is repeated in this CSV" });
    }
    if (barcodeCheck.value) localBarcodes.add(barcodeCheck.value);

    products.push({ name, labelName, sku, unit, buyingPrice, sellingPrice, wholesalePrice, wholesaleMinQty, currentStock, minimumStock, doesNotExpire, expiryDate, isInternalUse, isCatalogVisible: !isInternalUse, barcode: barcodeCheck.value });
  }
  return { errors, products };
}

async function lowStockPage(shopId, {
  search,
  skip,
  take,
  includeOutOfStock = true,
  supplierId,
  expiryStatus = "ALL",
  usage = "ALL",
}) {
  const term = String(search || "").trim();
  const barcode = term.toUpperCase();
  const { today, end: expiryLimit } = expiryWindow();
  const stockFilter = includeOutOfStock
    ? Prisma.sql`AND "currentStock" <= "minimumStock"`
    : Prisma.sql`AND "currentStock" > 0 AND "currentStock" <= "minimumStock"`;
  const supplierFilter = supplierId ? Prisma.sql`AND "supplierId" = ${supplierId}` : Prisma.empty;
  const usageFilter = usage === "FOR_SALE" ? Prisma.sql`AND "isInternalUse" = false`
    : usage === "INTERNAL" ? Prisma.sql`AND "isInternalUse" = true` : Prisma.empty;
  const expiryFilter = expiryStatus === "EXPIRING_SOON"
    ? Prisma.sql`AND ${expirySql(today, expiryLimit, false)}`
    : expiryStatus === "EXPIRED"
      ? Prisma.sql`AND ${expirySql(today, expiryLimit, true)}`
      : Prisma.empty;
  const searchFilter = term
    ? Prisma.sql`AND (name ILIKE ${`%${term}%`} OR "labelName" ILIKE ${`%${term}%`} OR sku ILIKE ${`%${term}%`} OR barcode = ${barcode} OR "manufacturerBarcode" = ${barcode} OR "internalBarcode" = ${barcode})`
    : Prisma.empty;
  let idRows;
  let countRows;
  [idRows, countRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT id FROM products p
      WHERE "shopId" = ${shopId}
        AND "isActive" = true
        ${stockFilter}
        ${supplierFilter}
        ${usageFilter}
        ${expiryFilter}
        ${searchFilter}
      ORDER BY "currentStock" ASC, name ASC
      LIMIT ${take} OFFSET ${skip}`,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS count FROM products p
      WHERE "shopId" = ${shopId}
        AND "isActive" = true
        ${stockFilter}
        ${supplierFilter}
        ${usageFilter}
        ${expiryFilter}
        ${searchFilter}`,
  ]);

  const ids = idRows.map((row) => row.id);
  if (!ids.length) return { products: [], total: Number(countRows[0]?.count || 0) };
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, shopId, isActive: true },
    include: { supplier: { select: { id: true, name: true, phone: true } } },
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  return { products: ids.map((id) => byId.get(id)).filter(Boolean), total: Number(countRows[0]?.count || 0) };
}

const list = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const {
    lowStock,
    stockStatus = "ALL",
    expiryStatus = "ALL",
    supplierId,
    usage = "ALL",
    search,
    page = 1,
    limit = 50,
  } = req.query;
  const pageNumber = Math.max(Number(page) || 1, 1);
  const limitNumber = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const skip = (pageNumber - 1) * limitNumber;

  const where = { shopId, isActive: true };
  if (usage !== "ALL") where.isInternalUse = usage === "INTERNAL";
  if (req.user.staffId && !req.user.permissions?.canManageStock && !req.user.permissions?.canViewStock) where.isInternalUse = false;
  if (supplierId) where.supplierId = supplierId;
  if (stockStatus === "OUT") where.currentStock = 0;
  if (stockStatus === "IN_STOCK") where.currentStock = { gt: 0 };
  if (expiryStatus === "EXPIRING_SOON" || expiryStatus === "EXPIRED") where.AND = [expiryFilter(new Date(), 31, expiryStatus === "EXPIRED")];
  if (search) where.OR = [
    { name: { contains: search, mode: "insensitive" } },
    { labelName: { contains: search, mode: "insensitive" } },
    { sku: { contains: search, mode: "insensitive" } },
    { barcode: { contains: String(search).trim().toUpperCase() } },
    { manufacturerBarcode: { contains: String(search).trim().toUpperCase() } },
    { internalBarcode: { contains: String(search).trim().toUpperCase() } },
  ];

  // PostgreSQL compares the two stock columns before we page. The old in-memory
  // filter scanned an entire catalogue and got slower with every new product.
  const productsQuery = {
    where,
    include: { supplier: { select: { id: true, name: true, phone: true } }, variantGroup: { select: { name: true } } },
    orderBy: { name: "asc" },
  };
  let products;
  let total;
  const queryStartedAt = performance.now();
  if (stockStatus === "LOW" || lowStock === "true") {
    ({ products, total } = await lowStockPage(shopId, {
      search,
      skip,
      take: limitNumber,
      supplierId,
      expiryStatus,
      usage: req.user.staffId && !req.user.permissions?.canManageStock && !req.user.permissions?.canViewStock ? "FOR_SALE" : usage,
      // Existing notification links intentionally keep showing both low and empty stock.
      includeOutOfStock: stockStatus !== "LOW" || lowStock === "true",
    }));
  } else {
    [products, total] = await Promise.all([
      prisma.product.findMany({ ...productsQuery, skip, take: limitNumber }),
      prisma.product.count({ where }),
    ]);
  }
  recordRequestPhase(req, "products.pageQuery", performance.now() - queryStartedAt);

  res.json({
    products: (await attachAvailableBatches(prisma, products)).map((product) => redactProduct(product, req)),
    pagination: {
      page: pageNumber,
      limit: limitNumber,
      total,
      totalPages: Math.ceil(total / limitNumber),
    },
  });
});

const listPrices = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const search = String(req.query.search || "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const limit = 50;
  const where = { shopId, isActive: true, isInternalUse: false, ...(search ? { OR: [ { name: { contains: search, mode: "insensitive" } }, { sku: { contains: search, mode: "insensitive" } }, { barcode: { contains: search.toUpperCase() } }, { manufacturerBarcode: { contains: search.toUpperCase() } }, { internalBarcode: { contains: search.toUpperCase() } } ] } : {}) };
  const [products, total] = await Promise.all([
    prisma.product.findMany({ where, select: { id: true, name: true, unit: true, sku: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, promotionPrice: true, promotionStartsAt: true, promotionEndsAt: true }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }),
    prisma.product.count({ where }),
  ]);
  res.json({ products, pagination: { page, total, totalPages: Math.ceil(total / limit) } });
});

const get = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const product = await prisma.product.findFirst({
    where: { id: req.params.id, shopId },
    include: {
      supplier: { select: { id: true, name: true, phone: true } },
      stockMovements: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!product) return res.status(404).json({ error: "Product not found" });
  const [withBatches] = await attachAvailableBatches(prisma, [product]);
  res.json({ product: redactProduct(withBatches, req) });
});

const create = asyncHandler(async (req, res) => {
  const controllerStartedAt = performance.now();
  const shopResolutionStartedAt = performance.now();
  const shopId = await getShopIdForUser(req.user);
  recordRequestPhase(req, "product.shopResolution", performance.now() - shopResolutionStartedAt);
  const createRequestId = req.body.createRequestId;
  if (createRequestId !== undefined && !validCreateRequestId(createRequestId)) {
    return res.status(400).json({ error: "Invalid product save retry key" });
  }
  const createRequestHash = createRequestId ? productCreateHash(req.body) : null;
  if (createRequestId) {
    const idempotencyLookupStartedAt = performance.now();
    const existing = await prisma.product.findFirst({
      where: { shopId, createRequestId },
      include: { supplier: { select: { id: true, name: true, phone: true } } },
    });
    recordRequestPhase(req, "product.idempotencyPrecheck", performance.now() - idempotencyLookupStartedAt);
    if (existing) {
      if (existing.createRequestHash !== createRequestHash) throw idempotencyConflict();
      return res.status(201).json({ product: redactProduct(existing, req) });
    }
  }
  const { name, labelName, sku: rawSku, unit, buyingPrice, sellingPrice, wholesalePrice, wholesaleMinQty, currentStock, minimumStock, supplierId, expiryDate, doesNotExpire, isCatalogVisible, isInternalUse = false, barcode: rawBarcode, manufacturerBarcode: rawManufacturerBarcode, barcodeType, generateBarcode, generateSku } = req.body;

  if (!name || buyingPrice == null || (!isInternalUse && sellingPrice == null)) {
    return res.status(400).json({ error: "name, buyingPrice, and sellingPrice are required" });
  }
  if ((isCatalogVisible !== undefined || isInternalUse || hasPromotionInput(req.body)) && !canManageCatalogVisibility(req)) {
    return res.status(403).json({ error: "Only the shop owner can change catalog visibility or scheduled promotions" });
  }
  const productUnit = normalizedUnit(unit);
  if (productUnit.length > 30) return res.status(400).json({ error: "Unit must be 30 characters or less" });
  const initialStock = currentStock === undefined || currentStock === "" ? 0 : Number(currentStock);
  if (!Number.isInteger(initialStock) || initialStock < 0) {
    return res.status(400).json({ error: "Current stock must be a whole number 0 or greater" });
  }
  const retailPrice = Number(sellingPrice ?? 0);
  const promotion = normalizePromotion(req.body, { sellingPrice: retailPrice, isInternalUse });
  if (promotion.error) return res.status(400).json({ error: promotion.error });
  const parsedWholesalePrice = wholesalePrice != null && wholesalePrice !== "" ? Number(wholesalePrice) : null;
  if (parsedWholesalePrice != null && parsedWholesalePrice > retailPrice) {
    return res.status(400).json({ error: "Wholesale price cannot be higher than the retail selling price" });
  }

  // barcode remains the legacy canonical scan code. New data keeps both the
  // supplier/manufacturer code and a DukaPilot internal code independently.
  const checked = validateBarcode(rawManufacturerBarcode === undefined ? rawBarcode : rawManufacturerBarcode, barcodeType);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const checkedSku = validateSku(rawSku);
  if (checkedSku.error) return res.status(400).json({ error: checkedSku.error });
  if (generateBarcode && !canGenerateBarcode(req)) return res.status(403).json({ error: "Only an admin, manager, or stock clerk can generate barcodes" });
  if (generateSku && !canGenerateBarcode(req)) return res.status(403).json({ error: "Only an admin, manager, or stock clerk can generate SKUs" });
  if (generateBarcode) {
    const barcodeSettingsStartedAt = performance.now();
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { barcodeGenerationEnabled: true } });
    recordRequestPhase(req, "product.barcodeSettingsLookup", performance.now() - barcodeSettingsStartedAt);
    if (shop?.barcodeGenerationEnabled === false) return res.status(403).json({ error: "Barcode generation is disabled in settings" });
  }
  if (supplierId) {
    const supplierLookupStartedAt = performance.now();
    const supplier = await findVisibleSupplier(prisma, String(supplierId), shopId, { select: { id: true } });
    recordRequestPhase(req, "product.supplierLookup", performance.now() - supplierLookupStartedAt);
    if (!supplier) return res.status(400).json({ error: "Supplier not found in this shop" });
  }
  let product;
  const transactionStartedAt = performance.now();
  try {
    product = await prisma.$transaction(async (tx) => {
      if (createRequestId) {
        const transactionIdempotencyStartedAt = performance.now();
        const prior = await tx.product.findFirst({
          where: { shopId, createRequestId },
          include: { supplier: { select: { id: true, name: true, phone: true } } },
        });
        recordRequestPhase(req, "product.transactionIdempotencyLookup", performance.now() - transactionIdempotencyStartedAt);
        if (prior) {
          if (prior.createRequestHash !== createRequestHash) throw idempotencyConflict();
          return prior;
        }
      }
      const barcodeSkuChecksStartedAt = performance.now();
      const manufacturerBarcode = checked.value;
      const internalBarcode = generateBarcode ? await nextInternalBarcode(tx, shopId) : null;
      const barcode = internalBarcode || manufacturerBarcode || null;
      const sku = generateSku ? await nextInternalSku(tx, shopId) : checkedSku.value;
      if (barcode || manufacturerBarcode || internalBarcode) {
        const duplicate = await findBarcodeDuplicate(tx, shopId, [barcode, manufacturerBarcode, internalBarcode]);
        if (duplicate) throw Object.assign(new Error("This barcode is already used by another product."), { status: 409, code: "BARCODE_DUPLICATE" });
      }
      if (sku) {
        const duplicateSku = await tx.product.findFirst({ where: { shopId, sku }, select: { id: true } });
        if (duplicateSku) throw Object.assign(new Error("This SKU is already used by another product."), { status: 409, code: "SKU_DUPLICATE" });
      }
      recordRequestPhase(req, "product.barcodeSkuChecks", performance.now() - barcodeSkuChecksStartedAt);
      const productInsertStartedAt = performance.now();
      const created = await tx.product.create({
        data: {
          createRequestId: createRequestId || null,
          createRequestHash,
          name,
          labelName: normalizedLabelName(labelName),
          sku,
          unit: productUnit,
          buyingPrice: Number(buyingPrice),
          sellingPrice: retailPrice,
          ...promotion.data,
          wholesalePrice: parsedWholesalePrice,
          wholesaleMinQty: wholesaleMinQty != null && wholesaleMinQty !== "" ? Number(wholesaleMinQty) : null,
          currentStock: initialStock,
          minimumStock: minimumStock === undefined || minimumStock === "" ? 5 : Number(minimumStock),
          shopId,
          supplierId: supplierId || null,
          doesNotExpire: Boolean(doesNotExpire),
          isCatalogVisible: !isInternalUse && isCatalogVisible !== false,
          isInternalUse,
          expiryDate: doesNotExpire ? null : (expiryDate ? new Date(expiryDate) : null),
          barcode,
          barcodeType: barcode ? inferBarcodeType(barcode, internalBarcode ? "INTERNAL" : barcodeType) : null,
          manufacturerBarcode,
          internalBarcode,
          barcodeGenerated: Boolean(internalBarcode),
          barcodeCreatedAt: barcode ? new Date() : null,
          barcodeUpdatedAt: barcode ? new Date() : null,
        },
        include: { supplier: { select: { id: true, name: true, phone: true } } },
      });
      recordRequestPhase(req, "product.insert", performance.now() - productInsertStartedAt);

      // The product and its opening balance must commit together.
      if (created.currentStock > 0) {
        const openingMovementStartedAt = performance.now();
        await tx.stockMovement.create({
          data: {
            type: "IN",
            quantity: created.currentStock,
            note: "Initial stock",
            productId: created.id,
          },
        });
        recordRequestPhase(req, "product.openingStockMovement", performance.now() - openingMovementStartedAt);
      }
      return created;
    });
  } catch (error) {
    if (createRequestId && ["P2002", "BARCODE_DUPLICATE", "SKU_DUPLICATE"].includes(error?.code)) {
      const recoveryLookupStartedAt = performance.now();
      const existing = await prisma.product.findFirst({
        where: { shopId, createRequestId },
        include: { supplier: { select: { id: true, name: true, phone: true } } },
      });
      recordRequestPhase(req, "product.idempotencyRecoveryLookup", performance.now() - recoveryLookupStartedAt);
      if (existing) {
        if (existing.createRequestHash !== createRequestHash) throw idempotencyConflict();
        product = existing;
      } else {
        throw error;
      }
    } else {
      throw error;
    }
  } finally {
    recordRequestPhase(req, "product.transaction", performance.now() - transactionStartedAt);
  }

  recordRequestPhase(req, "product.controllerTotal", performance.now() - controllerStartedAt);
  res.status(201).json({ product: redactProduct(product, req) });
});

const getSummary = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { today, end: expiryLimit } = expiryWindow();
  const queryStartedAt = performance.now();
  const [summary = {}] = await prisma.$queryRaw`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "currentStock" > 0 AND "currentStock" <= "minimumStock")::int AS "lowStock",
      COUNT(*) FILTER (WHERE "currentStock" = 0)::int AS "outOfStock",
      COUNT(*) FILTER (WHERE "currentStock" > 0)::int AS "inStock",
      COUNT(*) FILTER (WHERE ${expirySql(today, expiryLimit, false)})::int AS "expiringSoon",
      COUNT(*) FILTER (WHERE ${expirySql(today, expiryLimit, true)})::int AS expired
    FROM products p
    WHERE "shopId" = ${shopId} AND "isActive" = true`;
  recordRequestPhase(req, "products.summaryQuery", performance.now() - queryStartedAt);

  res.json({
    summary: {
      total: Number(summary.total || 0),
      lowStock: Number(summary.lowStock || 0),
      outOfStock: Number(summary.outOfStock || 0),
      inStock: Number(summary.inStock || 0),
      expiringSoon: Number(summary.expiringSoon || 0),
      expired: Number(summary.expired || 0),
    },
  });
});

const update = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const existing = await prisma.product.findFirst({ where: { id: req.params.id, shopId } });
  if (existing?.variantGroupId && ((req.body.sellingPrice !== undefined && Number(req.body.sellingPrice) !== existing.sellingPrice) ||
      (req.body.name !== undefined && req.body.name !== existing.name) || req.body.isInternalUse === true ||
      req.body.wholesalePrice != null || req.body.wholesaleMinQty != null || req.body.promotionPrice != null)) {
    return res.status(409).json({ error: "A size shares its design's name and selling price. Edit the price under Product designs." });
  }
  if (!existing) return res.status(404).json({ error: "Product not found" });
  if (existing.batchTracked && (req.body.doesNotExpire === true || req.body.isInternalUse === true || req.body.expiryDate || (req.body.unit && req.body.unit !== existing.unit))) {
    return res.status(409).json({ error: "A batch-tracked product uses batch expiry dates and must keep its selling unit." });
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "currentStock") && Number(req.body.currentStock) !== existing.currentStock) {
    const lang = getRequestLanguage(req);
    return res.status(400).json({
      error: lang === "sw"
        ? "Stock haiwezi kubadilishwa kupitia taarifa za bidhaa. Tumia Ongeza/Punguza stock ili mabadiliko yawekwe kwenye historia."
        : "Stock cannot be changed through product details. Use Adjust stock so the change is recorded in stock history.",
      code: "STOCK_ADJUSTMENT_REQUIRED",
      supportedEndpoint: "POST /api/stock/adjust",
    });
  }

  const { name, labelName, sku: rawSku, unit, buyingPrice, sellingPrice, wholesalePrice, wholesaleMinQty, minimumStock, supplierId, isActive, isCatalogVisible, isInternalUse, expiryDate, doesNotExpire, barcode: rawBarcode, manufacturerBarcode: rawManufacturerBarcode, barcodeType, generateBarcode, generateSku } = req.body;
  const promotionInputProvided = hasPromotionInput(req.body);
  if ((isCatalogVisible !== undefined || isInternalUse !== undefined || promotionInputProvided) && !canManageCatalogVisibility(req)) {
    return res.status(403).json({ error: "Only the shop owner can change catalog visibility or scheduled promotions" });
  }
  const nextInternalUse = isInternalUse === undefined ? existing.isInternalUse : isInternalUse;
  if (nextInternalUse && isCatalogVisible === true) {
    return res.status(400).json({ error: "Internal-use products cannot appear in the public catalog" });
  }
  const nextUnit = unit === undefined ? normalizedUnit(existing.unit) : normalizedUnit(unit);
  if (nextUnit.length > 30) return res.status(400).json({ error: "Unit must be 30 characters or less" });
  const nextSellingPrice = sellingPrice === undefined ? existing.sellingPrice : Number(sellingPrice);
  const promotion = normalizePromotion(nextInternalUse
    ? {}
    : promotionInputProvided
      ? req.body
      : { promotionPrice: existing.promotionPrice, promotionStartsAt: existing.promotionStartsAt, promotionEndsAt: existing.promotionEndsAt }, {
    sellingPrice: nextSellingPrice,
    isInternalUse: nextInternalUse,
  });
  if (promotion.error) return res.status(400).json({ error: promotion.error });
  const nextWholesalePrice = wholesalePrice === undefined
    ? existing.wholesalePrice
    : wholesalePrice === null || wholesalePrice === "" ? null : Number(wholesalePrice);
  if (nextWholesalePrice != null && nextWholesalePrice > nextSellingPrice) {
    return res.status(400).json({ error: "Wholesale price cannot be higher than the retail selling price" });
  }

  const manufacturerProvided = rawManufacturerBarcode !== undefined || rawBarcode !== undefined;
  const checked = !manufacturerProvided ? { value: undefined } : validateBarcode(rawManufacturerBarcode === undefined ? rawBarcode : rawManufacturerBarcode, barcodeType);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const checkedSku = rawSku === undefined ? { value: undefined } : validateSku(rawSku);
  if (checkedSku.error) return res.status(400).json({ error: checkedSku.error });
  if (generateBarcode && !canGenerateBarcode(req)) return res.status(403).json({ error: "Only an admin, manager, or stock clerk can generate barcodes" });
  if (generateSku && !canGenerateBarcode(req)) return res.status(403).json({ error: "Only an admin, manager, or stock clerk can generate SKUs" });
  if (generateBarcode) {
    const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { barcodeGenerationEnabled: true } });
    if (shop?.barcodeGenerationEnabled === false) return res.status(403).json({ error: "Barcode generation is disabled in settings" });
  }
  let manufacturerBarcode = checked.value;
  let internalBarcode = existing.internalBarcode;
  let sku = checkedSku.value;
  if (generateBarcode) internalBarcode = await prisma.$transaction((tx) => nextInternalBarcode(tx, shopId));
  if (generateSku) sku = await prisma.$transaction((tx) => nextInternalSku(tx, shopId));
  if (!manufacturerProvided) manufacturerBarcode = existing.manufacturerBarcode;
  const barcode = internalBarcode || manufacturerBarcode || null;
  if (barcode || manufacturerBarcode || internalBarcode) {
    const duplicate = await findBarcodeDuplicate(prisma, shopId, [barcode, manufacturerBarcode, internalBarcode], existing.id);
    if (duplicate) {
      req.audit = { action: "barcode.duplicate_attempt", resourceType: "product", resourceId: existing.id, metadata: { shopId, barcode } };
      return res.status(409).json({ error: "This barcode is already used by another product." });
    }
  }
  if (sku && sku !== existing.sku) {
    const duplicateSku = await prisma.product.findFirst({ where: { shopId, sku, id: { not: existing.id } }, select: { id: true } });
    if (duplicateSku) return res.status(409).json({ error: "This SKU is already used by another product." });
  }
  if (supplierId) {
    const supplier = await findVisibleSupplier(prisma, String(supplierId), shopId, { select: { id: true } });
    if (!supplier) return res.status(400).json({ error: "Supplier not found in this shop" });
  }
  const product = await prisma.product.update({
    where: { id: req.params.id },
    data: {
      ...(name !== undefined && { name }),
      ...(labelName !== undefined && { labelName: normalizedLabelName(labelName) }),
      ...(sku !== undefined && { sku }),
      ...(unit !== undefined && { unit: nextUnit }),
      ...(buyingPrice !== undefined && { buyingPrice: Number(buyingPrice) }),
      ...(sellingPrice !== undefined && !existing.variantGroupId && { sellingPrice: nextSellingPrice }),
      ...promotion.data,
      ...(wholesalePrice !== undefined && { wholesalePrice: nextWholesalePrice }),
      ...(wholesaleMinQty !== undefined && { wholesaleMinQty: wholesaleMinQty === null || wholesaleMinQty === "" ? null : Number(wholesaleMinQty) }),
      ...(minimumStock !== undefined && { minimumStock: Number(minimumStock) }),
      ...(supplierId !== undefined && { supplierId }),
      ...(isActive !== undefined && { isActive }),
      ...(isInternalUse !== undefined && { isInternalUse }),
      ...(nextInternalUse ? { isCatalogVisible: false } : isCatalogVisible !== undefined ? { isCatalogVisible } : {}),
      ...(doesNotExpire !== undefined && { doesNotExpire: Boolean(doesNotExpire) }),
      ...(doesNotExpire !== undefined && doesNotExpire ? { expiryDate: null } :
          expiryDate !== undefined ? { expiryDate: expiryDate ? new Date(expiryDate) : null } : {}),
      ...(manufacturerProvided || generateBarcode ? {
        barcode,
        barcodeType: barcode ? inferBarcodeType(barcode, internalBarcode ? "INTERNAL" : barcodeType) : null,
        manufacturerBarcode,
        internalBarcode,
        barcodeGenerated: Boolean(internalBarcode),
        barcodeCreatedAt: barcode && !existing.barcode ? new Date() : existing.barcodeCreatedAt,
        barcodeUpdatedAt: new Date(),
      } : {}),
    },
    include: { supplier: { select: { id: true, name: true, phone: true } } },
  });

  res.json({ product: redactProduct(product, req) });
});

const importCsv = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { errors, products } = parseProductImport(req.body.csv);
  if (errors.length) {
    return res.status(400).json({
      error: "The CSV has errors. Fix them and import again.",
      code: "PRODUCT_CSV_INVALID",
      details: errors.slice(0, 20),
    });
  }
  if (products.some((product) => product.isInternalUse) && !canManageCatalogVisibility(req)) {
    return res.status(403).json({ error: "Only the shop owner can mark imported products for internal use" });
  }

  const barcodes = products.map((product) => product.barcode).filter(Boolean);
  if (barcodes.length) {
    const existing = await prisma.product.findMany({
      where: {
        shopId,
        OR: [
          { barcode: { in: barcodes } },
          { manufacturerBarcode: { in: barcodes } },
          { internalBarcode: { in: barcodes } },
        ],
      },
      select: { barcode: true, manufacturerBarcode: true, internalBarcode: true },
    });
    if (existing.length) {
      return res.status(409).json({
        error: "One or more barcodes are already used by another product.",
        code: "BARCODE_DUPLICATE",
        details: existing.map((product) => ({ field: "barcode", message: `${product.barcode || product.manufacturerBarcode || product.internalBarcode} is already in use` })),
      });
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const imported = [];
    for (const product of products) {
      const createdProduct = await tx.product.create({
        data: {
          ...product,
          manufacturerBarcode: product.barcode || null,
          barcodeType: product.barcode ? inferBarcodeType(product.barcode) : null,
          barcodeGenerated: false,
          barcodeCreatedAt: product.barcode ? new Date() : null,
          barcodeUpdatedAt: product.barcode ? new Date() : null,
          shopId,
        },
        include: { supplier: { select: { id: true, name: true, phone: true } } },
      });
      if (createdProduct.currentStock > 0) {
        await tx.stockMovement.create({
          data: { type: "IN", quantity: createdProduct.currentStock, note: "Opening stock from CSV import", productId: createdProduct.id },
        });
      }
      imported.push(createdProduct);
    }
    return imported;
  });

  req.audit = { action: "product.csv_import", resourceType: "product", metadata: { shopId, count: created.length } };
  res.status(201).json({ count: created.length, products: created.map((product) => redactProduct(product, req)) });
});

const remove = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const existing = await prisma.product.findFirst({ where: { id: req.params.id, shopId } });
  if (!existing) return res.status(404).json({ error: "Product not found" });

  // Soft delete
  if (existing.batchTracked && existing.currentStock > 0) return res.status(409).json({ error: "Clear remaining batches before archiving this product." });
  await prisma.product.update({ where: { id: req.params.id }, data: { isActive: false } });
  res.json({ message: "Product deactivated" });
});

const getLowStock = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const limit = Math.min(Math.max(Number(req.query?.limit) || 100, 1), 200);
  const { products, total } = await lowStockPage(shopId, {
    search: req.query?.search,
    skip: 0,
    take: limit,
  });
  res.json({ products: products.map((product) => redactProduct(product, req)), total, limited: total > products.length });
});

module.exports = { list, listPrices, getSummary, get, create, update, importCsv, remove, getLowStock, lowStockPage, expiryWindow };
