const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { dayRange } = require("../services/dailyCollections.service");

async function performance(req, res, next) {
  try {
    const shopId = await getShopIdForUser(req.user);
    const start = dayRange(req.query.from);
    const end = dayRange(req.query.through);
    if (start.from >= end.to || end.to - start.from > 366 * 86400000) {
      return res.status(400).json({ error: "Choose a date range of 1 to 366 days." });
    }
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const rows = await prisma.$queryRaw`
      WITH selected_orders AS (
        SELECT id, "supplierId", status, "createdAt"
        FROM orders
        WHERE "shopId" = ${shopId} AND "createdAt" >= ${start.from} AND "createdAt" < ${end.to}
      ), first_receipts AS (
        SELECT r."sourceOrderId", min(r."receivedAt") AS received
        FROM stock_receipts r JOIN selected_orders o ON o.id = r."sourceOrderId"
        WHERE r."shopId" = ${shopId} AND r."voidedAt" IS NULL
          AND r."receivedAt" >= o."createdAt" AND r."receivedAt" < ${end.to}
        GROUP BY r."sourceOrderId"
      ), order_totals AS (
        SELECT o."supplierId", count(*)::int AS orders,
          count(*) FILTER (WHERE o.status = 'DELIVERED')::int AS delivered,
          count(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled,
          count(f.received) FILTER (WHERE o.status <> 'CANCELLED')::int AS measured,
          round(avg(extract(epoch FROM (f.received - o."createdAt")) / 86400)
            FILTER (WHERE o.status <> 'CANCELLED'), 1)::float8 AS "averageFirstReceiptDays"
        FROM selected_orders o LEFT JOIN first_receipts f ON f."sourceOrderId" = o.id GROUP BY o."supplierId"
      ), receipt_totals AS (
        SELECT "supplierId", count(*)::int AS receipts,
          sum("totalLandedCost")::bigint AS "receivedValue"
        FROM stock_receipts
        WHERE "shopId" = ${shopId} AND "supplierId" IS NOT NULL AND "voidedAt" IS NULL
          AND "receivedAt" >= ${start.from} AND "receivedAt" < ${end.to}
        GROUP BY "supplierId"
      )
      SELECT s.id, s.name, coalesce(o.orders,0) AS orders, coalesce(o.delivered,0) AS delivered,
        coalesce(o.cancelled,0) AS cancelled, coalesce(o.measured,0) AS measured, o."averageFirstReceiptDays",
        coalesce(r.receipts,0) AS receipts, coalesce(r."receivedValue",0)::text AS "receivedValue"
      FROM order_totals o FULL JOIN receipt_totals r USING ("supplierId")
      JOIN suppliers s ON s.id = coalesce(o."supplierId",r."supplierId")
      ORDER BY coalesce(r."receivedValue",0) DESC, lower(s.name), s.id
      LIMIT 21 OFFSET ${(page - 1) * 20}`;
    res.set("Cache-Control", "private, no-store");
    res.json({ suppliers: rows.slice(0, 20), more: rows.length > 20 });
  } catch (error) {
    next(error);
  }
}

module.exports = { performance };
