const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { normalizeReceivedBatches, MAX_MONEY } = require("../lib/purchaseIntake");
const { batchConflict, batchRows, costSlices, changeBatch } = require("../lib/stockBatches");
const { invalidateDashboardHistory } = require("../services/dashboard-cache.service");

function ownerAction(fn) {
  return (req, res, next) => {
    if (req.user.staffId || req.user.role !== "MERCHANT") return res.status(403).json({ error: "Only the owner can manage batch tracking or remove stock by batch." });
    return Promise.resolve(fn(req, res)).catch(next);
  };
}

const enable = ownerAction(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const productId = req.params.id;
  const { openingBatches = [], expectedStock } = req.body;
  if (!Number.isInteger(expectedStock) || expectedStock < 0 || expectedStock > MAX_MONEY || !Array.isArray(openingBatches)) {
    return res.status(400).json({ error: "Confirm the existing whole-unit stock and count each opening batch." });
  }
  const batches = !expectedStock && openingBatches.length === 0 ? [] : normalizeReceivedBatches(openingBatches, expectedStock);
  const rows = batches.map((batch, index) => {
    const cost = openingBatches[index].unitCost;
    if (!Number.isSafeInteger(cost) || cost < 0 || cost * batch.quantity > MAX_MONEY) throw Object.assign(new Error("Enter a valid whole-TZS cost per opening unit."), { status: 400 });
    return batchRows([batch], batch.quantity, cost * batch.quantity, productId)[0];
  });
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} AND "shopId" = ${shopId} FOR UPDATE`;
    const product = await tx.product.findFirst({ where: { id: productId, shopId, isActive: true },
      select: { batchTracked: true, currentStock: true, isInternalUse: true, doesNotExpire: true, variantGroupId: true,
        _count: { select: { cropHarvestBatches: true, farmProductionOutputs: true, farmPackOutputs: true, foodRecipeOutputs: true } },
        livestockGroup: { select: { id: true } },
        customerOrderItems: { where: { order: { status: { in: ["PENDING", "CONFIRMED", "OUT_FOR_DELIVERY"] }, convertedSale: null } }, select: { id: true }, take: 1 },
      },
    });
    if (!product) throw Object.assign(new Error("Product not found"), { status: 404 });
    if (product.batchTracked) return { reused: true };
    if (product.currentStock !== expectedStock) throw batchConflict("Stock changed. Refresh inventory and recount the batches.");
    if (product.customerOrderItems.length) throw batchConflict("Complete or cancel open customer orders for this product before enabling batch tracking.");
    if (product.isInternalUse || product.doesNotExpire || product.variantGroupId || product.livestockGroup || Object.values(product._count).some(Boolean)) {
      throw batchConflict("Batch tracking is only available on expiring sale products not produced through the kitchen or farm workflows.");
    }
    await tx.product.update({ where: { id: productId }, data: { batchTracked: true, expiryDate: null } });
    if (rows.length) await tx.stockBatch.createMany({ data: rows });
    return { reused: false };
  });
  if (!result.reused) req.audit = { action: "stock_batch.enable", resourceType: "product", resourceId: productId, metadata: { expectedStock, batches: rows.length } };
  res.json({ batchTracked: true, reused: result.reused });
});

const removeUnits = ownerAction(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { id: productId, batchId } = req.params;
  const { quantity, reason, requestKey } = req.body;
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_MONEY || !/^[a-f0-9-]{16,80}$/i.test(requestKey || "") ||
      typeof reason !== "string" || reason.trim().length < 3 || reason.trim().length > 200) {
    return res.status(400).json({ error: "Enter a whole quantity, a reason of 3–200 characters, and a valid retry key." });
  }
  const note = `Batch write-off: ${reason.trim()}`;
  const key = `batch-out:${requestKey}`;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} AND "shopId" = ${shopId} FOR UPDATE`;
    const product = await tx.product.findFirst({ where: { id: productId, shopId, isActive: true, batchTracked: true }, select: { currentStock: true } });
    if (!product) throw Object.assign(new Error("Batch-tracked product not found"), { status: 404 });
    const previous = await tx.stockMovement.findUnique({ where: { productId_requestKey: { productId, requestKey: key } } });
    if (previous) {
      if (previous.stockBatchId !== batchId || previous.quantity !== quantity || previous.note !== note) throw batchConflict("This write-off key was already used for different details.");
      return { movement: previous, reused: true };
    }
    const batch = await tx.stockBatch.findFirst({ where: { id: batchId, productId } });
    if (!batch || quantity > batch.remainingQuantity) throw batchConflict("Not enough units remain in this batch.");
    const cost = costSlices(batch, quantity).reduce((sum, part) => sum + part.quantity * part.buyingPrice, 0);
    await changeBatch(tx, productId, batchId, -quantity, -cost);
    await tx.product.update({ where: { id: productId }, data: { currentStock: { decrement: quantity } } });
    const movement = await tx.stockMovement.create({ data: { productId, stockBatchId: batchId, type: "OUT", quantity, note, requestKey: key,
      stockBefore: product.currentStock, stockAfter: product.currentStock - quantity } });
    return { movement, reused: false };
  });
  if (!result.reused) {
    await invalidateDashboardHistory(shopId);
    req.audit = { action: "stock_batch.write_off", resourceType: "stock_movement", resourceId: result.movement.id, metadata: { productId, batchId, quantity } };
  }
  res.status(result.reused ? 200 : 201).json({ movementId: result.movement.id, reused: result.reused });
});

module.exports = { enable, removeUnits };
