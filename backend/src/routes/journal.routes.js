const router = require("express").Router();
const { authenticate, requireRole } = require("../middleware/auth");
const { requireActiveSubscription } = require("../middleware/subscription");
const journal = require("../controllers/journal.controller");

router.use(authenticate, requireRole("MERCHANT", "ADMIN"), requireActiveSubscription);
router.get("/", journal.report);
router.post("/", journal.post);
router.post("/close", journal.close);
router.post("/enable", journal.enable);
module.exports = router;
