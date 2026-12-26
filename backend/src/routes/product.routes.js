const router = require("express").Router();
const ctrl = require("../controllers/product.controller");
const batches = require("../controllers/stockBatch.controller");
const designs = require("../controllers/productDesign.controller");
const { authenticate, requireRole, requirePermission, requireAnyPermission } = require("../middleware/auth");
const { requireActiveSubscription } = require("../middleware/subscription");
const { productCreateValidation, productListValidation, productUpdateValidation } = require("../middleware/validation");

router.use(authenticate);
router.use(requireRole("MERCHANT", "ADMIN"));
router.use(requireActiveSubscription);

// Cashiers need a read-only product catalogue to build and scan POS sales.
router.get("/", requireAnyPermission("canManageStock", "canViewStock", "canSell"), productListValidation, ctrl.list);
router.get("/summary", requireAnyPermission("canManageStock", "canViewStock", "canSell"), ctrl.getSummary);
router.get("/low-stock", requireAnyPermission("canManageStock", "canViewStock"), ctrl.getLowStock);
router.get("/prices", requireAnyPermission("canSell", "canViewSalePrices"), ctrl.listPrices);
router.get("/designs", designs.list);
router.get("/designs/:designId/options", requirePermission("canSell"), designs.options);
router.post("/designs", designs.create);
router.patch("/designs/:designId", designs.update);
router.get("/:id", requireAnyPermission("canManageStock", "canSell"), ctrl.get);
router.post("/", requirePermission("canManageStock"), productCreateValidation, ctrl.create);
router.use(requirePermission("canManageStock"));
router.post("/:id/batches/enable", batches.enable);
router.post("/:id/batches/:batchId/write-off", batches.removeUnits);
router.post("/import-csv", ctrl.importCsv);
router.patch("/:id", productUpdateValidation, ctrl.update);
router.delete("/:id", ctrl.remove);

module.exports = router;
