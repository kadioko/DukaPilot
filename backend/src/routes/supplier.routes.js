const router = require("express").Router();
const ctrl = require("../controllers/supplier.controller");
const { authenticate, requireRole, requirePermission } = require("../middleware/auth");
const { requireActiveSubscription } = require("../middleware/subscription");
const { supplierCreateValidation, supplierUpdateValidation, supplierOrdersValidation, supplierOrderStatusValidation } = require("../middleware/validation");

router.use(authenticate);

// Supplier portal routes must be declared before /:id so "portal" is not treated as a supplier id.
router.get("/portal/orders", requireRole("SUPPLIER", "ADMIN"), supplierOrdersValidation, ctrl.myOrders);
const quotes = require("../controllers/supplierQuoteRequest.controller");
router.get("/portal/quote-requests", requireRole("SUPPLIER"), quotes.inbox);
router.post("/portal/quote-requests/:id/reply", requireRole("SUPPLIER"), quotes.reply);
router.get("/portal/dashboard", requireRole("SUPPLIER", "ADMIN"), ctrl.supplierDashboard);
router.patch("/portal/orders/:orderId/status", requireRole("SUPPLIER", "ADMIN"), supplierOrderStatusValidation, ctrl.updateOrderStatus);
router.get("/portal/products", requireRole("SUPPLIER", "ADMIN"), ctrl.listPortalProducts);
router.post("/portal/products", requireRole("SUPPLIER", "ADMIN"), ctrl.createPortalProduct);
router.patch("/portal/products/:productId", requireRole("SUPPLIER", "ADMIN"), ctrl.updatePortalProduct);
router.delete("/portal/products/:productId", requireRole("SUPPLIER", "ADMIN"), ctrl.removePortalProduct);

// Supplier portal access is intentionally separate from a merchant's directory.
router.get("/", requireRole("MERCHANT", "ADMIN"), ctrl.list);
router.post("/:id/catalog/:catalogProductId/import", requireRole("MERCHANT"), requirePermission("canManageStock"), requireActiveSubscription, ctrl.importCatalogProduct);
router.get("/:id", requireRole("MERCHANT", "ADMIN"), ctrl.get);
router.post("/", requireRole("MERCHANT", "ADMIN"), requirePermission("canManageStock"), requireActiveSubscription, supplierCreateValidation, ctrl.create);
router.patch("/:id", requireRole("MERCHANT", "ADMIN"), requirePermission("canManageStock"), requireActiveSubscription, supplierUpdateValidation, ctrl.update);
router.delete("/:id", requireRole("ADMIN"), ctrl.remove);

module.exports = router;
