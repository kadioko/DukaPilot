const router = require("express").Router();
const ctrl = require("../controllers/order.controller");
const { authenticate, requireRole, requirePermission } = require("../middleware/auth");
const { requireActiveSubscription } = require("../middleware/subscription");
const { orderListValidation, orderMatchValidation, orderCreateValidation, orderInvoiceValidation, orderTrackingStatusValidation } = require("../middleware/validation");

router.use(authenticate);
router.use(requireRole("MERCHANT", "ADMIN"));
router.use(requirePermission("canManageStock"));
router.use(requirePermission("canViewReports"));
router.use(requireActiveSubscription);

router.get("/", orderListValidation, ctrl.list);
router.get("/supplier-performance", require("../controllers/supplierPerformance.controller").performance);
const quotes = require("../controllers/supplierQuoteRequest.controller");
router.get("/quote-requests", quotes.sent);
router.post("/quote-requests", quotes.create);
router.get("/quote-requests/:id", quotes.get);
router.get("/match", orderMatchValidation, ctrl.matchByInvoice);
const purchases = require("../controllers/purchaseRequest.controller");
router.get("/requests", purchases.list);
router.post("/requests", orderCreateValidation, purchases.submit);
router.post("/requests/:id/decision", purchases.decide);
router.patch("/approval-policy", purchases.policy);
router.get("/:id", ctrl.get);
router.post("/", orderCreateValidation, ctrl.create);
router.patch("/:id", orderCreateValidation, ctrl.update);
router.patch("/:id/invoice-number", orderInvoiceValidation, ctrl.updateInvoiceNumber);
router.patch("/:id/tracking-status", orderTrackingStatusValidation, ctrl.updateTrackingStatus);
router.delete("/:id", ctrl.remove);
router.post("/:id/reorder", ctrl.reorder);
router.patch("/:id/confirm-delivery", ctrl.confirmDelivery);
router.patch("/:id/cancel", ctrl.cancel);

module.exports = router;
