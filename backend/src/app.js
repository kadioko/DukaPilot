require("dotenv").config();
const Sentry = require("./lib/sentry");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const morgan = require("morgan");

const authRoutes = require("./routes/auth.routes");
const productRoutes = require("./routes/product.routes");
const saleRoutes = require("./routes/sale.routes");
const posServiceRoutes = require("./routes/posService.routes");
const orderRoutes = require("./routes/order.routes");
const supplierRoutes = require("./routes/supplier.routes");
const dashboardRoutes = require("./routes/dashboard.routes");
const stockRoutes = require("./routes/stock.routes");
const adminRoutes = require("./routes/admin.routes");
const exportRoutes = require("./routes/export.routes");
const publicRoutes = require("./routes/public.routes");
const settingsRoutes = require("./routes/settings.routes");
const customerOrderRoutes = require("./routes/customerOrder.routes");
const reportRoutes = require("./routes/report.routes");
const subscriptionRoutes = require("./routes/subscription.routes");
const debtRoutes = require("./routes/debt.routes");
const expenseRoutes = require("./routes/expense.routes");
const staffRoutes = require("./routes/staff.routes");
const syncRoutes = require("./routes/sync.routes");
const assistantRoutes = require("./routes/assistant.routes");
const notificationRoutes = require("./routes/notification.routes");
const pushRoutes = require("./routes/push.routes");
const usageEventRoutes = require("./routes/usageEvent.routes");
const barcodeRoutes = require("./routes/barcode.routes");
const labelPrintRoutes = require("./routes/labelPrint.routes");
const stockCountRoutes = require("./routes/stockCount.routes");
const cashSessionRoutes = require("./routes/cashSession.routes");
const cashHoldingRoutes = require("./routes/cashHolding.routes");
const stockReceiptRoutes = require("./routes/stockReceipt.routes");
const supplierPayableRoutes = require("./routes/supplierPayable.routes");
const foodPreparationRoutes = require("./routes/foodPreparation.routes");
  const farmRoutes = require("./routes/farm.routes");
  const cropRoutes = require("./routes/crop.routes");
const referralRoutes = require("./routes/referral.routes");
const quotationRoutes = require("./routes/quotation.routes");
const merchantWalletRoutes = require("./routes/merchantWallet.routes");
const publicQuotationRoutes = require("./routes/publicQuotation.routes");
const metaWhatsAppWebhookRoutes = require("./routes/metaWhatsAppWebhook.routes");
const cronRoutes = require("./routes/cron.routes");
const { apiRateLimiter, publicRateLimiter, statusRateLimiter } = require("./middleware/rateLimit");
const { auditTrail, setAuditContext } = require("./middleware/audit");
const { requestDiagnostics } = require("./middleware/requestDiagnostics");
const prisma = require("./lib/prisma");
const { redactPublicQuotationToken } = require("./lib/redaction");

const app = express();

// Railway terminates the public connection before this process. Trust exactly
// that proxy hop so req.ip cannot be forged through a client-supplied header.
app.set("trust proxy", 1);

function normalizeOrigin(origin) {
  return typeof origin === "string" ? origin.trim().replace(/\/$/, "") : "";
}

const allowedOrigins = new Set(
  [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://www.dukapilot.com",
    "https://dukapilot.com",
    "https://dukapilot.vercel.app",
    process.env.FRONTEND_URL,
    process.env.VERCEL_FRONTEND_URL,
  ]
    .map(normalizeOrigin)
    .filter(Boolean)
);

const corsOptions = {
  origin(origin, callback) {
    const normalizedOrigin = normalizeOrigin(origin);

    if (!normalizedOrigin || allowedOrigins.has(normalizedOrigin)) {
      return callback(null, true);
    }

    const error = new Error(`Origin ${normalizedOrigin} not allowed by CORS`);
    error.status = 403;
    return callback(error);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-DukaPilot-Language", "X-DukaPilot-Branch", "X-Request-ID"],
  exposedHeaders: ["X-Request-ID"],
  optionsSuccessStatus: 204,
};

app.use(helmet({
  frameguard: { action: "deny" },
  strictTransportSecurity: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: false,
  },
  // Next.js frontend handles its own CSP; skip it here to avoid double-config
  contentSecurityPolicy: false,
}));
app.use(cors(corsOptions));
app.options("/{*path}", cors(corsOptions));
app.use(requestDiagnostics);
app.use(express.json({
  limit: "1mb",
  verify(req, _res, buffer) {
    if (["/api/webhooks/meta-whatsapp", "/api/webhooks/ntzs"].includes(req.originalUrl)) req.rawBody = Buffer.from(buffer);
  },
}));
const productionRequestLogger = morgan((tokens, req, res) => (
  `${tokens.method(req, res)} ${redactPublicQuotationToken(tokens.url(req, res))} ${tokens.status(req, res)} ${tokens["response-time"](req, res)} ms`
), { skip: (_req, res) => res.statusCode < 400 });
app.use(process.env.NODE_ENV === "production" ? productionRequestLogger : morgan("dev"));
// Meta calls this unauthenticated endpoint. Its verification token and signed
// POST body are validated in the controller, before API rate limits and audit logs.
app.use("/api/webhooks", metaWhatsAppWebhookRoutes);
app.post("/api/webhooks/ntzs", require("./controllers/subscriptionCheckout.controller").webhook);
app.use(setAuditContext);
app.use(auditTrail);

app.get("/health", (req, res) => res.json({ status: "ok", service: "DukaPilot API" }));

const SERVICE_START = Date.now();
app.get("/status", statusRateLimiter, async (req, res) => {
  let dbStatus = "ok";
  let dbLatencyMs = null;
  try {
    const t0 = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - t0;
  } catch {
    dbStatus = "error";
  }
  res.json({
    status: dbStatus === "ok" ? "ok" : "degraded",
    service: "DukaPilot API",
    version: process.env.npm_package_version || "1.0.0",
    uptimeSeconds: Math.floor((Date.now() - SERVICE_START) / 1000),
    db: { status: dbStatus, latencyMs: dbLatencyMs },
    env: process.env.NODE_ENV || "development",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api", apiRateLimiter);
app.use("/api/cron", cronRoutes);
app.use("/api/public", publicRateLimiter, publicRoutes);
app.use("/api/public/quotations", publicRateLimiter, publicQuotationRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/sales", saleRoutes);
app.use("/api/services", posServiceRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/stock", stockRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/exports", exportRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/customer-orders", customerOrderRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/subscription", subscriptionRoutes);
app.use("/api/branches", require("./routes/branch.routes"));
app.use("/api/debts", debtRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/sync", syncRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/push", pushRoutes);
app.use("/api/usage-events", usageEventRoutes);
app.use("/api/barcodes", barcodeRoutes);
app.use("/api/labels", labelPrintRoutes);
app.use("/api/stock-counts", stockCountRoutes);
app.use("/api/cash-sessions", cashSessionRoutes);
app.use("/api/journal", require("./routes/journal.routes"));
app.use("/api/cash-holding", cashHoldingRoutes);
app.use("/api/stock-receipts", stockReceiptRoutes);
app.use("/api/supplier-payables", supplierPayableRoutes);
app.use("/api/food-preparation", foodPreparationRoutes);
  app.use("/api/farm", farmRoutes);
  app.use("/api/crops", cropRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/quotations", quotationRoutes);
app.use("/api/wallet", merchantWalletRoutes);

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

const { isBatchGuardError } = require("./lib/stockBatches");
const { getRequestLanguage } = require("./lib/requestLanguage");
app.use((err, req, res, next) => {
  const guard = isBatchGuardError(err);
  if (!guard && err.code !== "BATCH_STOCK_CONFLICT") return next(err);
  res.status(409).json({ code: "BATCH_STOCK_CONFLICT", error: !guard && getRequestLanguage(req) !== "sw" ? err.message : getRequestLanguage(req) === "sw"
    ? "Bidhaa hii inafuatiliwa kwa mafungu. Tumia upokeaji, mauzo au marekebisho yanayochagua fungu."
    : "This product is batch-tracked. Use batch-aware receiving, sales or inventory write-off instead." });
});

if (Sentry.setupExpressErrorHandler) Sentry.setupExpressErrorHandler(app);

app.use((err, req, res, next) => {
  const status = Number(err.status) || 500;
  const message = status >= 500 ? "Internal server error" : err.message;

  console.error(redactPublicQuotationToken(err.stack || err.message || err));

  res.status(err.status || 500).json({
    error: message || "Internal server error",
  });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`🛒 DukaPilot API running on port ${PORT}`);
});

module.exports = app;
